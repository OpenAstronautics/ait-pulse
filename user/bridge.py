"""Per-terminal client adapter. Server mode never falls back to the local database."""
import os,sys,ssl,socket,http.client,threading,hashlib,secrets,json,ctypes,ctypes.wintypes as wt,re,base64,ipaddress,subprocess
from pathlib import Path
import time
from center import private,atom
from plans import enc
from field import center_route
class Blob(ctypes.Structure):
 _fields_=[('size',wt.DWORD),('data',ctypes.c_void_p)]
def vault(data,protect):
 buf=ctypes.create_string_buffer(data);a=Blob(len(data),ctypes.addressof(buf));b=Blob()
 fn=ctypes.windll.crypt32.CryptProtectData if protect else ctypes.windll.crypt32.CryptUnprotectData
 if not fn(ctypes.byref(a),None,None,None,None,1,ctypes.byref(b)):raise ValueError('Windows 无法读取此用户的配对信息，请重新注册')
 try:return ctypes.string_at(b.data,b.size)
 finally:ctypes.windll.kernel32.LocalFree(ctypes.c_void_p(b.data))
def validate(d):
 h=d['host'].strip()
 if not re.fullmatch(r'[A-Za-z0-9._-]{1,253}',h):raise ValueError('请使用内网 IPv4 地址或主机名')
 ip=socket.gethostbyname(h)
 if not private(ip):raise ValueError('请使用内网 IPv4 地址或主机名')
 p=int(d['port'])
 if not 1<=p<=65535:raise ValueError('端口无效')
 return ip,p
