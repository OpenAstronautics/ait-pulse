"""Consistent catalogue and recording snapshots with crash-recoverable restore.

Scheduled snapshots use incremental SQLite page copies and immutable history
prefixes. Manual backup and restore remain exclusive. Credentials, TLS material
and service configuration are excluded.
"""
import hashlib
import json
import os
import re
import secrets
import shutil
import sqlite3
import tempfile
from contextlib import closing
from pathlib import Path

FORMAT = "ait-pulse-complete-backup"
VERSION = 2
ID = re.compile(r"^[0-9a-f]{32}\.sqlite$")
BUCKETS = ("sessions", "imported")
JOURNAL = ".pulse-restore.json"
MAX_FILE = 32 * 1024 * 1024
MAX_TOTAL = 4 * 1024 * 1024 * 1024


def _hash(raw):
    return hashlib.sha256(raw).hexdigest()


def _sync_file(path, raw):
    with Path(path).open("xb") as out:
        out.write(raw)
        out.flush()
        os.fsync(out.fileno())


def _safe_file(path):
    path = Path(path)
    if path.is_symlink() or not path.is_file():
        raise ValueError("归档路径包含非普通文件")
    if path.stat().st_size > MAX_FILE:
        raise ValueError("单场归档超过 32 MiB")
    return path


def _check_sqlite(path):
    path = _safe_file(path)
    with path.open("rb") as stream:
        signature = stream.read(16)
    if signature != b"SQLite format 3\x00":
        raise ValueError("归档不是 SQLite")
    with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)) as db:
        db.execute("PRAGMA query_only=ON")
        db.execute("PRAGMA trusted_schema=OFF")
        if db.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
            raise ValueError("归档完整性校验失败")
        if db.execute("PRAGMA user_version").fetchone()[0] not in (1, 2):
            raise ValueError("不支持的场次版本")
    return path


def _sqlite_bytes(path, scratch):
    _check_sqlite(path)
    # A running session may have a WAL. SQLite backup includes committed pages.
    snapshot = scratch / (secrets.token_hex(12) + ".sqlite")
    with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)) as source:
        with closing(sqlite3.connect(snapshot)) as target:
            source.backup(target)
    _check_sqlite(snapshot)
    raw = snapshot.read_bytes()
    snapshot.unlink()
    return raw


def _catalog_live(db, verify):
    row = db.execute("SELECT payload FROM versions ORDER BY rev DESC LIMIT 1").fetchone()
    if not row:
        raise ValueError("测试目录缺少当前场次")
    live = json.loads(row[0])
    verify(live["plan"])
    return live


def _bundle_tables(db):
    db.execute("DROP TABLE IF EXISTS pulse_backup_files")
    db.execute("DROP TABLE IF EXISTS pulse_backup_meta")
    db.execute("DROP TABLE IF EXISTS pulse_restore_marker")
    db.execute("CREATE TABLE pulse_backup_meta(key TEXT PRIMARY KEY, value TEXT NOT NULL)")
    db.execute("CREATE TABLE pulse_backup_files(bucket TEXT NOT NULL, name TEXT NOT NULL, sha256 TEXT NOT NULL, data BLOB NOT NULL, PRIMARY KEY(bucket,name))")


def _recording_bytes(path, scratch, live):
    """Copy the append-only prefix visible at the catalogue cut.

    Never keep a cursor on the live run across validation, compression or
    writes to the destination. Each query is a short, regular SQLite read.
    """
    import session_store
    if path.is_symlink() or not path.is_file():
        raise ValueError("当前场次文件不存在")
    snapshot = scratch / ("run-" + secrets.token_hex(12) + ".sqlite")
    with session_store.reader(path, immutable=False) as (source, sid):
        if sid != live["sid"]:
            raise ValueError("当前场次与目录标识不符")
        with closing(sqlite3.connect(snapshot)) as out, out:
            session_store.schema(out, "", sid)
            idx = 0
            while True:
                # A missing frame cannot be treated as the end of the run.
                row = source.execute("SELECT * FROM frames WHERE idx>=? ORDER BY idx LIMIT 1", (idx,)).fetchone()
                if row is None or row[1] > live["rev"]:
                    break
                if row[0] != idx or idx >= 100000:
                    raise ValueError("场次记录不连续")
                out.execute("INSERT INTO frames VALUES(?,?,?,?,?,?,?)", row)
                if idx % 64 == 0 and out.execute("PRAGMA page_count").fetchone()[0] * out.execute("PRAGMA page_size").fetchone()[0] > MAX_FILE:
                    raise ValueError("单场归档超过 32 MiB")
                idx += 1
    _check_sqlite(snapshot)
    end = session_store.read_session(snapshot, verify_all=True)["snapshot"]
    # Display-only prefs/screen changes and restore can advance the catalogue
    # revision without recording a new task frame.
    if end["rev"] > live["rev"] or any(end.get(k) != live.get(k)
            for k in session_store.FIELDS if k not in ("rev", "updated")):
        raise ValueError("备份目录与场次末帧不一致")
    raw = snapshot.read_bytes()
    snapshot.unlink()
    return raw


