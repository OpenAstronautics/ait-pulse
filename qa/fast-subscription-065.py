"""Synthetic loopback checks for negotiated polling and ordered board ACKs."""
import concurrent.futures
import http.client
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "app"
sys.path.insert(0, str(APP))
from field import center_route, compatible_data
from center import Center
from threading import Condition, RLock
from types import SimpleNamespace


def request(port, route, *, token=None, body=None):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=12)
    headers = {"X-Pulse": token} if token else {}
    if body is not None:
        headers["Content-Type"] = "application/json"
        payload = json.dumps(body)
        method = "POST"
    else:
        payload = None
        method = "GET"
    try:
        conn.request(method, route, payload, headers)
        response = conn.getresponse()
        data = response.read()
        assert response.status == 200, (route, response.status, data[:150])
        return json.loads(data) if route.startswith("/api/") else data
    finally:
        conn.close()


def check_public():
    center = Center.__new__(Center)
    center.lock = Condition(RLock())
    center.hall = True
    center.alias = False
    center.generation = 1
    center.plans = SimpleNamespace(live=dict(rev=3, updated="synthetic",
        plan=dict(day="2026-01-01", tasks=[], sample=False)))
    first = center.public({}, "run")
    assert first["pollWait"] == 2 and first["run"] == "run-1"
    start = time.monotonic()
    unchanged = center.public(dict(run="run-1", since="3"), "run")
    assert unchanged == dict(same=True, epoch=unchanged["epoch"],
                             run="run-1", rev=3, pollWait=2)
    assert 1.6 <= time.monotonic() - start < 4


def check(app):
    assert center_route("/api/state?sid=test&wait=2&ignored=secret") == "/api/state?sid=test&wait=2"
    for invalid in ("0", "200", "2" * 10000):
        try:
            center_route("/api/state?wait=" + invalid)
        except ValueError:
            pass
        else:
            raise AssertionError("invalid subscription wait accepted")
    assert compatible_data({"pollWait": 2}, False)["pollWait"] == 2
    check_public()
    with tempfile.TemporaryDirectory(prefix="pulse-fast-poll-065-") as folder:
        process = subprocess.Popen(
            [sys.executable, "-B", "-u", str(app / "server.py"), "--no-open",
             "--port", "0", "--demo", "--data", folder],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            env={**os.environ, "LOCALAPPDATA": folder, "APPDATA": folder})
        try:
            line = process.stdout.readline().decode()
            match = re.search(r"127\.0\.0\.1:(\d+)", line)
            assert match, line
            port = int(match.group(1))
            deadline = time.monotonic() + 60
            while True:
                try:
                    assert b'"product":"AIT-Pulse"' in request(port, "/health")
                    page = request(port, "/control").decode()
                    break
                except (TimeoutError, ConnectionError, OSError):
                    if time.monotonic() >= deadline:
                        raise
                    time.sleep(0.2)
            token = re.search(r'<meta name="pulse" content="([^"]+)"', page).group(1)
            initial = request(port, "/api/state?sid=&wait=2", token=token)
            assert initial["pollWait"] == 2 and initial["plan"]["tasks"]
            legacy = request(port, "/api/state?sid=", token=token)
            assert legacy["pollWait"] == 8
            board = request(port, "/api/state?sid=&wait=2")
            assert board["pollWait"] == 2 and board["run"] == initial["run"]
            same = "/api/state?sid=&run=%s&since=%s&event=%s" % (
                initial["run"], initial["rev"], initial["event"])
            start = time.monotonic()
            negotiated = request(port, same + "&wait=2", token=token)
            elapsed = time.monotonic() - start
            assert negotiated["same"] and negotiated["pollWait"] == 2
            assert 1.6 <= elapsed < 5, elapsed
            start = time.monotonic()
            old = request(port, same, token=token)
            elapsed_old = time.monotonic() - start
            assert old["same"] and old["pollWait"] == 8
            assert 7.5 <= elapsed_old < 12, elapsed_old

            def snapshot(_):
                value = request(port, "/api/state?sid=&wait=2", token=token)
                assert value["rev"] == initial["rev"] and value["run"] == initial["run"]
                return value
            start = time.monotonic()
            with concurrent.futures.ThreadPoolExecutor(max_workers=24) as pool:
                assert len(list(pool.map(snapshot, range(120)))) == 120
            print("PASS 120 concurrent negotiated snapshots", round(time.monotonic() - start, 3))

            def ack(seq, rev, visible=True):
                return request(port, "/api/ack", body=dict(
                    key="synthetic-board", run=initial["run"], rev=rev,
                    visible=visible, page="1/1", seq=seq))
            assert ack(2, initial["rev"])["matched"] == 1
            assert ack(1, -1, False)["matched"] == 1
            assert ack(2, -1, False)["matched"] == 1
            assert request(port, "/api/ack", body=dict(
                key="synthetic-board", run=initial["run"], rev=-1,
                visible=False, page="1/1"))["matched"] == 1
            assert ack(3, -1, False)["matched"] == 0
            assert ack(4, initial["rev"])["matched"] == 1
            assert request(port, "/api/ack", body=dict(
                key="legacy-board", run=initial["run"], rev=initial["rev"],
                visible=True, page="1/1"))["matched"] == 2
            print("PASS 2s negotiated, 8s legacy and late ACK ordering",
                  round(elapsed, 3), round(elapsed_old, 3))
        finally:
            process.terminate()
            try:
                process.communicate(timeout=8)
            except subprocess.TimeoutExpired:
                process.kill()
                process.communicate(timeout=8)


if __name__ == "__main__":
    check(APP)
