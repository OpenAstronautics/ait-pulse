"""Exercise the actual center with isolated data, TLS, and loopback UDP only."""
import json, socket, struct, subprocess, sys, tempfile, threading, time
from pathlib import Path

app = Path('app').resolve()
sys.path.insert(0, str(app))
from bridge import Bridge

# Redirect just the test name. No port 123 listener or external DNS needed.
child = """
import runpy, socket, sys
port = int(sys.argv.pop(1))
real = socket.getaddrinfo
def resolve(name, service, *args, **kwargs):
    if name == 'clock.invalid':
        assert service == 123
        return real('127.0.0.1', port, *args, **kwargs)
    return real(name, service, *args, **kwargs)
socket.getaddrinfo = resolve
sys.path.insert(0, str(__import__('pathlib').Path.cwd()))
runpy.run_path('server.py', run_name='__main__')
"""

def wait(fn):
    end = time.monotonic() + 120
    while time.monotonic() < end:
        if proc.poll() is not None:
            raise RuntimeError('test center exited')
        result = fn()
        if result:
            return result
        time.sleep(.1)
    raise TimeoutError('center or time sample not ready')

def respond():
    for _ in range(2):
        request, addr = udp.recvfrom(128)
        stamp = struct.pack('!Q', int((time.time()+2208988800+1.2)*2**32) % 2**64)
        udp.sendto(b'\x24\x03'+bytes(22)+request[40:48]+stamp*2, addr)

with tempfile.TemporaryDirectory() as tmp, socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as udp:
    root = Path(tmp)
    udp.bind(('127.0.0.1', 0))
    threading.Thread(target=respond, daemon=True).start()
    with socket.socket() as tcp:
        tcp.bind(('127.0.0.1', 0))
        port = tcp.getsockname()[1]
    (root/'service.json').write_text(json.dumps(dict(port=port, bind='127.0.0.1', interval=60, retention=3)))
    proc = subprocess.Popen([sys.executable,'-I','-B','-X','utf8','-c',child,str(udp.getsockname()[1]),
                             '--center','--data',tmp,'--no-open'],cwd=app, creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    try:
        wait((root/'manager.json').exists)
        admin = Bridge(root,'control')
        admin.current = json.loads((root/'manager.json').read_text())
        def manage(op,**kwargs):
            return admin.call('/api/admin',dict(op=op,**kwargs))
        code = manage('issue',person='Synthetic',role='lead')['code']
        terminal = root/'test'
        terminal.mkdir()
        client = Bridge(terminal,'control')
        client.connect(dict(op='pair',host='127.0.0.1',port=port,terminal='QA',code=code,
                            pin=admin.current['pin'],remember=False))
        for mode in ('monitor','sync'):
            manage('site-time-save',config=dict(mode=mode,primary='clock.invalid',poll=300,hold=650,limit=1800))
            wait(lambda: manage('site-time')['status']=='single')
            private = manage('site-time')
            assert private['active']=='primary' and private['rows'][0]['stratum']==3
            before = time.time()
            data = client.call('/api/time')
            after = time.time()
            shift = 1.2 if mode=='sync' else 0
            assert before+shift-.25 < data['stamp'] < after+shift+.25
            assert data['corrected']==(mode=='sync')
            assert not set(data).intersection(('rows','config','history','events','active'))
            print('PASS center',mode,'UDP sample and restricted paired read')
        manage('site-time-save',config=dict(mode='host'))
        assert not client.call('/api/time')['corrected']
        print('PASS return to host')
    finally:
        proc.terminate()
        proc.wait()
