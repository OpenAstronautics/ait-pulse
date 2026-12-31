"""Synthetic TLS writes during a delayed online backup. Pass the application path and optional --baseline for 0.7.1."""
import http.client
import json
from pathlib import Path
import runpy
import sys
import tempfile
import threading
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

APP = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / 'app'
sys.path.insert(0, str(APP))
import center
from bridge import Bridge
from http.server import ThreadingHTTPServer
from plans import unique

def run_server(folder, center_mode, test):
    args = ['server.py', '--port', '0', '--data', str(folder), '--no-open', '--demo']
    if center_mode:
        args.append('--center')
    real = ThreadingHTTPServer.serve_forever
    done = []
    def serve(httpd):
        thread = threading.Thread(target=real, args=(httpd, 0.05), daemon=True)
        thread.start()
        try:
            test(httpd, httpd.RequestHandlerClass.route.__globals__)
            done.append(True)
        finally:
            httpd.shutdown()
            thread.join(10)
            assert not thread.is_alive()
            ns=httpd.RequestHandlerClass.route.__globals__
            ns['hub'].accounts.close()
            ns['db'].close()
    with patch.object(sys, 'argv', args), patch.object(ThreadingHTTPServer, 'serve_forever', serve):
        resources = runpy.run_path(str(APP / 'server.py'), run_name='__main__')
    assert done

import time
import sqlite3
from contextlib import closing
import session_store,session_backup

baseline = '--baseline' in sys.argv
multiple = '--operators' in sys.argv
def operators(hub, lead, viewer, change):
    # Exercise genuine, independently authenticated operators while the copy
    # stays blocked after the catalog cut. No production profiles are used.
    root=base/'second'
    root.mkdir()
    other=Bridge(root,'control')
    invite=hub.manage(dict(op='issue',person='Second',role='operator'))['code']
    other.connect(dict(op='pair',code=invite,host='127.0.0.1',port=hub.port,
                       terminal='Second QA',pin=hub.pin,remember=False))
    second=other.call('/api/state')
    active=lead.call('/api/state')
    assert active['rev']==second['rev']
    entered=threading.Event()
    release=threading.Event()
    copy_file=session_backup._recording_bytes
    def pause(*args):
        entered.set()
        assert release.wait(timeout=25)
        return copy_file(*args)
    def parallel(a,b):
        barrier=threading.Barrier(2)
        def post(client,cmd):
            barrier.wait(timeout=5)
            code,raw,*_=client.request('POST','/api/change',json.dumps(cmd).encode())
            return code,json.loads(raw)
        futures=[pool.submit(post,client,cmd) for client,cmd in (a,b)]
        return [f.result(timeout=8) for f in futures]
    with patch.object(session_backup,'_recording_bytes',pause),ThreadPoolExecutor(4) as pool:
        job=pool.submit(hub.backup,'auto')
        try:
            assert entered.wait(10)
            # Both writers must change the task. A no-op leaves its row version unchanged.
            target=active['plan']['tasks'][0]
            statuses=[k for k in (1,3,4) if k!=target['status']][:2]
            edits=[change(active,op='status',id=target['id'],status=k) for k in statuses]
            answers=parallel((lead,edits[0]),(other,edits[1]))
            assert sorted(code for code,body in answers)==[200,409],[(code,body.get('rev')) for code,body in answers]
            chosen=edits[next(i for i,x in enumerate(answers) if x[0]==200)]
            now=lead.call('/api/state')
            assert now['rev']==active['rev']+1 and now['plan']['tasks'][0]['status']==chosen['status']
            create=change(now,op='create',name='Synthetic simultaneous retry',short='Replay',team='QA',note='',start=700,minutes=10)
            retry=parallel((lead,create),(lead,create))
            assert all(code==200 and body['rev']==now['rev']+1 for code,body in retry)
            current=lead.call('/api/state')
            assert current['rev']==now['rev']+1 and sum(x['name']==create['name'] for x in current['plan']['tasks'])==1
            task_ids=[x['id'] for x in current['plan']['tasks'][2:4]]
            split=parallel((lead,change(current,op='status',id=task_ids[0],status=3)),
                           (other,change(current,op='status',id=task_ids[1],status=3)))
            assert [x[0] for x in split]==[200,200]
            after=viewer.call('/api/state')
            assert after['rev']==current['rev']+2
            assert all(x['status']==3 for x in after['plan']['tasks'] if x['id'] in task_ids)
            assert not job.done()
        finally:
            release.set()
        path=hub.dest/job.result(timeout=20)
        original,rows=session_backup.inspect_backup(path,hub.plans.verify,check_bytes=True)
        assert original['rev']==active['rev'] and len(rows)==1
    print('MULTI',json.dumps(dict(sameTask=sorted(x[0] for x in answers),sameIdRevDelta=1,
         independentRevDelta=2,initial=active['rev'],final=after['rev'],backup=original['rev'])))
    print('PASS concurrent operator conflict, exact retry and disjoint edits during backup')

