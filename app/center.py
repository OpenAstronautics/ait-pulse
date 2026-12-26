"""Local authority, account registration and backup. No credentials reach the renderer."""
import ssl,hashlib,ipaddress,sqlite3,time,os,datetime as dt,socket,secrets,json,threading,re,sys
from pathlib import Path
from plans import enc,stamp,unique
def sha(s):return hashlib.sha256(s.encode()).hexdigest()
def atom(path,content):
 t=path.with_suffix('.new');t.write_text(enc(content),'utf8');os.replace(t,path)
def private(ip):
 a=ipaddress.ip_address(ip)
 return a.is_loopback or any(a in ipaddress.ip_network(n) for n in ('10.0.0.0/8','192.168.0.0/16','172.16.0.0/12'))
def address():
 try:return sorted(set(x[4][0] for x in socket.getaddrinfo(socket.gethostname(),None,socket.AF_INET) if private(x[4][0]) and not x[4][0].startswith('127.')))
 except OSError:return []
def certify(folder):
 crt=folder/'pulse.pem';key=folder/'server.key'
 if not (crt.exists() and key.exists()):
  sys.path.insert(0,str(Path(__file__).parent/'server-extra'))
  from cryptography import x509
  from cryptography.x509.oid import NameOID
  from cryptography.hazmat.primitives import hashes,serialization
  from cryptography.hazmat.primitives.asymmetric import rsa
  k=rsa.generate_private_key(public_exponent=65537,key_size=3072)
  subject=x509.Name([x509.NameAttribute(NameOID.COMMON_NAME,'AIT Pulse '+socket.gethostname())])
  now=dt.datetime.now(dt.timezone.utc)
  names=[x509.DNSName('localhost'),x509.DNSName(socket.gethostname())]+[x509.IPAddress(ipaddress.ip_address(a)) for a in ['127.0.0.1']+address()]
  c=(x509.CertificateBuilder().subject_name(subject).issuer_name(subject).public_key(k.public_key()).serial_number(x509.random_serial_number())
    .not_valid_before(now-dt.timedelta(days=1)).not_valid_after(now+dt.timedelta(days=1095)).add_extension(x509.SubjectAlternativeName(names),False)
    .add_extension(x509.BasicConstraints(ca=False,path_length=None),True).sign(k,hashes.SHA256()))
  key.write_bytes(k.private_bytes(serialization.Encoding.PEM,serialization.PrivateFormat.PKCS8,serialization.NoEncryption()))
  crt.write_bytes(c.public_bytes(serialization.Encoding.PEM))
 ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);ctx.minimum_version=ssl.TLSVersion.TLSv1_2
 ctx.load_cert_chain(crt,key)
 return ctx,hashlib.sha256(ssl.PEM_cert_to_DER_cert(crt.read_text('ascii'))).hexdigest()