def _inventory(root, online):
    result = []
    for bucket in BUCKETS:
        folder = root / bucket
        if folder.is_symlink() or (folder.exists() and not folder.is_dir()):
            raise ValueError("场次目录无效")
        for path in sorted(folder.iterdir()) if folder.exists() else ():
            name = path.name
            if name.endswith(("-wal", "-shm")):
                continue
            if online and name.endswith("-journal") and ID.fullmatch(name[:-8]):
                # SQLite reads the committed database, never the rollback file.
                continue
            if not ID.fullmatch(name):
                raise ValueError("场次目录存在意外文件")
            result.append((bucket, path))
    return result


def _cut(db, out, root, marker):
    if marker is None:
        db.backup(out)
        return _inventory(root, False), None
    # Detect membership changes without holding the user write gate during
    # file enumeration or page copying. A regular task edit appends a frame
    # and does not invalidate the captured prefix.
    import time
    deadline = time.monotonic() + 120
    def progress(status, remaining, total):
        if status != sqlite3.SQLITE_DONE and time.monotonic() > deadline:
            raise TimeoutError("在线快照超时，已保留上次备份")
    for attempt in range(4):
        before = marker()
        db.backup(out, pages=32, progress=progress, sleep=0.02)
        live = _catalog_live(out, lambda _: None)
        try:
            files = _inventory(root, True)
        except (ValueError, OSError):
            if before != marker():
                continue
            raise
        if before != marker():
            continue
        if live["sid"] != before[0]:
            raise ValueError("现场标识不一致")
        active = live.get("lifecycle", {}).get("phase", "idle") != "idle"
        if active and ("sessions", root / "sessions" / (live["sid"] + ".sqlite")) not in files:
            raise ValueError("当前场次文件缺失")
        return files, live if active else None
    raise RuntimeError("场次目录持续变更，请稍后重新备份")


def create_backup(db, data_root, dest, *, marker=None):
    """Write a complete, verified SQLite backup at a previously unused path."""
    root, dest = Path(data_root), Path(dest)
    if dest.exists() or dest.is_symlink():
        raise FileExistsError(dest)
    if not dest.parent.is_dir():
        raise ValueError("备份目录不存在")
    if marker is None:
        _catalog_live(db, lambda _: None)
    pending = root / JOURNAL
    if pending.exists():
        raise RuntimeError("存在未完成的恢复，请先重启服务")
    tmp = dest.parent / ("." + secrets.token_hex(16) + ".part")
    count = 0
    try:
        with closing(sqlite3.connect(tmp)) as out:
            files, live = _cut(db, out, root, marker)
            _bundle_tables(out)
            with tempfile.TemporaryDirectory(prefix="pulse-backup-", dir=dest.parent) as scratch:
                for bucket, path in files:
                    if live and bucket == "sessions" and path.stem == live["sid"]:
                        raw = _recording_bytes(path, Path(scratch), live)
                    else:
                        raw = _sqlite_bytes(path, Path(scratch))
                    count += len(raw)
                    if count > MAX_TOTAL:
                        raise ValueError("备份总容量超限")
                    out.execute("INSERT INTO pulse_backup_files VALUES(?,?,?,?)", (bucket, path.name, _hash(raw), raw))
            out.executemany("INSERT INTO pulse_backup_meta VALUES(?,?)",
                            (("format", FORMAT), ("version", str(VERSION)), ("file_count", str(out.execute("SELECT count(*) FROM pulse_backup_files").fetchone()[0]))))
            if out.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                raise ValueError("完整备份校验失败")
            out.commit()
        # Reopen so all bundle reads go through the same preflight as restore.
        inspect_backup(tmp, lambda _: None, check_bytes=True)
        if dest.exists():
            raise FileExistsError(dest)
        os.replace(tmp, dest)
        return dest.name
    finally:
        tmp.unlink(missing_ok=True)


