"""Exercise only an ephemeral, synthetic center. No existing installation is used."""
from pathlib import Path
import http.client
import json
import os
import socket
import ssl
import subprocess
import sys
import tempfile
import time
import uuid

app=Path('app').resolve()
sys.path.insert(0,'/pulse' if '--container' in sys.argv else str(app))
from bridge import Bridge
from access import network, name
assert network({})['mode']=='mdns'
for mode in ('host','mdns','dns','router','ip'):
    c=network(dict(mode=mode,domain='pulse.example.org'))
    assert name(c) or mode=='ip'

def check(root,port,container):
    admin=Bridge(root,'manager')
    admin.manager=lambda:json.loads((root/'manager.json').read_text('utf8'))
    def manage(op='summary',**extra):
        return admin.call('/api/admin',dict(op=op,**extra))
    def issue(role):
        return manage('issue',person='Synthetic '+role,role=role)['code']
    origin='https://127.0.0.1:'+str(port)
    ctx=ssl.create_default_context(cafile=str(root/'pulse.pem'))
    def request(path,data=None,status=200,cookie='',role='control',origin=origin):
        conn=http.client.HTTPSConnection('127.0.0.1',port,timeout=15,context=ctx)
        headers={'Cookie':cookie,'X-Pulse-Web':role,'X-Pulse-Protocol':'1.1','X-Pulse-Schema':'1.1','Content-Type':'application/json'}
        if origin:headers['Origin']=origin
        conn.request('POST' if data is not None else 'GET',path,None if data is None else json.dumps(data),headers)
        resp=conn.getresponse()
        body=resp.read()
        conn.close()
        assert resp.status==status,(path,resp.status,status,body[:100])
        if resp.getheader('Set-Cookie'):
            value=resp.getheader('Set-Cookie')
            assert all(s in value for s in ('Secure','HttpOnly','SameSite=Strict','Path=/'))
            return value.split(';')[0]
        return json.loads(body)
    assert manage()['endpoint']['certificateMatch']
    assert not manage()['hall']
    request('/public/state',status=403)
    request('/api/state',status=403)
    existing={t['id'] for t in manage()['users']}
    invitation={'channel':'control','code':issue('lead'),'terminal':'Web QA'}
    request('/api/browser',invitation,403,origin=None)
    lead=request('/api/browser',invitation)
    request('/api/browser',invitation,403)
    viewer=request('/api/browser',dict(channel='board',code=issue('viewer'),terminal='Viewer'))
    assert request('/api/me',cookie=viewer,role='board')['role']=='viewer'
    request('/api/change',{},403,viewer,'board')
    request('/api/admin',dict(op='summary'),403,lead)
    request('/api/change',{},403,lead,origin='https://other.invalid')
    request('/api/change',{},403,lead,'display')
    s=request('/api/state',cookie=lead)
    def change(op,**extra):
        return request('/api/change',dict(op=op,run=s['run'],rev=s['rev'],sid=s['sid'],kind=s['kind'],request=str(uuid.uuid4()),**extra),cookie=lead)
    s=change('demo')
    assert len(s['plan']['tasks'])==16
    s=change('create',name='Synthetic private name',short='Alias 17',note='Synthetic private note',team='Synthetic private team',start=543,minutes=32)
    assert len(s['plan']['tasks'])==17
    assert len(request('/api/state',cookie=viewer,role='board')['plan']['tasks'])==17
    assert not manage('preview',alias=True)['hall']
    manage('hall',enabled=True,alias=False)
    public=request('/public/state')
    assert 'Synthetic private' not in str(public) and 'Alias 17' not in str(public)
    assert len(public['plan']['tasks'])==17 and not public['plan']['tasks'][0]['team']
    if not container:
        (root/'board').mkdir()
        client=Bridge(root/'board','standalone')
        d=client.connect(dict(op='public',host='localhost',port=port,pin=manage()['pin'],remember=False))
        assert d['public'] and client.call('/api/state')['plan']==public['plan']
    manage('hall',enabled=True,alias=True)
    pub=request('/public/state')
    assert 'Synthetic private' not in str(pub) and 'Alias 17' in str(pub)
    manage('hall',enabled=False)
    request('/public/state',status=403)
    request('/api/logout',{},cookie=lead)
    request('/api/me',status=403,cookie=lead)
    manage('revoke',id=next(t['id'] for t in manage()['users'] if t['terminal']=='Viewer' and t['id'] not in existing))
    request('/api/me',status=403,cookie=viewer,role='board')
    assert manage('backup')['created']
    print('PASS HTTPS, role isolation, sign-out/revocation, task write/read, anonymous allowlist, preview, alias, closure, backup',flush=True)
    if not container and os.environ.get('PULSE_PLAYWRIGHT'):
        env=dict(os.environ,PULSE_BROWSER_QA=json.dumps([origin,issue('lead'),issue('viewer')]))
        manage('hall',enabled=True)
        subprocess.run(['node','qa/web-center.cjs'],env=env,check=True,timeout=420)
    manage('hall',enabled=True)

def main():
    if '--container' in sys.argv:
        sys.path.insert(0,'/pulse')
        check(Path('/data'),8443,True)
        return
    with tempfile.TemporaryDirectory(prefix='pulse060-test-') as folder:
        root=Path(folder)
        with socket.socket() as sk:
            sk.bind(('127.0.0.1',0));port=sk.getsockname()[1]
        (root/'service.json').write_text(json.dumps(dict(port=port,bind='127.0.0.1',interval=60,retention=5)))
        for turn in range(2):
            (root/'manager.json').unlink(missing_ok=True)
            proc=subprocess.Popen([sys.executable,'-I','-B','-X','utf8',str(app/'server.py'),'--center','--managed','--data',str(root)],stdin=subprocess.PIPE)
            try:
                start=time.monotonic()
                while not (root/'manager.json').exists():
                    if time.monotonic()-start>120 or proc.poll() is not None:raise RuntimeError('center not ready')
                    time.sleep(.1)
                print('Center ready in %.2fs'%(time.monotonic()-start),flush=True)
                if turn==0:check(root,port,False)
                else:
                    admin=Bridge(root,'manager')
                    admin.manager=lambda:json.loads((root/'manager.json').read_text('utf8'))
                    x=admin.call('/api/admin',{'op':'summary'})
                    assert not x['hall'] and x['scene']['total']>=17 and x['backups']
                    print('PASS restart keeps the schedule and backup, disables anonymous access')
            finally:
                proc.stdin.close()
                try:proc.wait(timeout=10)
                except subprocess.TimeoutExpired:proc.kill();proc.wait()

if __name__=='__main__':main()