def exercise(httpd, ns):
    hub = ns['hub']
    def pair(role, kind):
        terminal=base/kind
        terminal.mkdir()
        client=Bridge(terminal,kind)
        single=hub.manage(dict(op='issue',person='Synthetic',role=role))['code']
        client.connect(dict(op='pair',code=single,host='127.0.0.1',port=hub.port,
                            terminal='QA '+kind,pin=hub.pin,remember=True))
        return client

    lead=pair('lead','control')
    viewer=pair('viewer','standalone')
    def read():return viewer.call('/api/state')
    def change(s,**extra):
        return dict(run=s['run'],kind=s['kind'],sid=s['sid'],rev=s['rev'],request=unique(),**extra)
    def apply(d):return lead.call('/api/change',d)
    s=read()
    if multiple:
        return operators(hub,lead,viewer,change)
    first=apply(change(s,op='status',id=s['plan']['tasks'][0]['id'],status=3))
    rev=first['rev']
    name='Synthetic overlap'
    edit=change(first,op='create',name=name,short='Test',team='QA',note='',start=600,minutes=30)
    entered=threading.Event()
    hook='_sqlite_bytes' if baseline else '_recording_bytes'
    raw=getattr(session_backup,hook)

    def slow(*args,**kw):
        entered.set()
        time.sleep(10.5)
        return raw(*args,**kw)

    def backup():
        if baseline:
            with hub.mutations:return hub.backup('auto')
        return hub.backup('auto')
    def ms(t):return round((time.monotonic()-t)*1000)
    with patch.object(session_backup,hook,slow),ThreadPoolExecutor(2) as pool:
        pending=pool.submit(backup)
        assert entered.wait(20),'did not reach live recording'
        t=time.monotonic()
        timeout=False
        try:apply(edit)
        except TimeoutError:timeout=True
        write=ms(t)
        r=time.monotonic()
        current=read()
        elapsed=ms(r)
        assert not pending.done()
        if baseline:
            assert timeout and current['rev']==rev
        else:
            assert not timeout and current['rev']==rev+1 and write<5000 and elapsed<5000
            assert apply(edit)['rev']==rev+1
            # Different content with a reused ID must not silently succeed.
            assert lead.request('POST','/api/change',json.dumps(dict(edit,name='Changed')).encode())[0]==409
            for k in range(4):
                current=apply(change(current,op='status',id=current['plan']['tasks'][1]['id'],status=3 if k%2==0 else 4))
                assert read()['rev']==rev+2+k
            assert not pending.done(), 'series of writes did not overlap backup'
        file=hub.dest/pending.result(timeout=30)
    deadline=time.monotonic()+8
    while read()['rev']==rev and time.monotonic()<deadline:time.sleep(.05)
    after=read()
    assert after['rev']==rev+(1 if baseline else 5),after['rev']
    duplicate=apply(edit)
    assert duplicate['rev']==after['rev']
    assert sum(x['name']==name for x in duplicate['plan']['tasks'])==1
    assert hub.db.execute('select count(*) from requests where k=?',(edit['request'],)).fetchone()[0]==1
    stored,rows=session_backup.inspect_backup(file,hub.plans.verify)
    assert stored['rev']==rev and len(rows)==1 and not any(x['name']==name for x in stored['plan']['tasks'])
    dest=base/'recovered'
    dest.mkdir()
    with closing(sqlite3.connect(dest/'catalog.sqlite')) as db:
        replay=session_backup.restore_backup(db,dest,file,hub.plans.verify)
        session_store.Recorder(db).hydrate(replay)
        assert replay['rev']==rev
        assert db.execute('select count(*) from requests where k=?',(edit['request'],)).fetchone()[0]==0
        stored=session_store.read_session(dest/'sessions'/(first['sid']+'.sqlite'),verify_all=True)
        assert stored['snapshot']['rev']==rev and stored['snapshot']['plan']==replay['plan']
    actual=session_store.read_session(directory/'sessions'/(first['sid']+'.sqlite'),verify_all=True)
    assert actual['snapshot']['rev']==after['rev'] and actual['snapshot']['plan']==hub.plans.live['plan']
    print('OVERLAP',json.dumps(dict(timeout=timeout,writeMs=write,readMs=elapsed,restoredRev=rev,
        liveRev=after['rev'],liveFrames=len(actual['frames']),requestsForCreate=1,taskCopies=1)))
    print('PASS pinned TLS, concurrent read and write, same ID, restore and frame verification')

with tempfile.TemporaryDirectory(prefix='pulse-write-072-') as tmp:
    base=Path(tmp)
    directory=base/'server'
    directory.mkdir()
    center.atom(directory/'service.json',dict(bind='127.0.0.1',port=0,interval=60,retention=4))
    with patch.object(center,'STARTUP_BACKUP_GRACE',300):
        run_server(directory,True,exercise)
