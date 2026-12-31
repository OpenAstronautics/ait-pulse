"""Synthetic HTTPS acceptance for the 0.7.2 session lifecycle and databases.

The center runs from a temporary directory. No installed profile is opened.
The optional argument points at a packaged Server payload.
"""
import argparse
import base64
from contextlib import closing
import hashlib
import http.client
import json
import os
import socket
import sqlite3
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


def request(port, context, route, body=None, *, secret=None, expected=200):
    conn = http.client.HTTPSConnection("127.0.0.1", port, context=context, timeout=20)
    headers = {"X-Pulse-Protocol": "1.1", "X-Pulse-Schema": "1.1"}
    if secret:
        headers["Authorization"] = "Bearer " + secret
    if body is not None:
        headers["Content-Type"] = "application/json"
    try:
        conn.request("POST" if body is not None else "GET", route,
                     None if body is None else json.dumps(body), headers)
        response = conn.getresponse()
        payload = response.read()
        allowed = expected if isinstance(expected, tuple) else (expected,)
        assert response.status in allowed, (route, response.status, expected, payload[:250])
        return json.loads(payload)
    finally:
        conn.close()


def phase(state, expected):
    assert state["lifecycle"]["phase"] == expected, (state["sid"], state["lifecycle"], expected)


def trial():
    with tempfile.TemporaryDirectory(prefix="pulse-session-center-070-") as temp:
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
                assert process.poll() is None and time.monotonic() < deadline, "synthetic center did not start"
                time.sleep(0.1)
            admin = Bridge(root, "manager")
            admin.manager = lambda: json.loads((root / "manager.json").read_text("utf8"))

            def manage(op, **values):
                return admin.call("/api/admin", dict(op=op, **values))

            deadline = time.monotonic() + 90
            while True:
                try:
                    assert manage("summary")["version"] == "0.7.2"
                    break
                except (OSError, TimeoutError):
                    assert time.monotonic() < deadline
                    time.sleep(0.2)
            context = ssl.create_default_context(cafile=str(root / "pulse.pem"))
            invitation = manage("issue", person="Synthetic commander", role="lead")["code"]
            lead = request(port, context, "/api/pair", dict(code=invitation, terminal="QA lead"))["secret"]
            invitation = manage("issue", person="Synthetic viewer", role="viewer")["code"]
            viewer = request(port, context, "/api/pair", dict(
                code=invitation, terminal="QA board", board=True))["secret"]
            request(port, context, "/api/admin", dict(op="session-list"), expected=403)
            request(port, context, "/api/admin", dict(op="session-list"), secret=lead, expected=403)
            request(port, context, "/api/admin", dict(op="session-list"), secret=viewer, expected=403)
            request(port, context, "/api/change", dict(op="new"), secret=viewer, expected=403)

            def state(sid=""):
                return request(port, context, "/api/state?sid=" + sid, secret=lead)

            def change(current, op, *, expected=200, **values):
                return request(port, context, "/api/change", dict(
                    op=op, run=current["run"], rev=current["rev"], sid=current["sid"],
                    kind=current["kind"], request=uuid.uuid4().hex, **values),
                    secret=lead, expected=expected)

            def draft(current, name):
                created = change(current, "new", copy=False, day="2030-01-02",
                                 model=name, place="Synthetic bay", stage="QA",
                                 serial="SYN-001", workspaceName="Synthetic")
                phase(created, "draft")
                return change(created, "create", name="Synthetic task " + name,
                              short=name, team="QA", note="No operational data",
                              start=570, minutes=30)

            def publish(current_draft, live):
                return change(current_draft, "publish", liveRev=live["rev"], liveId=live["sid"])

            def transition(current, operation, *, expected=200, **values):
                return change(current, operation, expected=expected, **values)

            idle = state()
            phase(idle, "idle")
            assert not list((root / "sessions").glob("*.sqlite"))
            first_draft = draft(idle, "A")
            assert state()["sid"] == idle["sid"] and not list((root / "sessions").glob("*.sqlite"))
            first = publish(first_draft, idle)
            phase(first, "running")
            assert first["sid"] == first_draft["sid"]
            first_file = root / "sessions" / (first["sid"] + ".sqlite")
            assert first_file.is_file(), "first published session must have its own database"
            with closing(sqlite3.connect(first_file.as_uri() + "?mode=ro", uri=True)) as db:
                assert db.execute("PRAGMA user_version").fetchone()[0] == 2
                assert db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
            assert not any(x["id"] == first["sid"] for x in manage("session-list")["sessions"])
            task_id = first["plan"]["tasks"][0]["id"]
            first = change(first, "status", id=task_id, status=1)
            phase(first, "running")
            transition(first, "finish", expected=400)
            assert state()["rev"] == first["rev"]
            paused = transition(first, "pause", reason="Synthetic pause")
            phase(paused, "paused")
            change(paused, "status", id=task_id, status=4, expected=400)
            assert state()["rev"] == paused["rev"]
            resumed = transition(paused, "resume")
            phase(resumed, "running")
            done = change(resumed, "status", id=task_id, status=4)
            ended = transition(done, "finish", reason="Synthetic completion")
            phase(ended, "ended")
            assert ended["sid"] == first["sid"] and state()["rev"] == ended["rev"]
            change(ended, "create", name="Late edit", expected=400)
            index = manage("session-list")
            row = next(x for x in index["sessions"] if x["id"] == ended["sid"])
            assert row["protected"] is True and row["phase"] == "ended"
            final = manage("session-open", id=ended["sid"])
            assert final["readonly"] and final["snapshot"]["lifecycle"]["phase"] == "ended"
            assert final["snapshot"]["plan"]["tasks"][0]["done"], "actual completion lost"
            assert len(final["frames"]) >= 5
            assert all({"at", "rev", "actor", "action", "index"} <= set(f) for f in final["frames"])
            assert [f["index"] for f in final["frames"]] == list(range(len(final["frames"])))
            for i in (0, len(final["frames"]) - 1):
                frame = manage("session-frame", id=ended["sid"], index=i)
                assert frame["readonly"] and frame["snapshot"]["sid"] == ended["sid"]
            latest = manage("session-frame", id=ended["sid"],
                            index=len(final["frames"]) - 1)["snapshot"]
            assert latest["lifecycle"]["phase"] == "ended"
            try:
                manage("session-preview", action="delete-session", ids=[ended["sid"]])
            except ValueError:
                pass
            else:
                raise AssertionError("current ended session could be deleted")
            print("PASS draft/start/pause/resume/end, per-session DB, frames and protected live", flush=True)

            second_draft = draft(ended, "B")
            second = publish(second_draft, ended)
            phase(second, "running")
            assert second["sid"] != ended["sid"] and first_file.is_file()
            assert any(x["id"] == ended["sid"] for x in manage("session-list")["sessions"])
            transition(second, "abort", reason="", expected=400)
            aborted = transition(second, "abort", reason="Synthetic equipment stop")
            phase(aborted, "aborted")
            assert manage("session-open", id=aborted["sid"])["snapshot"]["lifecycle"]["reason"]
            print("PASS ended-to-next transition, abort reason and historical retention", flush=True)

            source = manage("session-export", id=ended["sid"])
            content = base64.b64decode(source["base64"], validate=True)
            assert content.startswith(b"SQLite format 3\x00")
            assert hashlib.sha256(content).hexdigest() == source["sha256"]
            if os.getenv("PULSE_SESSION_FIXTURE"):
                with Path(os.environ["PULSE_SESSION_FIXTURE"]).open("xb") as output:
                    output.write(content)
            archive_id = ended["sid"]
            preview = manage("session-preview", action="delete-session", ids=[archive_id])
            assert preview["count"] == 1
            deleted = manage("session-delete", token=preview["token"])
            assert deleted["deleted"] == 1
            assert not first_file.exists() and manage("session-list")["trash"]
            imported = manage("session-import", base64=source["base64"])
            assert imported["readonly"] and imported["id"] != archive_id
            duplicate = manage("session-import", base64=source["base64"])
            assert duplicate["duplicate"] and duplicate["id"] == imported["id"]
            assert manage("session-open", id=imported["id"])["snapshot"]["plan"] == final["snapshot"]["plan"]
            assert state()["sid"] == aborted["sid"] and state()["rev"] == aborted["rev"]
            print("PASS SQLite export/import deduplication and live isolation", flush=True)

            # Deleted historical archives remain restorable after import.
            trash = next(x for x in manage("session-list")["trash"] if x["originalId"] == archive_id)
            recovered = manage("session-recover", id=trash["id"])
            assert recovered["id"] == archive_id and first_file.is_file()
            assert manage("session-open", id=archive_id)["snapshot"]["lifecycle"]["phase"] == "ended"
            assert state()["sid"] == aborted["sid"] and state()["rev"] == aborted["rev"]
            print("PASS archive recovery without replacing online test", flush=True)
            # The review path is not a maintenance interface.
            def review(op, user=lead, expected=200, **kw):
                return request(port, context, "/api/review", dict(op=op, **kw), secret=user, expected=expected)
            review("session-list", viewer, 403)
            review("session-delete", expected=403, token="disabled")
            assert review("session-frame",id=archive_id,index=0)["readonly"]
            assert review("session-open",id=archive_id)["snapshot"]["sid"] == archive_id
            assert len(review("session-list")["sessions"]) >= 2
            saved = manage("backup")["created"]
            third = publish(draft(aborted,"C"),aborted)
            def admin_transition(st, op, reason):
                return manage("session-transition", sid=st["sid"], rev=st["rev"],
                              request=uuid.uuid4().hex, action=op, reason=reason)
            def reject_admin(st,op,reason):
                try:
                    admin_transition(st,op,reason)
                except ValueError:
                    return
                raise AssertionError("unsafe admin transition")
            reject_admin(third,"pause"," ")
            admin_transition(third,"pause","Synthetic hold")
            phase(state(),"paused")
            reject_admin(third,"resume","Stale revision")
            admin_transition(state(),"resume","Synthetic continue")
            phase(state(),"running")
            admin_transition(state(),"abort","Synthetic administrator stop")
            phase(state(),"aborted")
            old_rev = state()["rev"]
            manage("restore",file=saved)
            restored=state()
            assert restored["sid"]==aborted["sid"] and restored["rev"]>old_rev
            assert manage("session-open", id=archive_id)["readonly"]
            assert not any(x["id"]==third["sid"] for x in manage("session-list")["sessions"])
            print("PASS lead-only read-only review, guarded admin transitions, catalog and attached files restored",flush=True)

        finally:
            process.stdin.close()
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=10)


if __name__ == "__main__":
    trial()