def inspect_backup(src, verify, *, check_bytes=False):
    """Check the catalogue and every embedded archive before changing live data."""
    src = Path(src)
    if src.is_symlink() or not src.is_file():
        raise ValueError("备份文件无效")
    with closing(sqlite3.connect(src.resolve().as_uri() + "?mode=ro", uri=True)) as db:
        db.execute("PRAGMA query_only=ON")
        db.execute("PRAGMA trusted_schema=OFF")
        if db.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
            raise ValueError("备份完整性校验失败")
        try:
            meta = dict(db.execute("SELECT key,value FROM pulse_backup_meta"))
            if meta != {"format": FORMAT, "version": str(VERSION), "file_count": meta.get("file_count")}:
                raise ValueError("备份格式不受支持")
            count = int(meta["file_count"])
            if not 0 <= count <= 100000:
                raise ValueError("备份记录数量无效")
            live = _catalog_live(db, verify)
            rows = db.execute("SELECT bucket,name,sha256,length(data) FROM pulse_backup_files").fetchall()
            if len(rows) != count:
                raise ValueError("备份缺少独立场次")
            seen = set()
            for bucket, name, digest, size in rows:
                if bucket not in BUCKETS or not ID.fullmatch(name) or (bucket, name) in seen:
                    raise ValueError("备份含无效路径")
                if type(size) is not int or not 0 < size <= MAX_FILE or not re.fullmatch("[0-9a-f]{64}", digest):
                    raise ValueError("备份含无效档案")
                seen.add((bucket, name))
            if sum(row[3] for row in rows) > MAX_TOTAL:
                raise ValueError("备份总容量超限")
            if check_bytes:
                for bucket, name, digest, size in rows:
                    data = db.execute("SELECT data FROM pulse_backup_files WHERE bucket=? AND name=?", (bucket, name)).fetchone()[0]
                    if not isinstance(data, bytes) or len(data) != size or _hash(data) != digest:
                        raise ValueError("备份档案校验失败")
            return live, rows
        except (sqlite3.DatabaseError, KeyError, TypeError, json.JSONDecodeError) as error:
            raise ValueError("备份格式不受支持") from error


def _write_journal(root, record):
    target = root / JOURNAL
    candidate = root / (JOURNAL + ".new")
    with candidate.open("x", encoding="utf8") as out:
        json.dump(record, out, separators=(",", ":"))
        out.flush()
        os.fsync(out.fileno())
    os.replace(candidate, target)


def _marker(root, ident):
    catalog = root / "catalog.sqlite"
    if not catalog.is_file():
        return False
    try:
        with closing(sqlite3.connect(catalog.resolve().as_uri() + "?mode=ro", uri=True)) as db:
            db.execute("PRAGMA query_only=ON")
            row = db.execute("SELECT id FROM pulse_restore_marker").fetchone()
            return bool(row and row[0] == ident)
    except sqlite3.DatabaseError:
        return False


