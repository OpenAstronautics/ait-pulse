"""Local authority, account registration and backup. No credentials reach the renderer."""
import ssl,hashlib,ipaddress,sqlite3,time,os,datetime as dt,socket,secrets,json,threading,re,sys
from pathlib import Path
from contextlib import closing, nullcontext, contextmanager
import access,session_backup
from session_archive import SessionArchive
from plans import enc,stamp,unique
def sha(s):return hashlib.sha256(s.encode()).hexdigest()
def atom(path,content):
 t=path.with_suffix('.new');t.write_text(enc(content),'utf8');os.replace(t,path)
def private(ip):
 a=ipaddress.ip_address(ip)
 return a.is_loopback or any(a in ipaddress.ip_network(n) for n in ('10.0.0.0/8','192.168.0.0/16','172.16.0.0/12'))
# Let authenticated readers acquire the published live snapshot first.
# This is a grace period for scheduled backup only, never for explicit
# backups or the pre-restore safety copy.
STARTUP_BACKUP_GRACE=15.0
ADDRESS_REFRESH_SECONDS=20.0
def address():
 try:return sorted(set(x[4][0] for x in socket.getaddrinfo(socket.gethostname(),None,socket.AF_INET) if private(x[4][0]) and not x[4][0].startswith('127.')))
 except OSError:return []
def certify(folder,config):
 crt=folder/'pulse.pem';key=folder/'server.key'
 if crt.exists()!=key.exists():raise RuntimeError('TLS 证书或密钥缺失，请恢复完整文件对')
 sys.path.insert(0,str(Path(__file__).parent/'server-extra'))
 from cryptography import x509
 if not crt.exists():
  from cryptography.x509.oid import NameOID
  from cryptography.hazmat.primitives import hashes,serialization
  from cryptography.hazmat.primitives.asymmetric import rsa
  k=rsa.generate_private_key(public_exponent=65537,key_size=3072)
  subject=x509.Name([x509.NameAttribute(NameOID.COMMON_NAME,'AIT Pulse '+socket.gethostname())])
  now=dt.datetime.now(dt.timezone.utc)
  names=[x509.DNSName(n) for n in access.san(config)]+[x509.IPAddress(ipaddress.ip_address(a)) for a in ['127.0.0.1']+address()]
  c=(x509.CertificateBuilder().subject_name(subject).issuer_name(subject).public_key(k.public_key()).serial_number(x509.random_serial_number())
    .not_valid_before(now-dt.timedelta(days=1)).not_valid_after(now+dt.timedelta(days=1095)).add_extension(x509.SubjectAlternativeName(names),False)
    .add_extension(x509.BasicConstraints(ca=False,path_length=None),True).sign(k,hashes.SHA256()))
  key.write_bytes(k.private_bytes(serialization.Encoding.PEM,serialization.PrivateFormat.PKCS8,serialization.NoEncryption()))
  crt.write_bytes(c.public_bytes(serialization.Encoding.PEM))
 ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);ctx.minimum_version=ssl.TLSVersion.TLSv1_2
 ctx.load_cert_chain(crt,key)
 try:
  alt=x509.load_pem_x509_certificate(crt.read_bytes()).extensions.get_extension_for_class(x509.SubjectAlternativeName).value
  names={str(v.value).lower() for v in alt if isinstance(v,(x509.DNSName,x509.IPAddress))}
 except x509.ExtensionNotFound:names=set()
 return ctx,names,hashlib.sha256(ssl.PEM_cert_to_DER_cert(crt.read_text('ascii').split('-----END CERTIFICATE-----')[0]+'-----END CERTIFICATE-----')).hexdigest()
