"""Isolated Windows test: remember/pin, disconnect, queue an edit, revoke before commit."""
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
    with patch.object(sys, 'argv', args), patch.object(ThreadingHTTPServer, 'serve_forever', serve):
        resources = runpy.run_path(str(APP / 'server.py'), run_name='__main__')
        if resources['hub'] is not None:
            resources['hub'].accounts.close()
        resources['db'].close()
    assert done

def online(httpd, ns):
    hub = ns['hub']
    assert hub.bind == '127.0.0.1'
    for role, kind in [('lead', 'control'), ('viewer', 'standalone')]:
        terminal = base / kind
        terminal.mkdir()
        client = Bridge(terminal, kind)
        single = hub.manage(dict(op='issue', person='Synthetic', role=role))['code']
        client.connect(dict(op='pair', code=single, host='127.0.0.1', port=hub.port,
                            terminal='QA '+kind, pin=hub.pin, remember=True))
        client = Bridge(terminal, kind)
        assert 'pairedCertificate' not in client.info()
        with patch('ssl.get_server_certificate', side_effect=AssertionError('duplicate cold probe')):
            snap = client.call('/api/state?wait=2')
        assert snap['run'] == ns['run'] and snap['plan']['tasks']
        legacy = Bridge(terminal, kind)
        legacy.current.pop('pairedCertificate')
        assert legacy.call('/api/state?wait=2')['rev'] == snap['rev']
        bad = Bridge(terminal, kind)
        bad.current['pin'] = '0' * 64
        try:
            bad.call('/api/state?wait=2')
        except ValueError as e:
            assert '指纹' in str(e)
        else:
            raise AssertionError('untrusted cached certificate accepted')
        if role == 'lead':
            lead = client
        else:
            viewer = client
    print('PASS both remembered roles avoid cold probe, old connection fallback works, invalid pin rejected')
    initial = lead.call('/api/state')
    target = initial['plan']['tasks'][0]
    payload = dict(op='status', id=target['id'], status=1 if target['status']!=1 else 4,
                   kind=initial['kind'], request=unique(), run=initial['run'],
                   rev=initial['rev'], sid=initial['sid'])
    # Both exports take the mutation lock while reading the current run.
    # Exercise the real router/locking while replacing only the file writer.
    entered = threading.Event()
    real_lock = hub.mutations
    class ObservedGate:
        def __enter__(self):
            entered.set()
            real_lock.acquire()
        def __exit__(self, *_):
            real_lock.release()

    export = dict(op='session-export', id='live')
    with patch.object(hub, 'mutations', ObservedGate()), \
         patch.object(hub.sessions, 'execute', return_value={'ok': True}) as writer, \
         ThreadPoolExecutor(max_workers=1) as pool:
        for invoke in (lambda: hub.manage(export), lambda: lead.call('/api/review', export)):
            writer.reset_mock()
            entered.clear()
            with real_lock:
                result = pool.submit(invoke)
                assert entered.wait(timeout=5) and not result.done() and not writer.called
                assert viewer.call('/api/state?wait=2')['rev'] == initial['rev']
            assert result.result(timeout=6)['ok'] and writer.call_count == 1
    print('PASS admin and review exports wait behind another mutation; reads remain available')
    user = next(x['id'] for x in hub.manage({})['users'] if x['role']=='lead')
    authorized = threading.Event()
    original = hub.identity
    def notice(*args, **kwargs):
        answer = original(*args, **kwargs)
        if answer[0] == user:
            authorized.set()
        return answer
    with patch.object(hub, 'identity', notice), ThreadPoolExecutor(max_workers=1) as pool:
        # Mimic an unrelated exclusive maintenance command. Hold past the
        # admission budget, then prove the old operation never commits.
        with hub.mutations:
            result = pool.submit(lead.request, 'POST', '/api/change', json.dumps(payload).encode())
            assert authorized.wait(6) and not result.done()
            threading.Event().wait(4.2)
        code, raw, *_ = result.result(timeout=5)
        assert code == 409 and "未执行" in json.loads(raw)["error"]
        assert viewer.call('/api/state')['rev'] == initial['rev']
        assert not hub.db.execute("SELECT 1 FROM requests WHERE k=?", (payload["request"],)).fetchone()
        print('PASS expired write never committed and no receipt recorded')
        authorized.clear()
        with hub.mutations:
            result = pool.submit(lead.request, 'POST', '/api/change', json.dumps(payload).encode())
            assert authorized.wait(6), 'expected to see the first permission check'
            assert not result.done()
            hub.revoke(user)
            assert viewer.call('/api/state?wait=2')['rev'] == initial['rev']
        assert result.result(timeout=5)[0] == 403
    assert viewer.call('/api/state')['rev'] == initial['rev']
    print('PASS edit queued behind another mutation re-authorized and rejected after revocation; viewer stayed current')

def offline(httpd,ns):
    svc = http.client.HTTPConnection('127.0.0.1',httpd.server_port,timeout=6)
    try:
        with patch.object(ns['bridge'], 'request', side_effect=TimeoutError('synthetic outage')):
            transport = None
            for _ in range(3):
                svc.request('GET', '/api/state?wait=2')
                answer = svc.getresponse()
                answer.read()
                assert answer.status == 503 and not answer.will_close
                if transport is None:
                    transport = svc.sock
                assert svc.sock is transport and transport is not None
            svc.request('GET','/api/state?wait=2',headers={'Content-Length':'1'})
            error = svc.getresponse()
            error.read()
            assert error.status == 400 and error.will_close
    finally:
        svc.close()
    print('PASS only well-framed transient offline GETs keep the loopback connection')

with tempfile.TemporaryDirectory(prefix='pulse-recovery-integrity-071-') as tmp:
    base = Path(tmp)
    directory = base / 'server'
    directory.mkdir()
    center.atom(directory/'service.json', dict(bind='127.0.0.1',port=0,interval=60,retention=3))
    with patch.object(center,'STARTUP_BACKUP_GRACE',300):
        run_server(directory, True, online)
    run_server(base/'control', False, offline)