class Bridge:
 def __init__(self,folder,kind):
  self.kind=kind;self.guard=threading.RLock();self.cfg=folder/'connection.json';self.current={};self.remote=kind!='control';self.generation=0;self.ctx=None
  self.idle=[]
  if kind=='manager':return
  if self.cfg.exists():
   self.remote=True
   try:
    info=json.loads(self.cfg.read_text('utf8'));self.remote=info['remote'] or kind=='standalone'
    self.current=json.loads(vault(base64.b64decode(info['sealed']),False)) if info.get('sealed') else {}
   except Exception:self.current={}
 def info(self):
  with self.guard:
   return dict(remote=self.remote,paired=bool(self.current.get('secret')),kind=self.kind,version='0.5.8',**{k:self.current.get(k,'') for k in ['host','port','person','terminal','role','pin','remember']})
 def manager(self):
  path=Path(os.environ['LOCALAPPDATA'])/'AIT-Pulse'/'UserServer'/'manager.json'
  if not path.exists():raise ValueError('当前用户的中心尚未启动')
  return json.loads(path.read_text('utf8'))
 def request(self,method,path,raw=None,view=False,options=None):
  path=center_route(path)
  cfg=options or (self.manager() if self.kind=='manager' else self.current)
  if not cfg.get('host'):raise ValueError('请先打开连接设置并配对')
  ip,port=validate(cfg);pin=re.sub(r'[:\s-]','',cfg['pin'].lower())
  if not re.fullmatch('[a-f0-9]{64}',pin):raise ValueError('请填写管理端显示的完整证书指纹')
  ident=(ip,port,pin)
  cached=self.ctx
  if not cached or cached[0]!=ident:
   cert=ssl.get_server_certificate((ip,port),timeout=4)
   if not secrets.compare_digest(hashlib.sha256(ssl.PEM_cert_to_DER_cert(cert)).hexdigest(),pin):raise ValueError('证书指纹不匹配，未发送注册码或终端凭据')
   ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT);ctx.check_hostname=False;ctx.minimum_version=ssl.TLSVersion.TLSv1_2
   ctx.load_verify_locations(cadata=cert);self.ctx=(ident,ctx)
  else:ctx=cached[1]
  timeout=15 if path.startswith('/api/state') or path=='/api/admin' else 6
  headers={'Content-Type':'application/json','X-Pulse-Protocol':'1.1','X-Pulse-Schema':'1.1','X-Display':'yes' if view else 'no'}
  if cfg.get('secret'):headers['Authorization']='Bearer '+cfg['secret']
  # A poll and an interactive edit may run concurrently. Never share an in-flight socket.
  c=None
  with self.guard:
   while self.idle:
    saved,at,conn=self.idle.pop()
    if saved==ident and time.monotonic()-at<14 and conn.sock is not None:
     c=conn;break
    conn.close()
  for attempt in range(2):
   reused=c is not None
   try:
    if not reused:
     c=http.client.HTTPSConnection(ip,port,context=ctx,timeout=timeout)
     c.connect()
    c.sock.settimeout(timeout)
    if not secrets.compare_digest(hashlib.sha256(c.sock.getpeercert(True)).hexdigest(),pin):raise ValueError('证书不符，请重新核对指纹')
    c.request(method,path,body=raw,headers=headers);r=c.getresponse()
    data=r.read(24*1024*1024+1)
    if len(data)>24*1024*1024 or r.length:raise ValueError('中心响应过大或不完整')
    with self.guard:
     if not r.will_close and len(self.idle)<6 and r.isclosed():
      self.idle.append((ident,time.monotonic(),c));c=None
    return r.status,data,r.getheader('Content-Type'),r.getheader('Content-Disposition')
   except (OSError,http.client.HTTPException):
    # Edits carry a request id and generation; never replay pairing or admin commands.
    safe=method=='GET' or path in ('/api/ack','/api/change')
    if not reused or attempt or not safe:raise
   finally:
    if c is not None:c.close();c=None
 def call(self,path,body=None,options=None):
  code,data,*_=self.request('POST' if body else 'GET',path,enc(body).encode() if body else None,options=options)
  x=json.loads(data)
  if code!=200:raise ValueError(x.get('error','无法连接中心'))
  return x
 def connect(self,d):
  op=d.get('op');cfg={k:str(d.get(k,'')).strip() for k in ['host','pin','terminal']};cfg['port']=int(d.get('port') or 8443)
  if op=='test':return self.call('/api/hello',options=cfg)
  if op=='local':
   if self.kind!='control':raise PermissionError('看板必须连接中心')
   cfg=self.current
  elif op=='pair':
   if not cfg['terminal']:raise ValueError('请输入终端名')
   cfg.update(self.call('/api/pair',dict(code=d['code'],terminal=cfg['terminal'],board=self.kind=='standalone'),cfg))
   cfg['remember']=bool(d.get('remember'))
  elif op=='resume':
   cfg=self.current;self.call('/api/me',options=cfg)
  else:raise ValueError('无效连接命令')
  with self.guard:
   saved=base64.b64encode(vault(enc(cfg).encode(),True)).decode() if cfg.get('remember') else ''
   atom(self.cfg,dict(remote=op!='local',sealed=saved))
   self.current=cfg;self.remote=op!='local';self.generation+=1;return self.info()
 def service(self,cmd):
  if self.kind!='manager' or cmd not in ('stop','query','readiness'):raise PermissionError('请使用用户中心管理端')
  if cmd=='stop':return self.call('/api/admin',dict(op='stop-user-center'))
  if cmd=='readiness':
   # The process lock precedes SQLite, TLS configuration and the listener. During
   # startup never contend for that lock or expose the descriptor to the UI.
   path=Path(os.environ['LOCALAPPDATA'])/'AIT-Pulse'/'UserServer'/'manager.json'
   try:info=json.loads(path.read_text('utf8'))
   except FileNotFoundError:return dict(ready=False,phase='initializing')
   if info.get('host')!='127.0.0.1':raise ValueError('管理连接未就绪')
   try:identity=self.call('/api/me',options=info)
   except (ConnectionError,TimeoutError,http.client.HTTPException):
    # A descriptor left by an interrupted session is not proof of readiness.
    return dict(ready=False,phase='waiting')
   if identity.get('role')!='admin':raise PermissionError('需要管理员')
   return dict(ready=True,phase='ready')
  import msvcrt
  folder=Path(os.environ['LOCALAPPDATA'])/'AIT-Pulse'/'UserServer'
  folder.mkdir(exist_ok=True,parents=True)
  with (folder/'center.lock').open('a+b') as running:
   running.seek(0)
   try:msvcrt.locking(running.fileno(),msvcrt.LK_NBLCK,1)
   except OSError:return dict(running=True,text='当前用户的中心进程正在运行。')
   msvcrt.locking(running.fileno(),msvcrt.LK_UNLCK,1)
  return dict(running=False,text='当前用户的中心已停止。')