class Center:
 def __init__(self,folder,plans,lock,boards):
  self.folder=folder;self.plans=plans;self.db=plans.db;self.lock=lock;self.boards=boards
  # Order: library lifetime -> mutations -> state. Automatic backup
  # takes the second gate only to sample membership, never for file I/O.
  self.library=threading.Lock()
  self.mutations=threading.RLock()
  self.file_generation=0
  self._catalog=self.db.execute('PRAGMA database_list').fetchone()[2]
  self.clients={};self.invites={};self.failures={};self.boot=stamp()
  self.folder.mkdir(exist_ok=True,parents=True);self.dest=folder/'backups';self.dest.mkdir(exist_ok=True)
  self.config=folder/'service.json'
  self.cfg=json.loads(self.config.read_text('utf8')) if self.config.exists() else dict(port=8443,bind='127.0.0.1',interval=60,retention=48)
  self.cfg.update(access.network(self.cfg))
  self._addresses=tuple(address())
  self._address_due=time.monotonic()+ADDRESS_REFRESH_SECONDS
  self._refreshing=False
  self.publication=access.Publication(self.cfg,list(self._addresses))
  self.hall=False;self.alias=False;self.generation=0
  self.webprefs={}
  atom(self.config,self.cfg)
  self.ctx,self.certNames,self.pin=certify(folder,self.cfg)
  self.key=secrets.token_urlsafe(42);self.lastError=''
  self.accounts=sqlite3.connect(folder/'access.sqlite',check_same_thread=False)
  self.accounts.execute('CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,person TEXT,terminal TEXT,role TEXT,hash TEXT UNIQUE,until INT)')
  self.accounts.execute('CREATE TABLE IF NOT EXISTS audit(at TEXT,event TEXT)')
  self.accounts.execute('DELETE FROM users WHERE until>0 AND until<?',(time.time(),));self.accounts.commit()
  self.sessions=SessionArchive(folder,plans,self.backup,self.audit,self.dest)
 def ready(self,port):
  self.port=port;atom(self.folder/'manager.json',dict(host='127.0.0.1',port=port,pin=self.pin,secret=self.key))
  self.publication.start(port)
  self.audit('服务启动 · '+str(port))
  threading.Thread(target=self.auto,daemon=True).start()
 def audit(self,event):
  with self.accounts:self.accounts.execute('INSERT INTO audit VALUES(?,?)',(stamp(),event))
 def auto(self):
  time.sleep(STARTUP_BACKUP_GRACE)
  while True:
   try:
    self.backup('auto')
    self.lastError=''
   except Exception as e:self.lastError=str(e)[:200]
   time.sleep(self.cfg['interval']*60)
 def snapshot_marker(self):
  with self.mutations:
   s=self.plans.live
   return (s['sid'],s.get('lifecycle',{}).get('phase','idle')=='idle',self.file_generation)
 @contextmanager
 def exclusive_files(self):
  # Never leave a destructive admin request waiting after the caller times out.
  if not self.library.acquire(blocking=False):
   raise RuntimeError('正在备份或维护档案，请稍后重试')
  try:yield
  finally:self.library.release()
 def backup(self,prefix):
  if prefix=='auto':
   with self.exclusive_files():return self._backup(prefix)
  return self._backup(prefix)
 def _backup(self,prefix):
  file=self.dest/(prefix+'-'+stamp().replace(':','').replace(' ','-')+'-'+unique()[:6]+'.sqlite')
  tmp=file.with_suffix('.part')
  try:
   if prefix=='auto' and self._catalog:
    # Do not share a SQLite connection with concurrent status queries.
    uri=Path(self._catalog).resolve().as_uri()+'?mode=ro'
    with closing(sqlite3.connect(uri,uri=True)) as snapshot:
     snapshot.execute('PRAGMA query_only=ON')
     session_backup.create_backup(snapshot,self.folder,tmp,marker=self.snapshot_marker)
   else:
    with self.lock:session_backup.create_backup(self.db,self.folder,tmp)
   os.replace(tmp,file)
  finally:tmp.unlink(missing_ok=True)
  with self.lock:
   retention=self.cfg['retention']
   self.audit('已备份 '+file.name)
  if prefix=='auto':
   previous=sorted((f for f in self.dest.glob('auto-*.sqlite') if f!=file),reverse=True)
   for f in previous[retention-1:]:f.unlink(missing_ok=True)
  return file.name
 def identity(self,key,ip,*,browser=False):
  with self.lock:
   if browser:
    prefix='control:' if browser=='control' else 'board:'
    row=self.accounts.execute("SELECT id,person,terminal,role FROM users WHERE hash=? AND until>?",(sha(prefix+key),time.time())).fetchone()
    if row and (row[3] in ('lead','operator'))!=(browser=='control'):raise PermissionError('会话角色不匹配')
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
   viewer=browser!='control' if browser else bool(d.get('board'))
   if not item or item[0]<now or viewer!=(item[2]=='viewer'):
    self.failures[ip]=recent+[now];raise PermissionError('注册码无效、已使用或角色不匹配')
   _,person,role=self.invites.pop(code);terminal=str(d.get('terminal','')).strip()[:50] or ('临时浏览器' if browser else '未命名终端')
   ident=unique()
   if browser:
    reference=secrets.token_urlsafe(32)
    digest=sha(('control:' if browser=='control' else 'board:')+reference)
   else:
    secret=secrets.token_urlsafe(42)
    digest=sha(secret)
   with self.accounts:self.accounts.execute('INSERT INTO users VALUES(?,?,?,?,?,?)',(ident,person,terminal,role,digest,int(now+28800) if browser else 0))
   self.audit('注册 '+person+' · '+terminal+' · '+role)
   if browser:return dict(reference=reference)
   return dict(secret=secret,person=person,terminal=terminal,role=role)
 def public(self,query,run):
  with self.lock:
   generation=self.generation
   def same():
    return self.hall and generation==self.generation and query.get('run')==run+'-'+str(generation) and query.get('since')==str(self.plans.live['rev'])
   if same():self.lock.wait_for(lambda:not same(),timeout=2)
   if not self.hall:raise PermissionError('免配对大厅已关闭')
   if same():return dict(same=True,epoch=time.time(),run=query['run'],rev=self.plans.live['rev'],pollWait=2)
   return dict(access.projection(self.plans.live,run,self.alias,self.generation),pollWait=2)
 def revoke(self,ident):
  with self.lock:
   with self.accounts:self.accounts.execute('DELETE FROM users WHERE id=?',(ident,))
   self.webprefs.pop(ident,None);self.clients.pop(ident,None)
   for k,v in list(self.boards.items()):
    if v['owner']==ident:self.boards.pop(k)
   self.lock.notify_all()
   self.audit('已注销终端 '+ident)
 def _refresh_addresses(self):
  # Name resolution can block for seconds. Never hold the state lock across
  # it, or start one resolver per manager poll when the network is down.
  try:
   ips=tuple(address())
   with self.lock:self._addresses=ips
  finally:
   with self.lock:
    self._address_due=time.monotonic()+ADDRESS_REFRESH_SECONDS
    self._refreshing=False
 def manage(self,d):
  # The cache is for display only. Validate a requested binding against a
  # fresh interface list outside the critical section.
  op=d.get('op','summary')
  valid_addresses=address() if op=='configure' else ()
  # Only destructive maintenance can invalidate captured file paths.
  destructive=op in ('restore','session-delete','session-clear')
  read_only=op in ('summary','preview','issue','revoke','hall','configure','backup-policy',
                  'inspectPlan','session-list','session-open','session-frame')
  with (self.exclusive_files() if destructive else nullcontext()), (nullcontext() if read_only else self.mutations), self.lock:
   if op in ('session-save','session-import','session-recover'):self.file_generation+=1
   extra={}
   if op=='session-transition':
    current=self.plans.live
    action=d.get('action')
    if action not in ('pause','resume','finish','abort') or d.get('sid')!=current['sid'] or d.get('rev')!=current['rev']:
     raise ValueError('现场已更新，请重新核对')
    if not isinstance(d.get('reason'),str) or not d['reason'].strip():raise ValueError('请填写管理员操作原因')
    self.plans.apply(dict(op=action,reason=d['reason'],kind='live',sid=d['sid'],rev=d['rev'],run='admin',request=d.get('request','')),'中心管理','admin','admin')
    self.lock.notify_all();self.audit('管理员应急操作 · '+action)
    op='summary'
   if isinstance(op,str) and op.startswith('session-'):return self.sessions.execute(d)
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
    if d.get('rev',item['rev'])!=item['rev']:raise ValueError('场次已变化，请刷新')
    self.plans.apply(dict(op=d['action'],sid=d['sid'],rev=d['rev'],kind=item['kind'],run='admin',request=d['request']),'中心管理','admin','admin')
    self.lock.notify_all();self.audit('测试场次管理 '+d['action'])
   elif op=='issue':
    person=str(d['person']).strip()[:50];role=d['role']
    if role not in ('viewer','lead','operator') or not person:raise ValueError('请填写姓名或岗位及角色')
    code=secrets.token_urlsafe(15)
    self.invites={k:v for k,v in self.invites.items() if v[0]>time.time()}
    self.invites[sha(code)]=(time.time()+900,person,role);extra['code']=code;self.audit('签发注册码 '+person+' · '+role)
   elif op=='revoke':
    self.revoke(d['id'])
   elif op=='hall':
    if type(d.get('enabled'))!=bool or type(d.get('alias',False))!=bool:raise ValueError('请检查大厅访问设置')
    self.hall=d['enabled'];self.alias=self.hall and d.get('alias',False)
    self.generation+=1;self.lock.notify_all()
    self.audit(('已开启免配对大厅'+(' · 公开简称' if self.alias else ' · 仅编号')) if self.hall else '已关闭免配对大厅')
   elif op=='preview':
    extra['preview']=access.projection(self.plans.live,'preview',d.get('alias') is True,0)['plan']['tasks']
   elif op=='backup-policy':
    interval=int(d['interval']);retention=int(d['retention'])
    if not 1<=interval<=1440 or not 2<=retention<=365:raise ValueError('检查地址、端口或备份设置')
    settings=dict(self.cfg,interval=interval,retention=retention)
    atom(self.config,settings);self.cfg=settings
    self.audit('备份策略已保存')
   elif op=='configure':
    port=int(d['port']);interval=int(d['interval']);retention=int(d['retention']);bind=d['bind']
    if not 1024<=port<=65535 or not 1<=interval<=1440 or not 2<=retention<=365 or bind not in ['0.0.0.0','127.0.0.1',*valid_addresses]:raise ValueError('检查地址、端口或备份设置')
    settings=dict(port=port,bind=bind,interval=interval,retention=retention,**access.merge_network(self.cfg,d))
    network_changed=access.exposure(settings)!=access.exposure(self.cfg)
    changed=settings!=self.cfg
    if changed:
     atom(self.config,settings);self.cfg=settings
     if network_changed:
      self.hall=False;self.alias=False;self.generation+=1;self.lock.notify_all()
     if access.exposure(settings)==access.exposure(self.publication.cfg):
      # A new preferred URL must not withdraw an active discovery record.
      self.publication.cfg.update(mode=settings['mode'], domain=settings['domain'],
                                  accessModes=settings['accessModes'], mdns=settings['mdns'],
                                  label=settings['label'], domains=settings['domains'])
      self.publication.host=access.name(settings)
     self.audit('已保存网络设置，重启生效' if network_changed else '已更新中心设置')
    extra['changed']=changed
   elif op=='backup':extra['created']=self.backup('manual')
   elif op=='restore':
    path=next((f for f in self.dest.glob('*.sqlite') if f.name==d['file'] and not f.is_symlink()),None)
    if not path:raise ValueError('备份文件不存在')
    self.backup('before-restore')
    old=self.plans.live['rev']
    s=session_backup.restore_backup(self.db,self.folder,path,self.plans.verify)
    s['rev']=max(s['rev'],old)+1
    s['updated']=stamp()
    with self.db:self.plans.store(s)
    self.plans.live=s;self.plans.counter+=1
    self.sessions.previews.clear();self.sessions.index_cache.clear()
    self.boards.clear();self.lock.notify_all();self.audit('恢复中心测试库 '+path.name)
   elif op!='summary':raise ValueError('未知管理命令')
   if not self._refreshing and time.monotonic()>=self._address_due:
    self._refreshing=True
    threading.Thread(target=self._refresh_addresses,daemon=True,name='pulse-addresses').start()
   terms=[]
   for ident,person,terminal,role,end in self.accounts.execute('SELECT id,person,terminal,role,until FROM users WHERE until=0 OR until>?',(time.time(),)):
    terms.append(dict(id=ident,person=person,terminal=terminal,role=role,online=time.monotonic()-self.clients.get(ident,-100000)<16,temp=bool(end),lastSeen=int(time.monotonic()-self.clients[ident]) if ident in self.clients else None,screens=[dict(rev=v['rev'],visible=v['visible'],page=v['page']) for v in self.boards.values() if v.get('owner')==ident and time.monotonic()-v['when']<6]))
   p=self.plans.live['plan']
   endpoint=self.publication.describe()
   endpoint['certificateMatch']=endpoint['url'][8:].split(':')[0].lower() in self.certNames
   for entry in endpoint['entries']:
    entry['certificateMatch']=entry['name'].lower() in self.certNames
   pending=access.exposure(self.cfg)!=access.exposure(self.publication.cfg)
   extra.update(endpoint=endpoint,hall=self.hall,alias=self.alias,pending=pending,
                scene=dict(title=p['title'],total=len(p['tasks']),running=sum(t['status']==1 for t in p['tasks'])))
   backups=[]
   for f in self.dest.glob('*.sqlite'):
    try:backups.append((f.stat().st_mtime,f.name))
    except FileNotFoundError:pass
   return dict(**extra,version='0.7.2',boot=self.boot,addresses=list(self._addresses),pin=self.pin,config=self.cfg,port=self.port,bind=self.bind,rev=self.plans.live['rev'],users=terms,plans=self.plans.index(),backupError=self.lastError,backups=[name for _,name in sorted(backups,reverse=True)],events=[dict(at=r[0],actor=r[1],rev=r[2],text=json.loads(r[3])['text']) for r in self.db.execute('SELECT at,actor,rev,detail FROM events ORDER BY id DESC LIMIT 80')],audit=self.accounts.execute('SELECT at,event FROM audit ORDER BY rowid DESC LIMIT 30').fetchall())
