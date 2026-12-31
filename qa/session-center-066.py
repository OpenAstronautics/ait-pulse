"""Isolated HTTPS integration checks for portable session archives.

Runs a new center against synthetic data in a temporary directory. Accepts an
optional packaged server directory with server.py and runtime/python.exe.
"""
import argparse
import base64
import hashlib
import http.client
import json
import os
import re
import socket
import ssl
import subprocess
import sys
import tempfile
import time
import uuid
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("package", nargs="?", type=Path, default=ROOT / "app")
args = parser.parse_args()
package = args.package.resolve()
assert (package / "server.py").is_file(), "server.py missing"
sys.path.insert(0, str(package))
from bridge import Bridge
from session_archive import SessionArchive


def request(port, ctx, route, body=None, *, secret=None, expected=200):
    conn = http.client.HTTPSConnection("127.0.0.1", port, context=ctx, timeout=20)
    headers = {"X-Pulse-Protocol": "1.1", "X-Pulse-Schema": "1.1"}
    if secret:
        headers["Authorization"] = "Bearer " + secret
    if body is not None:
        headers["Content-Type"] = "application/json"
    try:
        conn.request("POST" if body is not None else "GET", route,
                     None if body is None else json.dumps(body), headers)
        result = conn.getresponse()
        payload = result.read()
        status = result.status
        assert status == expected, (route, status, expected, payload[:220])
        return json.loads(payload)
    finally:
        conn.close()


def expired_preview_check():
    archive = SessionArchive.__new__(SessionArchive)
    archive.previews = {"expired": {"expires_at": time.time() - 1}}
    try:
        archive.delete({"token": "expired"})
    except ValueError as exc:
        assert "过期" in str(exc)
    else:
        raise AssertionError("expired preview was accepted")
    assert "expired" not in archive.previews


