"""Synthetic complete-backup, rejection and interrupted-restore tests."""
import json
import os
import sqlite3
import sys
import tempfile
from contextlib import closing
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "app"))
import session_backup as backup


def verify(plan):
    if not isinstance(plan, dict) or not isinstance(plan.get("tasks"), list):
        raise ValueError("invalid plan")
    return plan


def make_archive(path, version, value):
    path.parent.mkdir(exist_ok=True)
    with closing(sqlite3.connect(path)) as conn:
        conn.execute(f"PRAGMA user_version={version}")
        conn.execute("CREATE TABLE record(value TEXT)")
        conn.execute("INSERT INTO record VALUES(?)", (value,))
        conn.commit()


def read_archive(path):
    with closing(sqlite3.connect(path)) as conn:
        return conn.execute("SELECT value FROM record").fetchone()[0]


def live(db):
    return json.loads(db.execute("SELECT payload FROM versions ORDER BY rev DESC LIMIT 1").fetchone()[0])


def set_live(db, revision):
    doc = {"sid": "a" * 32, "kind": "live", "rev": revision, "plan": {"tasks": [{"name": "synthetic"}]}}
    with db:
        db.execute("INSERT INTO versions VALUES(?,?)", (revision, json.dumps(doc)))


def reject(fn):
    try:
        fn()
    except (ValueError, RuntimeError, FileExistsError):
        return
    raise AssertionError("bad input was accepted")


with tempfile.TemporaryDirectory(prefix="pulse-070-backup-") as temp:
    root = Path(temp)
    for folder in backup.BUCKETS:
        (root / folder).mkdir()
    (root / "backups").mkdir()
    sid1, sid2 = "a" * 32, "b" * 32
    make_archive(root / "sessions" / (sid1 + ".sqlite"), 2, "original live session")
    make_archive(root / "imported" / (sid2 + ".sqlite"), 1, "original import")
    (root / "service.json").write_text('{"secret":"synthetic"}')
    (root / "server.key").write_text("synthetic-only")
    with closing(sqlite3.connect(root / "catalog.sqlite")) as db:
        db.execute("PRAGMA journal_mode=DELETE")
        db.execute("PRAGMA synchronous=FULL")
        db.execute("CREATE TABLE versions(rev INTEGER PRIMARY KEY,payload TEXT)")
        set_live(db, 1)
        name = backup.create_backup(db, root, root / "backups" / "complete.sqlite")
        assert name == "complete.sqlite"
        source = root / "backups" / name
        got, rows = backup.inspect_backup(source, verify)
        assert got["rev"] == 1 and len(rows) == 2
        with closing(sqlite3.connect(source)) as image:
            names = {n for n, in image.execute("SELECT name FROM sqlite_master")}
            assert "users" not in names and "pulse_backup_files" in names
        reject(lambda: backup.create_backup(db, root, source))
        set_live(db, 2)
        (root / "sessions" / (sid1 + ".sqlite")).unlink()
        make_archive(root / "sessions" / (sid1 + ".sqlite"), 2, "modified")
        (root / "imported" / (sid2 + ".sqlite")).unlink()
        make_archive(root / "imported" / (sid2 + ".sqlite"), 1, "modified")
        make_archive(root / "sessions" / ("c" * 32 + ".sqlite"), 2, "extra")
        restored = backup.restore_backup(db, root, source, verify)
        assert restored["rev"] == 1
        assert live(db)["rev"] == 1
        assert read_archive(root / "sessions" / (sid1 + ".sqlite")) == "original live session"
        assert read_archive(root / "imported" / (sid2 + ".sqlite")) == "original import"
        assert not (root / "sessions" / ("c" * 32 + ".sqlite")).exists()
        assert (root / "service.json").read_text() == '{"secret":"synthetic"}'
        assert (root / "server.key").read_text() == "synthetic-only"
        assert not (root / backup.JOURNAL).exists()
        print("PASS complete catalogue, active sessions, imports and protected system files")

        # Malformed bundle and mismatched embedded bytes fail before the live
        # catalogue or either active directory changes.
        bad = root / "backups" / "bad.sqlite"
        with closing(sqlite3.connect(bad)) as output:
            with closing(sqlite3.connect(source)) as original:
                original.backup(output)
            output.execute("UPDATE pulse_backup_files SET sha256=? WHERE name=?", ("0" * 64, sid1 + ".sqlite"))
            output.commit()
        reject(lambda: backup.restore_backup(db, root, bad, verify))
        assert live(db)["rev"] == 1 and read_archive(root / "sessions" / (sid1 + ".sqlite")) == "original live session"
        missing = root / "backups" / "legacy.sqlite"
        with closing(sqlite3.connect(missing)) as old:
            old.execute("CREATE TABLE versions(rev INT,payload TEXT)")
            old.commit()
        reject(lambda: backup.restore_backup(db, root, missing, verify))
        print("PASS corrupted and incomplete bundles rejected without changing live data")

        # Simulate interruption after the old directory was moved, before
        # catalogue commit. Startup must restore it from the journal.
        token = "d" * 32
        stage = root / (".pulse-restore-" + token)
        stage.mkdir()
        for bucket in backup.BUCKETS:
            (stage / (bucket + "-new")).mkdir()
            make_archive(stage / (bucket + "-new") / ("e" * 32 + ".sqlite"), 2, "replacement")
        backup._write_journal(root, {"id": token, "had": {"sessions": True, "imported": True}})
        os.replace(root / "sessions", stage / "sessions-old")
        os.replace(stage / "sessions-new", root / "sessions")
        assert backup.recover_pending(root) is False
        assert read_archive(root / "sessions" / (sid1 + ".sqlite")) == "original live session"
        assert read_archive(root / "imported" / (sid2 + ".sqlite")) == "original import"
        assert not (root / backup.JOURNAL).exists()
        print("PASS interrupted restore rolled back on startup")

        # A committed catalogue marker means recovery must retain new
        # directories and finish cleanup after a process interruption.
        token = "f" * 32
        stage = root / (".pulse-restore-" + token)
        stage.mkdir()
        for bucket in backup.BUCKETS:
            (stage / (bucket + "-new")).mkdir()
            make_archive(stage / (bucket + "-new") / ("e" * 32 + ".sqlite"), 2, "committed")
        backup._write_journal(root, {"id": token, "had": {"sessions": True, "imported": True}})
        for bucket in backup.BUCKETS:
            os.replace(root / bucket, stage / (bucket + "-old"))
            os.replace(stage / (bucket + "-new"), root / bucket)
        db.execute("DROP TABLE IF EXISTS pulse_restore_marker")
        db.execute("CREATE TABLE pulse_restore_marker(id TEXT NOT NULL)")
        db.execute("INSERT INTO pulse_restore_marker VALUES(?)", (token,))
        db.commit()
    assert backup.recover_pending(root) is True
    assert read_archive(root / "sessions" / ("e" * 32 + ".sqlite")) == "committed"
    assert not (root / backup.JOURNAL).exists()
    print("PASS committed restore finished on startup")
