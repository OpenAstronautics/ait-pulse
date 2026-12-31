"""One SQLite recording per run. The catalog and recording commit together."""
import contextlib
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import time
import zlib

ID = re.compile('[0-9a-f]{32}')
TERMINAL = ('ended','aborted')
LIMIT = 8 * 1024 * 1024
SCHEMA = (
    'CREATE TABLE {p}manifest(key TEXT PRIMARY KEY,value TEXT NOT NULL)',
    'CREATE TABLE {p}frames(idx INTEGER PRIMARY KEY,rev INTEGER NOT NULL,at TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,payload BLOB NOT NULL,digest TEXT NOT NULL)',
)
FIELDS = ('sid','kind','updated','rev','plan','removed','clocks','lifecycle')


def now():
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z')


def encode(obj):
    return json.dumps(obj, ensure_ascii=False, sort_keys=True,allow_nan=False,separators=(',',':')).encode()


def digest(prev,idx,rev,at,actor,action,body):
    return hashlib.sha256(encode([prev,idx,rev,at,actor,action])+body).hexdigest()


def schema(db,p,sid):
    if not ID.fullmatch(sid):
        raise ValueError('Invalid session ID')
    db.execute('PRAGMA '+p+'user_version=2')
    for stmt in SCHEMA:
        db.execute(stmt.format(p=p))
    db.executemany('INSERT INTO '+p+'manifest VALUES(?,?)',[('format','ait-pulse-run'),('sid',sid)])


def append(db,p,s,actor,action,at):
    body=encode({k:s[k] for k in FIELDS if k in s})
    if len(body)>LIMIT:
        raise ValueError('Oversized session revision')
    last=db.execute('SELECT idx,rev,digest FROM '+p+'frames ORDER BY idx DESC LIMIT 1').fetchone()
    idx,prev=(last[0]+1,last[2]) if last else (0,'')
    if last and last[1]>=s['rev']:
        raise ValueError('Stale session revision')
    tag=digest(prev,idx,s['rev'],at,actor,action,body)
    db.execute('INSERT INTO '+p+'frames VALUES(?,?,?,?,?,?,?)',(idx,s['rev'],at,actor,action,zlib.compress(body,3),tag))


def new_file(path,snapshot,actor='QA',action='start'):
    dest=Path(path)
    with dest.open('xb'):
        pass
    try:
        with contextlib.closing(sqlite3.connect(dest)) as db, db:
            schema(db,'',snapshot['sid'])
            append(db,'',snapshot,actor,action,now())
    except BaseException:
        dest.unlink(missing_ok=True)
        raise


def unpack(row,sid,prev):
    idx,rev,at,actor,action,packed,tag=row
    if not isinstance(packed,bytes) or len(packed)>LIMIT+4096:
        raise ValueError('Invalid frame')
    decoder=zlib.decompressobj()
    body=decoder.decompress(packed,LIMIT+1)
    if len(body)>LIMIT or not decoder.eof or decoder.unused_data or tag!=digest(prev,idx,rev,at,actor,action,body):
        raise ValueError('Damaged frame')
    obj=json.loads(body)
    if (not isinstance(obj,dict) or set(obj)-set(FIELDS) or obj['sid']!=sid or obj['rev']!=rev
        or obj['kind']!='live' or not isinstance(obj['plan'],dict) or not isinstance(obj.get('clocks',{}),dict)
        or not isinstance(obj.get('removed',[]),list) or obj['lifecycle']['phase'] not in ('running','paused','ended','aborted')):
        raise ValueError('Invalid session snapshot')
    return obj

