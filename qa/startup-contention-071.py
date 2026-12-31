"""Synthetic startup contention test. No network, GUI or existing user data.

Run python -B qa/startup-contention-071.py [source-tree]. Identical latency
assertions apply to both trees. The 0.7.0 baseline is expected to exit 1.
"""
import json
import sqlite3
import sys
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing, nullcontext
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "app"))
import center
import session_backup
import session_store

SID = "7" * 32
BUDGET_MS = 1350


def fixture(root, db):
    live = dict(sid=SID, rev=1, kind="live", lifecycle={"phase":"running"}, plan=dict(title="Synthetic", tasks=[]))
    db.executescript("""
        CREATE TABLE versions(rev INTEGER PRIMARY KEY, payload TEXT);
        CREATE TABLE events(id INTEGER PRIMARY KEY, at TEXT, actor TEXT, rev INT, detail TEXT);
    """)
    with db:
        db.execute("INSERT INTO versions VALUES(1,?)", (json.dumps(live),))
    plans = SimpleNamespace(db=db, live=live, index=lambda: [])
    # No TLS transport. Authentication runs against the real account table.
    with patch.object(center, "certify", return_value=(None, {"127.0.0.1"}, "0" * 64)):
        hub = center.Center(root, plans, threading.Condition(), {})
    hub.bind = "127.0.0.1"
    with hub.accounts:
        for role in ("lead", "viewer"):
            hub.accounts.execute("INSERT INTO users VALUES(?,?,?,?,?,0)",
                                 (role, "Synthetic", role, role, center.sha("test-" + role)))
    path = root / "sessions" / (SID + ".sqlite")
    session_store.new_file(path, live)
    return hub, path


def ms(start):
    return round((time.monotonic() - start) * 1000)


def probe(hub, role, start):
    started = time.monotonic()
    assert hub.identity("test-" + role, "127.0.0.1")[3] == role
    auth, elapsed = ms(start), ms(started)
    with hub.lock:
        assert hub.plans.live["sid"] == SID
    return {"authMs": auth, "authWaitMs": elapsed, "snapshotLockMs": ms(start)}


def summary(hub, start):
    assert hub.manage({"op": "summary"})["rev"] in (1, 2)
    return ms(start)


def exercise(root, db, pool):
    copying = threading.Event()
    slow, lookup, resolved = threading.Event(), threading.Event(), threading.Event()
    online = hasattr(session_backup, "_recording_bytes")
    hook = "_recording_bytes" if online else "_sqlite_bytes"
    original = getattr(session_backup, hook)

    def disk(*args):
        # Stall between copying the real catalogue and its session attachment.
        copying.set()
        time.sleep(2.32)
        return original(*args)

    def addresses():
        if slow.is_set():
            lookup.set()
            time.sleep(1.80)
            resolved.set()
            return ["192.168.0.124"]
        return ["192.168.0.123"]

    with patch.object(center, "address", addresses), patch.object(session_backup, hook, disk):
        hub, session = fixture(root, db)

        def concurrent_reader():
            assert copying.wait(10), "missing backup"
            return probe(hub, "viewer", time.monotonic())

        def write():
            assert copying.wait(10), "automatic backup never reached session snapshot"
            started = time.monotonic()
            with getattr(hub, "mutations", nullcontext()), hub.lock:
                wait = ms(started)
                assert bool(list(hub.dest.glob("auto-*.sqlite"))) != online, "unexpected snapshot ordering"
                hub.plans.live["rev"] = 2
                with db:
                    db.execute("INSERT INTO versions VALUES(2,?)", (json.dumps(hub.plans.live),))
                with closing(sqlite3.connect(session)) as handle, handle:
                    session_store.append(handle, "", hub.plans.live, "QA", "edit", session_store.now())
            return wait

        try:
            writer = pool.submit(write)
            concurrent = pool.submit(concurrent_reader)
            hub.ready(18000)
            # Give both versions the same 200 ms for any immediate backup
            # to reach disk. Include this scheduling delay in the measurement.
            ready = time.monotonic()
            copying.wait(0.20)
            readers = [pool.submit(probe, hub, r, ready) for r in ("lead", "viewer")]
            status = pool.submit(summary, hub, ready)
            lead, board = [f.result(timeout=10) for f in readers]
            startup_ms = status.result(timeout=10)
            write_wait_ms = writer.result(timeout=12)
            during_copy = concurrent.result(timeout=10)
            if online:
                assert write_wait_ms < BUDGET_MS
                deadline = time.monotonic()+12
                while not list(hub.dest.glob("auto-*.sqlite")) and time.monotonic()<deadline and not hub.lastError:
                    time.sleep(.02)
            assert not hub.lastError, hub.lastError
            files = list(hub.dest.glob("auto-*.sqlite"))
            assert len(files) == 1
            live, rows = session_backup.inspect_backup(files[0], lambda _: None)
            assert len(rows) == 1 and live["rev"] == 1 and hub.plans.live["rev"] == 2
            with closing(sqlite3.connect(files[0])) as bundle:
                blob = bundle.execute("SELECT data FROM pulse_backup_files").fetchone()[0]
            with closing(sqlite3.connect(":memory:")) as image:
                image.deserialize(blob)
                assert image.execute("SELECT max(rev) FROM frames").fetchone()[0] == live["rev"]
            assert db.execute("SELECT max(rev) FROM versions").fetchone()[0] == 2
            with closing(sqlite3.connect(session)) as image:
                assert image.execute("SELECT max(rev) FROM frames").fetchone()[0] == 2

            slow.set()
            hub._address_due = 0
            start = time.monotonic()
            status = pool.submit(summary, hub, start)
            assert lookup.wait(4), "address lookup was not exercised"
            viewer = pool.submit(probe, hub, "viewer", time.monotonic()).result(timeout=8)
            lookup_ms = status.result(timeout=8)
            assert resolved.wait(4)
            if hasattr(hub, "_refreshing"):
                deadline = time.monotonic() + 3
                while hub._refreshing and time.monotonic() < deadline:
                    time.sleep(0.01)
                assert not hub._refreshing
                assert hub.manage({"op": "summary"})["addresses"] == ["192.168.0.124"]
            values = dict(lead=lead, viewer=board, startupSummaryMs=startup_ms, writerWaitMs=write_wait_ms,
                          automaticBackupRev=1, liveRev=2, duringBackup=during_copy,
                          addressSummaryMs=lookup_ms, concurrentViewer=viewer)
            print(json.dumps(values, sort_keys=True), flush=True)
            assert max(lead["snapshotLockMs"], board["snapshotLockMs"], startup_ms,
                       lookup_ms, viewer["snapshotLockMs"], during_copy["snapshotLockMs"]) < BUDGET_MS, values
            print("PASS startup readers, address lookup isolation, consistent automatic backup")
        finally:
            hub.publication.close()
            hub.accounts.close()


if __name__ == "__main__":
    if hasattr(center, "STARTUP_BACKUP_GRACE"):
        assert center.STARTUP_BACKUP_GRACE >= 5.0
        center.STARTUP_BACKUP_GRACE = 1.0
    with tempfile.TemporaryDirectory(prefix="pulse-contention-071-") as tmp:
        directory = Path(tmp)
        with closing(sqlite3.connect(directory / "catalog.sqlite", check_same_thread=False)) as connection:
            with ThreadPoolExecutor(max_workers=5) as workers:
                exercise(directory, connection, workers)