class Center:
 def __init__(self,folder,plans,lock,boards):
  self.folder=folder;self.plans=plans;self.db=plans.db;self.lock=lock;self.boards=boards
  self.clients={};self.invites={};self.failures={};self.boot=stamp()
  self.folder.mkdir(exist_ok=True,parents=True);self.dest=folder/'backups';self.dest.mkdir(exist_ok=True)
  self.config=folder/'service.json'
  self.cfg=json.loads(self.config.read_text('utf8')) if self.config.exists() else dict(port=8443,bind='127.0.0.1',interval=60,retention=48)
  atom(self.config,self.cfg)
  self.ctx,self.pin=certify(folder)
  self.key=secrets.token_urlsafe(42);self.lastError=''
  self.accounts=sqlite3.connect(folder/'access.sqlite',check_same_thread=False)
  self.accounts.execute('CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,person TEXT,terminal TEXT,role TEXT,hash TEXT UNIQUE,until INT)')
  self.accounts.execute('CREATE TABLE IF NOT EXISTS audit(at TEXT,event TEXT)')
  self.accounts.execute('DELETE FROM users WHERE until>0 AND until<?',(time.time(),));self.accounts.commit()
 def ready(self,port):
  self.port=port;atom(self.folder/'manager.json',dict(host='127.0.0.1',port=port,pin=self.pin,secret=self.key))
  self.audit('服务启动 · '+str(port))
  threading.Thread(target=self.auto,daemon=True).start()
 def audit(self,event):
  with self.accounts:self.accounts.execute('INSERT INTO audit VALUES(?,?)',(stamp(),event))
 def auto(self):
  while True:
   try:
    with self.lock:self.backup('auto')
    self.lastError=''
   except Exception as e:self.lastError=str(e)[:200]
   time.sleep(self.cfg['interval']*60)
 def backup(self,prefix):
  file=self.dest/(prefix+'-'+stamp().replace(':','').replace(' ','-')+'-'+unique()[:6]+'.sqlite')
  tmp=file.with_suffix('.part');out=sqlite3.connect(tmp)
  try:
   self.db.backup(out)
   if out.execute('PRAGMA quick_check').fetchone()[0]!='ok':raise ValueError('备份校验失败')
  finally:out.close()
  os.replace(tmp,file)
  if prefix=='auto':
   for f in sorted(self.dest.glob('auto-*.sqlite'),reverse=True)[self.cfg['retention']:]:f.unlink()
  self.audit('已备份 '+file.name);return file.name
 def identity(self,key,ip,*,browser=False):
  with self.lock:
   if browser:
    # A browser reference can look up a time-limited viewer only. It is not a device credential.
    row=self.accounts.execute("SELECT id,person,terminal,role FROM users WHERE hash=? AND role='viewer' AND until>?",(sha('board:'+key),time.time())).fetchone()
   else:
    if ip=='127.0.0.1' and secrets.compare_digest(self.key,key):return ('admin','服务器管理员','本机','admin')
    row=self.accounts.execute('SELECT id,person,terminal,role FROM users WHERE hash=? AND until=0',(sha(key),)).fetchone()
   if not row:raise PermissionError('授权失效，请重新配对')
   self.clients[row[0]]=time.monotonic()
   return row
 def pair(self,d,ip,browser):
  with self.lock:
   now=time.time();recent=[t for t in self.failures.get(ip,[]) if now-t<60]
   if len(recent)>=10:raise PermissionError('尝试过于频繁，请稍后再试')
   code=sha(str(d.get('code','')).strip());item=self.invites.get(code)
   if not item or item[0]<now or ((browser or d.get('board')) and item[2]!='viewer') or (not browser and not d.get('board') and item[2]=='viewer'):
    self.failures[ip]=recent+[now];raise PermissionError('注册码无效、已使用或角色不匹配')
   _,person,role=self.invites.pop(code);terminal=str(d.get('terminal','')).strip()[:50] or ('临时浏览器' if browser else '未命名终端')
   ident=unique()
   if browser:
    reference=secrets.token_urlsafe(32)
    digest=sha('board:'+reference)
   else:
    secret=secrets.token_urlsafe(42)
    digest=sha(secret)
   with self.accounts:self.accounts.execute('INSERT INTO users VALUES(?,?,?,?,?,?)',(ident,person,terminal,role,digest,int(now+28800) if browser else 0))
   self.audit('注册 '+person+' · '+terminal+' · '+role)
   if browser:return dict(reference=reference)
   return dict(secret=secret,person=person,terminal=terminal,role=role)
 def manage(self,d):
  with self.lock:
   op=d.get('op','summary');extra={}
   if op in ('inspectPlan','manageTask'):
    item=self.plans.get(d['sid'])
    if item['kind']!='draft':raise ValueError('仅可处理草稿任务')
    if op=='manageTask':
     if d['action'] not in ('delete','fileTask','restoreTask'):raise PermissionError('无权执行此操作')
     if d['rev']!=item['rev']:raise ValueError('草稿已变更，请重新查看任务')
     item=self.plans.apply(dict(op=d['action'],sid=d['sid'],rev=d['rev'],kind='draft',ids=d['ids'],run='admin',request=d['request']),'中心管理','admin','admin')
     self.lock.notify_all();self.audit('草稿任务 '+d['action']+' · '+str(len(d['ids']))+' 项')
    rows=[dict(id=t['id'],name=t['name'],source=t['source'],kind='protected' if t['status'] or t.get('locked') or t['actual'] or t['done'] else 'draft') for t in item['plan']['tasks']]
    for row in item.get('removed',[]):
     t=row['task'];rows.append(dict(id=t['id'],name=t['name'],source=t['source'],kind=row['kind']))
    extra['inspection']=dict(sid=item['sid'],rev=item['rev'],rows=rows)
   elif op=='managePlan':
    if d['action'] not in ('filePlan','trashPlan','recoverPlan'):raise PermissionError('无权执行此操作')
    item=self.plans.get(d['sid'])
    self.plans.apply(dict(op=d['action'],sid=d['sid'],rev=d['rev'],kind=item['kind'],run='admin',request=d['request']),'中心管理','admin','admin')
    self.lock.notify_all();self.audit('测试场次管理 '+d['action'])
   elif op=='issue':
    person=str(d['person']).strip()[:50];role=d['role']
    if role not in ('viewer','lead','operator') or not person:raise ValueError('请填写姓名或岗位及角色')
    code=secrets.token_urlsafe(15)
    self.invites={k:v for k,v in self.invites.items() if v[0]>time.time()}
    self.invites[sha(code)]=(time.time()+900,person,role);extra['code']=code;self.audit('签发注册码 '+person+' · '+role)
   elif op=='revoke':
    with self.accounts:self.accounts.execute('DELETE FROM users WHERE id=?',(d['id'],))
    self.audit('已注销终端 '+d['id'])
   elif op=='configure':
    port=int(d['port']);interval=int(d['interval']);retention=int(d['retention']);bind=d['bind']
    if not 1024<=port<=65535 or not 1<=interval<=1440 or not 2<=retention<=365 or bind not in ['0.0.0.0','127.0.0.1',*address()]:raise ValueError('检查地址、端口或备份设置')
    self.cfg=dict(port=port,bind=bind,interval=interval,retention=retention);atom(self.config,self.cfg);self.audit('已保存服务设置，重启生效')
   elif op=='backup':extra['created']=self.backup('manual')
   elif op=='restore':
    path=next((f for f in self.dest.glob('*.sqlite') if f.name==d['file'] and not f.is_symlink()),None)
    if not path:raise ValueError('备份文件不存在')
    src=sqlite3.connect(path.as_uri()+'?mode=ro',uri=True)
    try:
     if src.execute('PRAGMA integrity_check').fetchone()[0]!='ok':raise ValueError('备份校验失败')
     s=json.loads(src.execute('SELECT payload FROM versions ORDER BY rev DESC LIMIT 1').fetchone()[0]);self.plans.verify(s['plan'])
     for name in ['events','history','shelf','archives','requests']:src.execute('SELECT 1 FROM '+name+' LIMIT 1')
     self.backup('before-restore');old=self.plans.live['rev'];src.backup(self.db)
     self.db.execute("CREATE TABLE IF NOT EXISTS metadata(k TEXT PRIMARY KEY,v TEXT NOT NULL)")
     self.db.execute("INSERT OR IGNORE INTO metadata VALUES('workspace',?)",(secrets.token_hex(16),))
     s['rev']=max(s['rev'],old)+1;s['updated']=stamp()
     for t in s['plan']['tasks']:t['ver']=s['rev']
     with self.db:self.plans.store(s)
     self.plans.live=s;self.plans.counter+=1;self.lock.notify_all();self.audit('恢复中心测试库 '+path.name)
    finally:src.close()
   elif op!='summary':raise ValueError('未知管理命令')
   terms=[]
   for ident,person,terminal,role,end in self.accounts.execute('SELECT id,person,terminal,role,until FROM users WHERE until=0 OR until>?',(time.time(),)):
    terms.append(dict(id=ident,person=person,terminal=terminal,role=role,online=time.monotonic()-self.clients.get(ident,-100000)<16,temp=bool(end),screens=[dict(rev=v['rev'],visible=v['visible'],page=v['page']) for v in self.boards.values() if v.get('owner')==ident and time.monotonic()-v['when']<6]))
   return dict(**extra,version='0.5.8',boot=self.boot,addresses=address(),pin=self.pin,config=self.cfg,port=self.port,bind=self.bind,rev=self.plans.live['rev'],users=terms,plans=self.plans.index(),backupError=self.lastError,backups=[f.name for f in sorted(self.dest.glob('*.sqlite'),key=lambda f:f.stat().st_mtime,reverse=True)],events=[dict(at=r[0],actor=r[1],rev=r[2],text=json.loads(r[3])['text']) for r in self.db.execute('SELECT at,actor,rev,detail FROM events ORDER BY id DESC LIMIT 80')],audit=self.accounts.execute('SELECT at,event FROM audit ORDER BY rowid DESC LIMIT 30').fetchall())