@contextlib.contextmanager
def reader(path, *, immutable=True):
    src=Path(path)
    if src.is_symlink() or not src.is_file():
        raise ValueError('Missing session file')
    try:
        with contextlib.closing(sqlite3.connect(src.resolve().as_uri()+'?mode=ro'+('&immutable=1' if immutable else ''),uri=True)) as db:
            db.execute('PRAGMA trusted_schema=OFF')
            db.execute('PRAGMA query_only=ON')
            db.setlimit(sqlite3.SQLITE_LIMIT_LENGTH,LIMIT+16384)
            db.setlimit(sqlite3.SQLITE_LIMIT_COLUMN,24)
            deadline=time.monotonic()+15
            db.set_progress_handler(lambda:int(time.monotonic()>deadline),10000)
            tables=db.execute("SELECT name,sql FROM sqlite_master WHERE type!='index' ORDER BY name LIMIT 3").fetchall()
            if db.execute('PRAGMA user_version').fetchone()[0]!=2 or tables!=[('frames',SCHEMA[1].format(p='')),('manifest',SCHEMA[0].format(p=''))]:
                raise ValueError('Unsupported session format')
            meta=dict(db.execute('SELECT key,value FROM manifest LIMIT 4'))
            if set(meta)!={'sid','format'} or meta['format']!='ait-pulse-run' or not ID.fullmatch(meta['sid']):
                raise ValueError('Invalid session manifest')
            yield db,meta['sid']
    except (KeyError,TypeError,sqlite3.Error,zlib.error,UnicodeError,RecursionError,OverflowError) as exc:
        raise ValueError('Unreadable session database') from exc


def metadata(db):
    rows=db.execute('SELECT idx,rev,at,actor,action,digest FROM frames ORDER BY idx LIMIT 100001').fetchall()
    if not rows or len(rows)>100000:
        raise ValueError('Invalid session history length')
    frames=[]
    for n,(idx,rev,at,actor,action,tag) in enumerate(rows):
        if idx!=n or type(rev)!=int or rev<0 or (n and rows[n-1][1]>=rev) or not all(isinstance(s,str) and len(s)<=2048 for s in (at,actor,action,tag)):
            raise ValueError('Invalid session history')
        frames.append(dict(index=n,rev=rev,at=at,actor=actor,action=action))
    return rows,frames


def read_session(path,index=None,*,verify_all=False):
    with reader(path) as (db,sid):
        rows,frames=metadata(db)
        if index is None:
            index=len(rows)-1
        if type(index)!=int or not 0<=index<len(rows):
            raise ValueError('Invalid frame index')
        for i in (range(len(rows)) if verify_all else (index,)):
            row=db.execute('SELECT * FROM frames WHERE idx=?',(i,)).fetchone()
            obj=unpack(row,sid,rows[i-1][-1] if i else '')
            if i==index:
                snapshot=obj
        return dict(snapshot=snapshot,frames=frames,identity=rows[-1][-1],sid=sid)


def copy_session(source,dest,verify):
    """Rebuild untrusted recordings instead of attaching them to a writable connection."""
    dest=Path(dest)
    with dest.open('xb'):
        pass
    try:
        with reader(source) as (db,sid), contextlib.closing(sqlite3.connect(dest)) as out, out:
            if db.execute('PRAGMA integrity_check(1)').fetchone()!=('ok',):
                raise ValueError('Damaged session')
            schema(out,'',sid)
            rows,_=metadata(db)
            total=0
            for idx,row in enumerate(db.execute('SELECT * FROM frames ORDER BY idx')):
                obj=unpack(row,sid,rows[idx-1][-1] if idx else '')
                total+=len(encode(obj))
                if total>512*1024*1024:
                    raise ValueError('Expanded recording too large')
                verify(obj['plan'])
                if len(obj.get('removed',[]))>500 or any(not isinstance(x,dict) or not isinstance(x.get('task'),dict) for x in obj.get('removed',[])):
                    raise ValueError('Invalid removed task')
                out.execute('INSERT INTO frames VALUES(?,?,?,?,?,?,?)',row)
    except BaseException:
        dest.unlink(missing_ok=True)
        raise

