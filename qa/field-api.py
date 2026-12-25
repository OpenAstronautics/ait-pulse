"""Exercise the MCP adapter and explicitly configured assistant endpoint with synthetic data."""
import json, os, socket, subprocess, sys, tempfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
app=Path('app').resolve()
sys.path.insert(0,str(app))
from bridge import Bridge
from field import ask_model
from plans import unique

def exercise_providers():
 from field import model_destination
 from unittest.mock import patch
 from io import BytesIO
 url="https://api.openai.com/v1/responses"
 assert model_destination("openai","")==url
 assert model_destination("deepseek-lan","http://192.168.0.2:8000/v1/")=="http://192.168.0.2:8000/v1/chat/completions"
 for provider,addr in [("deepseek-lan","http://example.invalid"),("openai","https://example.invalid"),
                       ("compatible","http://192.168.0.2:8000"),("deepseek-lan","http://169.254.1.1"),
                       ("deepseek","https://example.invalid"),("compatible","https://name@example.invalid")]:
  try:model_destination(provider,addr)
  except ValueError:pass
  else:raise AssertionError("unexpected provider destination")
 for provider in ("openai","deepseek"):
  with patch("urllib.request.build_opener") as build:
   response=({"output":[{"type":"reasoning"},{"type":"message","content":[{"type":"output_text","text":"ok"}]}]}
             if provider=="openai" else {"choices":[{"message":{"content":"ok"}}]})
   build.return_value.open.return_value=BytesIO(json.dumps(response).encode())
   answer=ask_model(dict(provider=provider,model="synthetic-model",question="hello",context="count=2",credential="example"))
   assert answer=={"answer":"ok"}
   req=build.return_value.open.call_args.args[0]
   data=json.loads(req.data)
   assert req.get_header("Authorization")=="Bearer example" and "example" not in str(data)
   assert req.full_url==(url if provider=="openai" else "https://api.deepseek.com/chat/completions")
   if provider=="openai":assert data["store"] is False and data["input"][-1]["content"]=="hello"
   else:assert data["stream"] is False and data["messages"][-1]["content"]=="hello"
 print("Official provider envelopes, response extraction, LAN scope and pinned URLs PASS")
exercise_providers()

class Model(BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def do_POST(self):
  body=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
  assert body['model']=='synthetic-model' and body['messages'][-1]['content']=='hello'
  assert any(x.get('content')=='earlier' for x in body['messages'])
  data=json.dumps({'choices':[{'message':{'content':'synthetic model response'}}]}).encode()
  self.send_response(200);self.send_header('Content-Length',str(len(data)));self.end_headers();self.wfile.write(data)
with ThreadingHTTPServer(('127.0.0.1',0),Model) as model:
 thread=threading.Thread(target=model.serve_forever,daemon=True);thread.start()
 assert ask_model(dict(endpoint='http://127.0.0.1:'+str(model.server_port)+'/v1/chat/completions',model='synthetic-model',question='hello',context='',credential='',history=[dict(role='user',text='earlier')]))['answer']=='synthetic model response'
 assert ask_model(dict(provider='deepseek-lan',endpoint='http://127.0.0.1:'+str(model.server_port)+'/v1',model='synthetic-model',question='hello',context='',credential='',history=[dict(role='user',text='earlier')]))['answer']=='synthetic model response'
 model.shutdown();thread.join()
 print('Opt-in model request including conversation history PASS')
with tempfile.TemporaryDirectory(prefix='pulse-mcp-') as tmp:
 root=Path(tmp)
 with socket.socket() as s:s.bind(('127.0.0.1',0));port=s.getsockname()[1]
 (root/'service.json').write_text(json.dumps(dict(port=port,bind='127.0.0.1',interval=60,retention=3)))
 worker=subprocess.Popen([str(app/'runtime/python.exe'),'-I','-B','-X','utf8',str(app/'server.py'),'--center','--data',str(root)],creationflags=0x08000000)
 try:
  for i in range(max(150,int(os.getenv('PULSE_QA_STARTUP_MS','15000'))//100)):
   if (root/'manager.json').exists():break
   if worker.poll() is not None:raise RuntimeError('center exited')
   time.sleep(.1)
  admin=Bridge(root,'control');admin.current=json.loads((root/'manager.json').read_text())
  code=admin.call('/api/admin',{'op':'issue','person':'MCP Synthetic QA','role':'viewer'})['code']
  terminal=root/'terminal';terminal.mkdir()
  client=Bridge(terminal,'standalone');client.connect(dict(op='pair',host='127.0.0.1',port=port,terminal='QA',code=code,pin=admin.current['pin'],remember=True))
  env={**os.environ,'PULSE_CENTER':'https://127.0.0.1:'+str(port),'PULSE_PIN':admin.current['pin'],'PULSE_TOKEN':client.current['secret']}
  messages=[dict(jsonrpc='2.0',id=1,method='initialize',params={'protocolVersion':'2025-06-18'}),dict(jsonrpc='2.0',id=2,method='tools/list'),dict(jsonrpc='2.0',id=3,method='tools/call',params={'name':'pulse_snapshot','arguments':{}})]
  payload='\n'.join(json.dumps(x) for x in messages)+'\n'
  result=subprocess.run([str(app/'runtime/python.exe'),'-B',str(app/'mcp.py')],input=payload.encode(),capture_output=True,env=env,check=True,timeout=max(15,int(os.getenv('PULSE_QA_STARTUP_MS','15000'))/1000))
  replies=[json.loads(s) for s in result.stdout.splitlines()]
  assert replies[0]['result']['serverInfo']['version']=='0.5.7'
  assert len(replies[1]['result']['tools'])==2
  snap=json.loads(replies[2]['result']['content'][0]['text']);assert snap['contract']['version']=='0.5.7' and 'plan' in snap and 'log' not in snap
  print('MCP initialize, tools/list, authorized read-only TLS snapshot PASS')
 finally:worker.terminate();worker.wait()
