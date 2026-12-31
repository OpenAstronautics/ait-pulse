"""Real loopback TLS recovery for both native roles with synthetic state.

Accepts a verified portable server directory. Leaves installed profiles untouched.
"""
import json
import os
import socket
import subprocess
import sys
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "app"))
from bridge import Bridge, _resolve, _forget, _dns_cache
from plans import unique


def bridge_retry_safety():
    """A late timer cannot close a pooled socket and an uncertain write is not replayed."""
    class Socket:
        def settimeout(self, value):
            assert value > 0

        def getpeercert(self, binary):
            assert binary
            return b"synthetic certificate"

    class Response:
        will_close = False
        length = 0
        status = 200

        def read(self, maximum):
            return b"{}"

        def isclosed(self):
            return True

        def getheader(self, name):
            return None

    class Connection:
        def __init__(self, fail=False):
            self.sock = Socket()
            self.fail = fail
            self.requests = 0

        def request(self, *args, **kwargs):
            self.requests += 1
            if self.fail:
                raise ConnectionResetError("synthetic response lost")

        def getresponse(self):
            return Response()

        def close(self):
            self.sock = None

    class Timer:
        instances = []

        def __init__(self, seconds, callback):
            self.callback = callback
            self.daemon = False
            self.instances.append(self)

        def start(self):
            pass

        def cancel(self):
            pass

    with tempfile.TemporaryDirectory(prefix="pulse-bridge-safety-065-") as tmp:
        bridge = Bridge(Path(tmp), "control")
        bridge.current = {"host": "127.0.0.1", "port": 8443, "pin": "0" * 64}
        identity = ("127.0.0.1", 8443, "0" * 64)
        bridge.ctx = (identity, object())
        good = Connection()
        bridge.idle.append((identity, time.monotonic(), good))
        with patch("bridge.threading.Timer", Timer), patch("bridge.secrets.compare_digest", return_value=True):
            assert bridge.request("GET", "/api/state?wait=2")[0] == 200
            assert good.requests == 1 and bridge.idle[-1][-1] is good
            Timer.instances[-1].callback()
            assert good.sock is not None, "late timer closed a pooled socket"
            bad = Connection(fail=True)
            bridge.idle.append((identity, time.monotonic(), bad))
            with patch("bridge.http.client.HTTPSConnection") as fresh:
                try:
                    bridge.request("POST", "/api/change", b"{}")
                except ConnectionResetError:
                    pass
                else:
                    raise AssertionError("write with lost response succeeded")
                assert bad.requests == 1 and not fresh.called, "uncertain write was replayed"
    print("PASS late timer cannot close pool; uncertain write is not replayed")


def bounded_dns():
    hostname = "synthetic-pulse.test"
    def stalled_lookup(host):
        assert host == hostname
        time.sleep(1)
        return "127.0.0.1"
    started = time.monotonic()
    with patch("bridge.socket.gethostbyname", stalled_lookup):
        try:
            _resolve(hostname, started + 0.2)
        except TimeoutError:
            pass
        else:
            raise AssertionError("stalled DNS escaped the request deadline")
    assert time.monotonic() - started < 0.5
    _dns_cache[hostname] = ("127.0.0.1", time.monotonic() + 30)
    _forget(hostname, "127.0.0.1")
    assert hostname not in _dns_cache
    print("PASS stalled DNS bounded and failed address cache invalidated")


def wait_until(test, seconds=45):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        try:
            value = test()
            if value:
                return value
        except (ConnectionError, TimeoutError, OSError):
            pass
        time.sleep(0.1)
    raise AssertionError("local center readiness timed out")