def database(folder,verify):
    """A legacy workspace is copied from a read-only connection, never repurposed."""
    from session_backup import recover_pending
    folder=Path(folder)
    folder.mkdir(parents=True,exist_ok=True)
    recover_pending(folder)
    target,old=folder/'catalog.sqlite',folder/'pulse.sqlite'
    if not target.exists() and old.exists():
        temp=folder/'catalog.migration.part'
        if temp.is_symlink() or old.is_symlink():
            raise ValueError('Unsafe database path')
        temp.unlink(missing_ok=True)
        with contextlib.closing(sqlite3.connect(old.resolve().as_uri()+'?mode=ro',uri=True)) as src, contextlib.closing(sqlite3.connect(temp)) as dst:
            src.backup(dst)
            if dst.execute('PRAGMA integrity_check(1)').fetchone()!=('ok',):
                raise ValueError('Legacy database failed verification')
            for name in ('versions','shelf','archives'):
                for (raw,) in dst.execute('SELECT payload FROM '+name):
                    verify(json.loads(raw)['plan'])
            dst.execute('PRAGMA journal_mode=DELETE')
        os.replace(temp,target)
    db=sqlite3.connect(target,check_same_thread=False)
    db.execute('PRAGMA journal_mode=DELETE')
    db.execute('PRAGMA synchronous=FULL')
    return db


class Recorder:
    """Retain the catalog projection for older clients and the full recording per SID."""
    def __init__(self,db):
        self.db=db
        filename=db.execute('PRAGMA database_list').fetchone()[2]
        self.folder=Path(filename).parent/'sessions' if filename else None
        if self.folder:
            self.folder.mkdir(exist_ok=True)
            if self.folder.is_symlink():
                raise ValueError('Unsafe session folder')
        self.attached=False

    def hydrate(self,s):
        if not ID.fullmatch(s['sid']):
            raise ValueError('Invalid session identifier')
        path=self.folder/(s['sid']+'.sqlite') if self.folder else None
        # Preserve an old live plan as a checkpoint, without fabricating a start time.
        if 'lifecycle' not in s:
            nonempty=bool(s['plan']['tasks'] or s.get('removed'))
            s['lifecycle']=dict(phase='running' if nonempty else 'idle',startedAt=None,endedAt=None,reason='',legacy=nonempty)
            if nonempty and path and not path.exists():
                temp=path.with_suffix('.migration')
                temp.unlink(missing_ok=True)
                new_file(temp,s,'System','Legacy checkpoint')
                os.replace(temp,path)
            with self.db:
                self.db.execute('UPDATE versions SET payload=? WHERE rev=?',(encode(s).decode(),s['rev']))
        if path and s['lifecycle']['phase']!='idle':
            # Opening normally first lets SQLite recover a hot rollback journal.
            if not path.is_file() or path.is_symlink():
                raise ValueError('Missing session file. Restore a complete backup.')
            with contextlib.closing(sqlite3.connect(path)) as db:
                db.execute('SELECT 1 FROM sqlite_master LIMIT 1').fetchone()
            stored=read_session(path)['snapshot']
            if stored['sid']!=s['sid'] or stored['rev']>s['rev'] or stored['plan']!=s['plan'] or stored['lifecycle']!=s['lifecycle']:
                raise ValueError('Session and catalog disagree. Restore a complete backup.')
            s.update({k:v for k,v in stored.items() if k not in ('rev','updated')})

    @contextlib.contextmanager
    def transaction(self):
        self.created=None
        committed=False
        try:
            with self.db:
                yield
            committed=True
        finally:
            if self.attached:
                self.db.execute('DETACH DATABASE recording')
                self.attached=False
            if not committed and self.created is not None:
                # ATTACH can leave an empty file even though both transactions rolled back.
                file=self.created
                if file.is_file() and not file.is_symlink() and file.stat().st_size==0:
                    file.unlink()

    def record(self,s,actor,action,*,first=False):
        if not self.folder or s.get('lifecycle',{}).get('phase','idle')=='idle':
            return
        sid=s['sid']
        if not ID.fullmatch(sid):
            raise ValueError('Invalid session id')
        file=self.folder/(sid+'.sqlite')
        if file.is_symlink() or (not first and not file.is_file()):
            raise ValueError('Missing or invalid session file')
        if first and not file.exists():
            self.created=file
        self.db.execute('ATTACH DATABASE ? AS recording',(str(file),))
        self.attached=True
        if first:
            if self.db.execute('SELECT count(*) FROM recording.sqlite_master').fetchone()[0]:
                raise ValueError('Session id already exists')
            schema(self.db,'recording.',sid)
        elif self.db.execute("SELECT value FROM recording.manifest WHERE key='sid'").fetchone()!=(sid,):
            raise ValueError('Session identity mismatch')
        append(self.db,'recording.',s,actor,action,now())
