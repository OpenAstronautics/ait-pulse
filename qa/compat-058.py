"""Run the new native adapter against a clean 0.5.8 center, or the converse."""
import sys
import os
import json
import subprocess
import tempfile
import socket
import time
from pathlib import Path
old=Path(sys.argv[1]).resolve()
new=Path('app').resolve()
client,server=(old,new) if '--reverse' in sys.argv else (new,old)
sys.path.insert(0,str(client))
from bridge import Bridge
from plans import unique

with tempfile.TemporaryDirectory(prefix='pulse-compat-') as tmp:
    root=Path(tmp)
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
    (root/'service.json').write_text(json.dumps(dict(port=port,bind='127.0.0.1',interval=60,retention=3)))
    proc=subprocess.Popen([str(server/'runtime/python.exe'),'-I','-B','-X','utf8',str(server/'server.py'),'--center','--data',str(root)],creationflags=0x08000000)
    try:
        end=time.monotonic()+int(os.environ.get("PULSE_COMPAT_WAIT","180"))
        while not (root/'manager.json').exists():
            if proc.poll() is not None:raise RuntimeError('center exited, status %s'%proc.returncode)
            if time.monotonic()>end:raise RuntimeError('center startup timeout')
            time.sleep(.1)
        admin=Bridge(root,'control');admin.current=json.loads((root/'manager.json').read_text())
        hello=admin.call('/api/hello')
        assert hello['version']==('0.5.8' if server==old else '0.7.2')
        for role in ('lead','viewer'):
            code=admin.call('/api/admin',{'op':'issue','person':'QA','role':role})['code']
            folder=root/role;folder.mkdir()
            b=Bridge(folder,'control' if role=='lead' else 'standalone')
            b.connect(dict(op='pair',host='127.0.0.1',port=port,terminal='QA',code=code,pin=admin.current['pin'],remember=False))
            state=b.call('/api/state')
            if role=='lead':
                state=b.call('/api/change',dict(op='demo',request=unique(),run=state['run'],sid=state['sid'],kind=state['kind'],rev=state['rev']))
            assert len(state['plan']['tasks'])==16
        print('PASS clients',b.info()['version'],'center',hello['version'],'lead write, viewer read')
    finally:
        proc.terminate();proc.wait()
