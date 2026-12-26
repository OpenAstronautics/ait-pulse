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
 from field import model_destination, model_address, center_route
 assert center_route('/api/state?event=9&run=qa&since=2&sid=a%26b&ignored=test')=='/api/state?sid=a%26b&run=qa&since=2&event=9'
 assert center_route('/api/events?after=2')=='/api/events?after=2'
 assert center_route('/api/export?mode=plan&sid=sample')=='/api/export?sid=sample&mode=plan'
 assert center_route('/api/ack?extra=2')=='/api/ack'
 for route in ('https://example.invalid/api/change','//example.invalid/api/state','/api/unknown','/api/admin#fragment'):
  try:center_route(route)
  except ValueError:pass
  else:raise AssertionError('unexpected center route')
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
 custom="/lab/v2/chat/completions"
 for override in ("", "/elsewhere/chat/completions", "/lab/../chat/completions", "//lab/chat/completions"):
  with patch.dict(os.environ, {"AIT_PULSE_MODEL_PATH":override}):
   for path in (custom,"/lab/../chat/completions","//lab/chat/completions"):
    try:model_destination("compatible","https://example.invalid"+path)
    except ValueError:pass
    else:raise AssertionError("unexpected deployment path")
 with patch.dict(os.environ, {"AIT_PULSE_MODEL_PATH":custom}):
  assert model_destination("compatible","https://example.invalid/lab/v2")=="https://example.invalid"+custom
 assert model_destination("compatible","https://example.invalid/api/v1")=="https://example.invalid/api/v1/chat/completions"
 # Synthetic DNS results only. A mixed public/private answer must never be used.
 with patch("socket.getaddrinfo",return_value=[(2,1,6,"",("10.0.0.1",443))]):
  try:model_address("compatible","example.invalid",443)
  except ValueError:pass
  else:raise AssertionError("unexpected private destination")
 from paper import length, with_duration
 assert length("1小时 15 分钟")==75 and length("1.5h")==90 and length("30m")==30
 assert with_duration("同步 1小时 15分钟，确认",25)=="同步 25m，确认"
 assert with_duration("确认",15)=="15m，确认"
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
  assert self.path=='/v1/chat/completions'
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
  # Pair a browser independently of the native Board. Verify cookie privileges and isolation.
  import http.client, ssl
  ctx=ssl.create_default_context(cafile=str(root/'pulse.pem'))
  def browser_call(path,method='GET',data=None,headers=None):
   conn=http.client.HTTPSConnection('127.0.0.1',port,context=ctx,timeout=10)
   try:
    conn.request(method,path,body=json.dumps(data).encode() if data else None,headers={'Content-Type':'application/json',**(headers or {})})
    with conn.getresponse() as res:return res.status,res.getheader('Set-Cookie'),json.loads(res.read())
   finally:conn.close()
  invite=admin.call('/api/admin',{'op':'issue','person':'Browser QA','role':'viewer'})['code']
  status,header,body=browser_call('/api/browser','POST',{'code':invite})
  assert status==200 and body=={'ok':True}
  assert all(tag in header for tag in ['__Host-Board=','Secure','HttpOnly','SameSite=Strict','Path=/']) and 'Max-Age' not in header
  ticket=header.split(';',1)[0]
  result=browser_call('/api/me',headers={'Cookie':ticket})
  assert result[0]==200 and result[2]['role']=='viewer'
  assert browser_call('/api/me',headers={'Authorization':'Bearer '+ticket.split('=',1)[1]})[0] in (401,403)
  print('Session-only browser reference, viewer role and native credential separation PASS')
  terminal=root/'terminal';terminal.mkdir()
  client=Bridge(terminal,'standalone');client.connect(dict(op='pair',host='127.0.0.1',port=port,terminal='QA',code=code,pin=admin.current['pin'],remember=True))
  env={**os.environ,'PULSE_CENTER':'https://127.0.0.1:'+str(port),'PULSE_PIN':admin.current['pin'],'PULSE_TOKEN':client.current['secret']}
  messages=[dict(jsonrpc='2.0',id=1,method='initialize',params={'protocolVersion':'2025-06-18'}),dict(jsonrpc='2.0',id=2,method='tools/list'),dict(jsonrpc='2.0',id=3,method='tools/call',params={'name':'pulse_snapshot','arguments':{}})]
  payload='\n'.join(json.dumps(x) for x in messages)+'\n'
  result=subprocess.run([str(app/'runtime/python.exe'),'-B',str(app/'mcp.py')],input=payload.encode(),capture_output=True,env=env,check=True,timeout=max(15,int(os.getenv('PULSE_QA_STARTUP_MS','15000'))/1000))
  replies=[json.loads(s) for s in result.stdout.splitlines()]
  assert replies[0]['result']['serverInfo']['version']=='0.5.8'
  assert len(replies[1]['result']['tools'])==2
  snap=json.loads(replies[2]['result']['content'][0]['text']);assert snap['contract']['version']=='0.5.8' and 'plan' in snap and 'log' not in snap
  print('MCP initialize, tools/list, authorized read-only TLS snapshot PASS')
 finally:worker.terminate();worker.wait()
