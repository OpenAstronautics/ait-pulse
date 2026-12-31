"""Start an isolated synthetic Pulse center with an intentionally slow auto backup."""
import json
from pathlib import Path
import runpy
import sys
import threading
import time

root = Path(sys.argv[1])
mode = sys.argv[2]
hold = float(sys.argv[3])
assert root.name.startswith("pulse-slow-start-071-") and mode in ("pair", "restart")
assert 0 <= hold <= 30
sys.path.insert(0, str(Path.cwd()))
import center
from bridge import Bridge
from plans import unique

folder = root / "center"
settings = folder / "service.json"
original_ready = center.Center.ready
original_backup = center.session_backup.create_backup


def signal(event, **fields):
    print("QA " + json.dumps({"name": event, "stamp": time.time_ns() // 1000000, **fields}), flush=True)


def pair(hub):
    try:
        clients = {}
        for role, kind in (("lead", "control"), ("viewer", "standalone")):
            code = hub.manage(dict(op="issue", role=role, person="Synthetic " + role))["code"]
            (root / kind).mkdir()
            client = Bridge(root / kind, kind)
            client.connect(dict(op="pair", host="127.0.0.1", port=hub.port,
                                terminal="Loopback " + role, code=code,
                                pin=hub.pin, remember=True))
            clients[kind] = client
        state = clients["control"].call("/api/state")
        assert len(state["plan"]["tasks"]) == 16
        task = state["plan"]["tasks"][0]
        status = 3 if task["status"] != 3 else 1
        updated = clients["control"].call("/api/change", dict(
            op="status", id=task["id"], status=status, request=unique(), run=state["run"],
            sid=state["sid"], kind=state["kind"], rev=state["rev"]))
        assert clients["standalone"].call("/api/state")["rev"] == updated["rev"]
        signal("paired", port=hub.port, pin=hub.pin, oldRun=updated["run"], sid=updated["sid"],
               rev=updated["rev"], taskId=task["id"], status=status)
    except Exception as error:
        signal("failure", reason=type(error).__name__)
        raise


def ready(self, port):
    original_ready(self, port)
    if mode == "pair":
        self.cfg["port"] = port
        center.atom(settings, self.cfg)
        threading.Thread(target=pair, args=(self,), daemon=True).start()


def backup(db, folder, target, **options):
    if mode != "restart" or not target.name.startswith("auto-"):
        return original_backup(db, folder, target, **options)
    signal("backupStart")
    time.sleep(hold)
    result = original_backup(db, folder, target, **options)
    assert target.stat().st_size > 0
    signal("backupEnd")
    return result


if mode == "pair":
    folder.mkdir()
    center.atom(settings, {"bind": "127.0.0.1", "port": 0, "interval": 60, "retention": 2})
else:
    center.STARTUP_BACKUP_GRACE = 0
center.Center.ready = ready
center.session_backup.create_backup = backup
sys.argv = ["server.py", "--data", str(folder), "--center", "--demo", "--managed", "--no-open"]
runpy.run_path(str(Path.cwd() / "server.py"), run_name="__main__")