def recover_pending(data_root):
    """Finish or roll back an interrupted restore before opening catalog.sqlite."""
    root = Path(data_root)
    journal = root / JOURNAL
    if not journal.exists():
        (root / (JOURNAL + ".new")).unlink(missing_ok=True)
        for stage in root.glob(".pulse-restore-*"):
            if re.fullmatch(r"\.pulse-restore-[0-9a-f]{32}", stage.name) and stage.is_dir() and not stage.is_symlink():
                shutil.rmtree(stage)
        return False
    record = json.loads(journal.read_text("utf8"))
    ident = record.get("id")
    if not isinstance(ident, str) or not re.fullmatch("[0-9a-f]{32}", ident):
        raise RuntimeError("恢复记录损坏，请停止服务并人工检查")
    stage = root / (".pulse-restore-" + ident)
    if not stage.is_dir() or stage.is_symlink():
        raise RuntimeError("恢复暂存目录缺失，请停止服务并人工检查")
    committed = _marker(root, ident)
    for bucket in BUCKETS:
        active = root / bucket
        old = stage / (bucket + "-old")
        new = stage / (bucket + "-new")
        had = record.get("had", {}).get(bucket)
        if type(had) is not bool:
            raise RuntimeError("恢复记录损坏，请停止服务并人工检查")
        if active.is_symlink() or old.is_symlink() or new.is_symlink():
            raise RuntimeError("恢复目录异常，请停止服务并人工检查")
        if committed:
            if not active.exists():
                if not new.is_dir():
                    raise RuntimeError("已恢复数据库缺少场次目录，请停止服务并人工检查")
                os.replace(new, active)
        else:
            if had and old.is_dir():
                if active.exists():
                    shutil.rmtree(active)
                os.replace(old, active)
            elif not had:
                if active.exists():
                    shutil.rmtree(active)
            elif not active.exists():
                # A crash before moving this bucket left it in its old location.
                raise RuntimeError("恢复目录缺失，请停止服务并人工检查")
        if not active.exists() and not committed:
            active.mkdir()
    # Remove the marker first. If cleanup stops here, directories already
    # match the selected catalogue and the next startup repeats cleanup.
    shutil.rmtree(stage)
    journal.unlink()
    (root / (JOURNAL + ".new")).unlink(missing_ok=True)
    return committed


def restore_backup(db, data_root, src, verify):
    """Install verified session directories, then atomically replace catalogue."""
    root, src = Path(data_root), Path(src)
    if (root / JOURNAL).exists():
        raise RuntimeError("存在未完成的恢复，请先重启服务")
    live, rows = inspect_backup(src, verify)
    ident = secrets.token_hex(16)
    stage = root / (".pulse-restore-" + ident)
    if stage.exists():
        raise RuntimeError("恢复暂存目录冲突")
    stage.mkdir()
    had = {}
    try:
        for bucket in BUCKETS:
            original = root / bucket
            if original.is_symlink() or (original.exists() and not original.is_dir()):
                raise ValueError("场次目录无效")
            had[bucket] = original.is_dir()
            (stage / (bucket + "-new")).mkdir()
        with closing(sqlite3.connect(src.resolve().as_uri() + "?mode=ro", uri=True)) as source:
            for bucket, name, digest, _ in rows:
                raw = source.execute("SELECT data FROM pulse_backup_files WHERE bucket=? AND name=?", (bucket, name)).fetchone()[0]
                if _hash(raw) != digest:
                    raise ValueError("备份档案校验失败")
                path = stage / (bucket + "-new") / name
                _sync_file(path, raw)
                _check_sqlite(path)
            prepared = stage / "catalog-new.sqlite"
            with closing(sqlite3.connect(prepared)) as copy:
                source.backup(copy)
                copy.execute("CREATE TABLE pulse_restore_marker(id TEXT NOT NULL)")
                copy.execute("INSERT INTO pulse_restore_marker VALUES(?)", (ident,))
                if copy.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                    raise ValueError("恢复目录校验失败")
                copy.commit()
            with closing(sqlite3.connect(prepared.resolve().as_uri() + "?mode=ro", uri=True)) as copy:
                _catalog_live(copy, verify)
        record = {"id": ident, "had": had}
        _write_journal(root, record)
        for bucket in BUCKETS:
            active = root / bucket
            if active.exists():
                os.replace(active, stage / (bucket + "-old"))
            os.replace(stage / (bucket + "-new"), active)
        with closing(sqlite3.connect(prepared.resolve().as_uri() + "?mode=ro", uri=True)) as source:
            source.backup(db)
        if not _marker(root, ident):
            raise RuntimeError("测试目录恢复未提交")
        recover_pending(root)
        return live
    except Exception:
        if (root / JOURNAL).exists():
            recover_pending(root)
        elif stage.exists():
            shutil.rmtree(stage)
        raise