def run_test(package):
    runtime = package / "runtime" / "python.exe"
    assert runtime.is_file() and (package / "server.py").is_file()
    with tempfile.TemporaryDirectory(prefix="pulse-bridge-recovery-065-") as tmp:
        folder = Path(tmp)
        with socket.socket() as endpoint:
            endpoint.bind(("127.0.0.1", 0))
            port = endpoint.getsockname()[1]
        (folder / "service.json").write_text(json.dumps({
            "bind": "127.0.0.1", "port": port, "interval": 60, "retention": 3
        }), encoding="utf8")
        current = None

        def start():
            nonlocal current
            current = subprocess.Popen(
                [str(runtime), "-I", "-B", "-X", "utf8", str(package / "server.py"),
                 "--center", "--data", str(folder), "--demo"],
                cwd=str(package), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            def ready():
                if current.poll() is not None:
                    raise AssertionError("center exited during startup")
                if not (folder / "manager.json").is_file():
                    return None
                admin = Bridge(folder, "control")
                admin.current = json.loads((folder / "manager.json").read_text("utf8"))
                try:
                    admin.call("/api/hello")
                    return admin
                except (ConnectionError, TimeoutError, OSError):
                    return None
            return wait_until(ready)

        def stop():
            nonlocal current
            assert current is not None
            current.terminate()
            current.wait(timeout=12)
            current = None
            (folder / "manager.json").unlink(missing_ok=True)

        try:
            admin = start()
            pin = admin.current["pin"]
            clients = {}
            for role, kind in (("lead", "control"), ("viewer", "standalone")):
                invitation = admin.call("/api/admin", {
                    "op": "issue", "person": "Synthetic " + role, "role": role
                })["code"]
                terminal = folder / role
                terminal.mkdir()
                client = Bridge(terminal, kind)
                client.connect({"op": "pair", "host": "127.0.0.1", "port": port,
                                "terminal": "QA " + role, "code": invitation, "pin": pin,
                                "remember": False})
                assert len(client.call("/api/state")["plan"]["tasks"]) == 16
                clients[role] = client
            before = clients["lead"].call("/api/state")
            state = clients["lead"].call("/api/change", {
                "op": "status", "id": before["plan"]["tasks"][0]["id"],
                "status": 3, "request": unique(), "run": before["run"],
                "sid": before["sid"], "kind": before["kind"], "rev": before["rev"]
            })
            observed = clients["viewer"].call("/api/state")
            assert observed["rev"] == state["rev"]
            print("PASS lead write and viewer read through pinned HTTPS")

            # A fast subscription should keep the established TLS connection
            # and return an unchanged marker after the short center wait.
            for role in ("lead", "viewer"):
                client = clients[role]
                snapshot = client.call("/api/state?wait=2")
                assert snapshot["run"] == state["run"]
                assert snapshot["rev"] == state["rev"]
                query = "?wait=2&run=%s&since=%s" % (snapshot["run"], snapshot["rev"])
                if role == "lead":
                    query += "&sid=%s&event=%s" % (snapshot["sid"], snapshot["event"])
                started = time.monotonic()
                unchanged = client.call("/api/state" + query)
                elapsed = time.monotonic() - started
                assert unchanged["same"] is True and unchanged["rev"] == snapshot["rev"]
                assert 1.7 <= elapsed < 3.3, (role, elapsed)
                print("PASS", role, "fast unchanged subscription", round(elapsed, 2), "s")

            # Keep idle HTTP connections, then interrupt the real center process.
            old_run = state["run"]
            stop()
            for role in ("lead", "viewer"):
                try:
                    clients[role].call("/api/state")
                except (OSError, ConnectionError, TimeoutError):
                    pass
                else:
                    raise AssertionError(role + " returned a stale snapshot while offline")
            print("PASS offline center rejects stale pooled responses")

            # A live TCP listener that accepts but never completes TLS models a
            # transient, non-refusing network path. It must time out in bounded
            # time and leave the next attempt free to use the original port.
            stalled = socket.socket()
            stalled.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            stalled.bind(("127.0.0.1", port))
            stalled.listen(1)
            release = threading.Event()
            def hold_tls():
                conn, _ = stalled.accept()
                with conn:
                    release.wait(25)
            waiter = threading.Thread(target=hold_tls, daemon=True)
            waiter.start()
            begun = time.monotonic()
            try:
                try:
                    clients["lead"].call("/api/live")
                except (OSError, ConnectionError, TimeoutError):
                    pass
                else:
                    raise AssertionError("stalled TLS unexpectedly returned a response")
                elapsed = time.monotonic() - begun
                assert 0.7 <= elapsed < 3.0, elapsed
                print("PASS stalled TLS handshake timed out in %.1f s" % elapsed)
            finally:
                release.set()
                stalled.close()
                waiter.join(timeout=2)

            admin = start()
            assert admin.current["pin"] == pin, "test center changed certificate"
            with ThreadPoolExecutor(max_workers=2) as pool:
                recovered = list(pool.map(lambda role: clients[role].call("/api/state"),
                                          ("lead", "viewer")))
            assert all(item["run"] != old_run and item["rev"] == state["rev"]
                       for item in recovered)
            print("PASS both roles reconnect after center restart with preserved state")

            users = admin.call("/api/admin", {"op": "summary"})["users"]
            viewer_id = next(user["id"] for user in users if user["terminal"] == "QA viewer")
            admin.call("/api/admin", {"op": "revoke", "id": viewer_id})
            try:
                clients["viewer"].call("/api/state")
            except ValueError as e:
                assert "授权" in str(e) or "配对" in str(e)
            else:
                raise AssertionError("revoked viewer retained access")
            assert clients["lead"].call("/api/state")["rev"] == state["rev"]
            print("PASS revoked viewer denied and lead remains connected")
        finally:
            if current is not None:
                stop()


if __name__ == "__main__":
    assert len(sys.argv) == 2, "usage: python qa/bridge-recovery-065.py portable-server-dir"
    bridge_retry_safety()
    bounded_dns()
    run_test(Path(sys.argv[1]).resolve())
