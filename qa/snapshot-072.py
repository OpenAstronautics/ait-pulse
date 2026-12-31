"""Race and failure injection for the incremental 0.7.2 snapshot, synthetic data only."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
import copy
import json
import sqlite3
import sys
import tempfile
import threading
import time
import uuid

sys.path.insert(0, str(Path(sys.argv[1]).resolve() if len(sys.argv)>1 else Path(__file__).resolve().parents[1]/'app'))
import center
import session_backup as backup
import session_store as store


def fail(fn):
    try:
        fn()
    except (ValueError, RuntimeError, OSError):
        return
    raise AssertionError('Operation should have failed')


def test(root, db):
    db.executescript("""
        CREATE TABLE versions(rev INTEGER PRIMARY KEY,payload TEXT);
        CREATE TABLE events(id INTEGER PRIMARY KEY, at TEXT, actor TEXT, rev INT, detail TEXT);
        CREATE TABLE padding(data BLOB);
        INSERT INTO padding VALUES(zeroblob(2097152));
    """)
    initial=dict(sid=uuid.uuid4().hex,kind='live',rev=0,plan=dict(tasks=[]),lifecycle=dict(phase='idle'))
    with db:
        db.execute("INSERT INTO versions VALUES(?,?)",(0,json.dumps(initial)))
    plans=SimpleNamespace(db=db,live=initial,index=lambda: [])
    writer=store.Recorder(db)
    with patch.object(center,'certify',return_value=(None,set(),'0'*64)):
        hub=center.Center(root,plans,threading.Condition(),{})
    hub.cfg['retention']=20
    def edit(first=False,display=False):
        with hub.mutations,hub.lock:
            obj=copy.deepcopy(plans.live)
            if first:
                obj['sid']=uuid.uuid4().hex
                obj['lifecycle']=dict(phase='running')
            obj['rev']+=1
            if display:
                obj['screen']={'page':obj['rev']}
            else:
                obj['plan']={'tasks':[{'name':'Synthetic','ver':obj['rev']}]}
            with writer.transaction():
                db.execute("INSERT INTO versions VALUES(?,?)",(obj['rev'],json.dumps(obj)))
                if not display:
                    writer.record(obj,'QA','heartbeat',first=first)
            plans.live=obj
        return obj

    def checked(name):
        path=hub.dest/name
        live,rows=backup.inspect_backup(path,lambda p:None,check_bytes=True)
        with tempfile.TemporaryDirectory(dir=root) as tmp:
            sandbox=Path(tmp)
            with closing(sqlite3.connect(sandbox/'catalog.sqlite')) as restored:
                state=backup.restore_backup(restored,sandbox,path,lambda p:None)
                store.Recorder(restored).hydrate(state)
                assert state['plan']==live['plan'] and state['sid']==live['sid']
                assert state['rev']==live['rev']==restored.execute('SELECT max(rev) FROM versions').fetchone()[0]
                for bucket,filename,*_ in rows:
                    data=store.read_session(sandbox/bucket/filename,verify_all=True)
                    assert data['snapshot']['rev']<=state['rev']
                    if filename==state['sid']+'.sqlite':
                        assert state['plan']==data['snapshot']['plan']
        return live,rows
    try:
        with ThreadPoolExecutor(2) as pool:
            state,rows=checked(hub.backup('auto'))
            assert state['rev']==0 and rows==[]
            edit(first=True)
            edit()
            edit(display=True)
            cut,rows=checked(hub.backup('auto'))
            assert len(rows)==1 and cut['rev']==3 and cut['plan']['tasks'][0]['ver']==2
            print('PASS idle and display-only revisions restore')
            # Publish another SID between catalog acquisition and inventory.
            inventory=backup._inventory
            started,go=threading.Event(),threading.Event()
            count=[]
            def inventory_pause(*args):
                count.append(1)
                if len(count)==1:
                    started.set()
                    assert go.wait(12)
                return inventory(*args)
            with patch.object(backup,'_inventory',inventory_pause):
                pending=pool.submit(hub.backup,'auto')
                assert started.wait(10)
                b=edit(first=True)
                go.set()
                state,rows=checked(pending.result(timeout=20))
                assert len(count)==2 and state==b and len(rows)==2
            print('PASS inventory recaptured on simultaneous session switch')
            # The frozen set and frame prefix must not change later in the job.
            original=backup._recording_bytes
            started.clear()
            go.clear()
            def paused(*args):
                started.set()
                assert go.wait(12)
                return original(*args)
            with patch.object(backup,'_recording_bytes',paused):
                pending=pool.submit(hub.backup,'auto')
                assert started.wait(10)
                for op in ('restore','session-clear','session-delete'):
                    try:
                        hub.manage(dict(op=op))
                    except RuntimeError as error:
                        assert '正在备份' in str(error)
                    else:
                        raise AssertionError(op)
                edit()
                c=edit(first=True)
                go.set()
                state,rows=checked(pending.result(timeout=20))
                assert state==b and len(rows)==2 and plans.live==c
            print('PASS post-cut writes and switches excluded; destructive commands refused immediately')
            # Check rapid writes during online page copy. No writer holds the backup lock.
            timings=[]
            jobs=[]
            for cycle in range(4):
                pending=pool.submit(hub.backup,'auto')
                for _ in range(10):
                    t=time.perf_counter()
                    edit()
                    timings.append(round(1000*(time.perf_counter()-t)))
                    time.sleep(.006)
                jobs.append(pending.result(timeout=25))
            for job in jobs:
                state,rows=checked(job)
                assert len(rows)==3 and state['rev']<=plans.live['rev']
            assert max(timings)<5000
            print('BURST',json.dumps(dict(writes=len(timings),backups=len(jobs),maxWriteMs=max(timings),rev=plans.live['rev'])))
            # A failed capture or a damaged bundle must never be published or rotated.
            previous=set(hub.dest.glob('auto-*.sqlite'))
            with patch.object(backup,'_recording_bytes',side_effect=OSError('synthetic disk failure')):
                fail(lambda:hub.backup('auto'))
            check=backup.inspect_backup
            def damaged(src,*args,**kw):
                with closing(sqlite3.connect(src)) as dest,dest:
                    dest.execute('UPDATE pulse_backup_files SET data=zeroblob(length(data))')
                return check(src,*args,**kw)
            with patch.object(backup,'inspect_backup',damaged):
                fail(lambda:hub.backup('auto'))
            assert previous==set(hub.dest.glob('auto-*.sqlite'))
            assert not list(hub.dest.glob('*.part'))
            hub.cfg['retention']=2
            newest=hub.backup('auto')
            assert len(list(hub.dest.glob('auto-*.sqlite')))==2
            checked(newest)
            print('PASS I/O failure and corrupt embedded file rejected, prior backup intact, retention checked')
    finally:
        hub.accounts.close()


with tempfile.TemporaryDirectory(prefix='pulse-snapshot-072-') as temporary:
    root=Path(temporary)
    with closing(sqlite3.connect(root/'catalog.sqlite',check_same_thread=False)) as db:
        test(root,db)