def trial():
    with tempfile.TemporaryDirectory(prefix="pulse-session-center-066-") as temp:
        root = Path(temp)
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        (root / "service.json").write_text(json.dumps(dict(
            bind="127.0.0.1", port=port, interval=60, retention=3)), encoding="utf8")
        runtime = package / "runtime" / "python.exe"
        python = runtime if runtime.exists() else Path(sys.executable)
        process = subprocess.Popen(
            [str(python), "-I", "-B", "-X", "utf8", str(package / "server.py"),
             "--center", "--managed", "--data", str(root)],
            stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
            env={**os.environ, "LOCALAPPDATA": str(root), "APPDATA": str(root)})
        try:
            deadline = time.monotonic() + 120
            while not (root / "manager.json").exists():
                if process.poll() is not None or time.monotonic() > deadline:
                    raise AssertionError("synthetic center did not start")
                time.sleep(0.1)
            admin = Bridge(root, "manager")
            admin.manager = lambda: json.loads((root / "manager.json").read_text("utf8"))
            def manage(op, **values):
                return admin.call("/api/admin", dict(op=op, **values))
            deadline = time.monotonic() + 30
            while True:
                try:
                    manage("summary")
                    break
                except (OSError, TimeoutError):
                    if time.monotonic() > deadline:
                        raise
                    time.sleep(0.2)
            context = ssl.create_default_context(cafile=str(root / "pulse.pem"))
            invite = manage("issue", person="Synthetic commander", role="lead")["code"]
            lead = request(port, context, "/api/pair", dict(code=invite, terminal="QA lead"))
            secret = lead["secret"]
            invite = manage("issue", person="Synthetic viewer", role="viewer")["code"]
            viewer = request(port, context, "/api/pair", dict(code=invite, terminal="QA board", board=True))["secret"]
            request(port, context, "/api/admin", dict(op="session-list"), expected=403)
            request(port, context, "/api/admin", dict(op="session-list"), secret=secret, expected=403)
            request(port, context, "/api/admin", dict(op="session-list"), secret=viewer, expected=403)
            request(port, context, "/api/change", dict(op="demo"), secret=viewer, expected=403)

            def state(sid=""):
                return request(port, context, "/api/state?sid=" + sid, secret=secret)
            def change(current, op, **values):
                return request(port, context, "/api/change", dict(
                    op=op, run=current["run"], rev=current["rev"], sid=current["sid"],
                    kind=current["kind"], request=uuid.uuid4().hex, **values), secret=secret)
            def draft_from(live, model):
                return change(live, "new", copy=True, model=model, place="Synthetic bay",
                              day="2026-01-01", stage="QA", serial="SYN-001")
            def publish(draft, live):
                return change(draft, "publish", liveRev=live["rev"], liveId=live["sid"])
            def live_and_draft_unchanged(live, draft):
                for original in (live, draft):
                    current = state(original["sid"])
                    assert (current["sid"], current["kind"], current["rev"], current["plan"]) == (
                        original["sid"], original["kind"], original["rev"], original["plan"])

            first = change(state(), "demo")
            assert first["kind"] == "live" and len(first["plan"]["tasks"]) == 16
            first = change(first, "create", name="Synthetic private task", short="Synthetic alias",
                           note="Only a synthetic note", team="QA", start=570, minutes=30)
            assert len(first["plan"]["tasks"]) == 17
            first_draft = draft_from(first, "Synthetic Model A")
            first_published = publish(first_draft, first)
            assert first_published["kind"] == "live" and first_published["sid"] == first_draft["sid"]
            assert any(row["id"] == "shelf:" + first["sid"]
                       for row in manage("session-list")["sources"])
            assert any(row["source"] == "shelf:" + first["sid"]
                       for row in manage("session-list")["sessions"])

            first_published = change(first_published, "status",
                                     id=first_published["plan"]["tasks"][0]["id"], status=1)
            second_draft = draft_from(first_published, "Synthetic Model B")
            second_published = publish(second_draft, first_published)
            assert second_published["kind"] == "live" and second_published["sid"] == second_draft["sid"]
            index = manage("session-list")
            assert {"shelf:" + first["sid"], "shelf:" + first_published["sid"]} <= {
                row["id"] for row in index["sources"]}
            assert {"shelf:" + first["sid"], "shelf:" + first_published["sid"]} <= {
                row["source"] for row in index["sessions"]}
            print("PASS successive publishing automatically archives closed sessions", flush=True)

            retained_draft = draft_from(second_published, "Synthetic Model C")
            live_and_draft_unchanged(second_published, retained_draft)
            source_id = "shelf:" + first_published["sid"]
            saved = manage("session-save", sourceId=source_id)
            saved_id = saved["id"]
            opened = manage("session-open", id=saved_id)
            assert opened["readonly"] and opened["snapshot"]["kind"] == "old"
            assert opened["snapshot"]["plan"]["model"] == "Synthetic Model A"
            assert opened["snapshot"]["sid"] == first_published["sid"]
            exported = manage("session-export", id=saved_id)
            contents = base64.b64decode(exported["base64"], validate=True)
            assert contents.startswith(b"SQLite format 3\x00")
            assert hashlib.sha256(contents).hexdigest() == exported["sha256"]
            ephemeral_count = len(manage("session-list")["sessions"])
            if os.getenv('PULSE_SESSION_FIXTURE'):
                with Path(os.environ['PULSE_SESSION_FIXTURE']).open('xb') as out:
                    out.write(contents)
            direct = manage("session-export", sourceId=source_id)
            assert base64.b64decode(direct["base64"], validate=True).startswith(b"SQLite format 3\x00")
            assert len(manage("session-list")["sessions"]) == ephemeral_count
            imported = manage("session-import", base64=exported["base64"])
            assert imported["readonly"] and imported["id"] != saved_id
            assert manage("session-open", id=imported["id"])["snapshot"]["plan"] == opened["snapshot"]["plan"]
            live_and_draft_unchanged(second_published, retained_draft)
            print("PASS administrator list/save/open/export/import and online data isolation", flush=True)

            def error(op, **values):
                try:
                    manage(op, **values)
                except ValueError:
                    return
                raise AssertionError("invalid operation accepted: " + op)
            error("session-open", id="../escape")
            error("session-import", base64="not base64")
            error("session-delete", token="expired-or-unknown")
            preview = manage("session-preview", action="delete-session", ids=[saved_id])
            assert preview["count"] == 1 and preview["items"][0]["id"] == saved_id
            error("session-clear", token=preview["token"])
            fresh_preview = manage("session-preview", action="delete-session", ids=[saved_id])
            deleted = manage("session-delete", token=fresh_preview["token"])
            assert deleted["deleted"] == 1 and deleted["backups"]
            error("session-delete", token=fresh_preview["token"])
            error("session-open", id=saved_id)
            assert manage("session-open", id=imported["id"])["readonly"]
            live_and_draft_unchanged(second_published, retained_draft)

            preview = manage("session-preview", action="clear-sessions")
            session_count = len(manage("session-list")["sessions"])
            assert preview["count"] == session_count and session_count >= 2
            cleared = manage("session-clear", token=preview["token"])
            assert cleared["deleted"] == session_count and not manage("session-list")["sessions"]
            assert cleared["backups"] and all(x.startswith("session-recovery/") for x in cleared["backups"])
            live_and_draft_unchanged(second_published, retained_draft)

            preview = manage("session-preview", action="clear-sources")
            source_count = len(manage("session-list")["sources"])
            assert preview["count"] == source_count and source_count >= 2
            cleared = manage("session-clear", token=preview["token"])
            assert cleared["deleted"] == source_count and not manage("session-list")["sources"]
            assert cleared["backups"] and all(x.startswith("before-session-delete") for x in cleared["backups"])
            live_and_draft_unchanged(second_published, retained_draft)
            expired_preview_check()
            print("PASS preview/delete/clear, rejection, expiry and protected live/draft", flush=True)
        finally:
            process.stdin.close()
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=10)


if __name__ == "__main__":
    trial()
