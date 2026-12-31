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


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "app"))
from bridge import Bridge
from plans import unique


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
    with tempfile.TemporaryDirectory(prefix="pulse-bridge-recovery-064-") as tmp:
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
                assert 4 <= elapsed < 22, elapsed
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
    assert len(sys.argv) == 2, "usage: python qa/bridge-recovery-064.py portable-server-dir"
    run_test(Path(sys.argv[1]).resolve())
