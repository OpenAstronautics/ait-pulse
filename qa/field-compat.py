"""Run the current bridge against a real former center; check the current wire contract."""
import json, os, socket, subprocess, sys, tempfile, time
from pathlib import Path
sys.path.insert(0,str(Path('app').resolve()))
from bridge import Bridge
from plans import unique
old=Path(sys.argv[1]).resolve()
with tempfile.TemporaryDirectory(prefix='pulse-compat-') as tmp:
 root=Path(tmp)
 with socket.socket() as s:s.bind(('127.0.0.1',0));port=s.getsockname()[1]
 (root/'service.json').write_text(json.dumps(dict(port=port,bind='127.0.0.1',interval=60,retention=3)))
 proc=subprocess.Popen([str(old/'runtime/python.exe'),'-I','-B','-X','utf8',str(old/'server.py'),'--center','--data',str(root)],creationflags=0x08000000)
 try:
  for i in range(150):
   if (root/'manager.json').exists():break
   if proc.poll() is not None:raise RuntimeError('old center exited')
   time.sleep(.1)
  admin=Bridge(root,'control');admin.current=json.loads((root/'manager.json').read_text())
  hello=admin.call('/api/hello');assert hello['version']=='0.4.3'
  code=admin.call('/api/admin',{'op':'issue','person':'Synthetic QA','role':'lead'})['code']
  terminal=root/'terminal';terminal.mkdir()
  client=Bridge(terminal,'control')
  client.connect(dict(op='pair',host='127.0.0.1',port=port,terminal='QA',code=code,pin=admin.current['pin'],remember=True))
  def apply(state,op,**fields):
   return client.call('/api/change',dict(op=op,request=unique(),run=state['run'],sid=state['sid'],kind=state['kind'],rev=state['rev'],**fields))
  state=apply(client.call('/api/state'),'demo')
  t=state['plan']['tasks'][0]
  changed=apply(state,'status',id=t['id'],status=3)
  assert changed['plan']['tasks'][0]['status']==3 and 'contract' not in changed
  print('Current bridge -> 0.4.3 center: pairing, snapshot and legacy status mutation PASS')
 finally:
  proc.terminate();proc.wait()
