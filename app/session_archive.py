"""List, import, review and retire independent test databases.

The active session writer lives in session_store. This module never writes an
active session. Imported copies are rebuilt after validating every frame.
"""
import base64, contextlib, tempfile, hashlib, json, os, re, secrets, sqlite3, time
from pathlib import Path

FORMAT='ait-pulse-session'; VERSION=1; MAX_FILE=32*1024*1024; MAX_JSON=6*1024*1024
ID=re.compile(r'^[0-9a-f]{32}$')
RECOVERY=re.compile(r'^session-delete-([0-9a-f]{32})-[0-9a-f]{8}\.sqlite$')
def encode(x): return json.dumps(x,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode('utf8')
def sha(x): return hashlib.sha256(x).hexdigest()
def sha_file(path):
 value=hashlib.sha256()
 with path.open('rb') as stream:
  for block in iter(lambda:stream.read(1024*1024),b''):value.update(block)
 return value.hexdigest()

def session_filename(ident):
 # Construct one fixed-width basename from a numeric ID. Never join an API
 # parameter as a relative path, including on case-insensitive filesystems.
 if not isinstance(ident,str) or not ID.fullmatch(ident):raise ValueError('归档标识无效')
 return f"{int(ident,16):032x}.sqlite"


class SessionArchive:
 def __init__(self,folder,plans,backup,audit,backups):
  self.folder=Path(folder)/'sessions';self.folder.mkdir(parents=True,exist_ok=True)
  self.imported=Path(folder)/'imported';self.imported.mkdir(parents=True,exist_ok=True)
  self.plans=plans;self.db=plans.db;self.backup=backup;self.audit=audit;self.backups=Path(backups)/'session-recovery'
  self.backups.mkdir(parents=True,exist_ok=True)
  if any(p.is_symlink() for p in (self.folder,self.imported,self.backups)):
   raise ValueError('测试档案目录无效')
  self.previews={};self.index_cache={}
 def path(self,ident):
  name=session_filename(ident)
  for directory in (self.folder,self.imported):
   p=directory/name
   if directory.is_symlink() or p.is_symlink():raise ValueError('归档文件无效')
   if p.exists():return p
  return p
 def _paths(self):
  for directory in (self.folder,self.imported):
   yield from directory.glob('*.sqlite')
 def _protected(self,ident):
  # The session currently displayed by command and boards must survive clear.
  return ident==getattr(self.plans,'live',{}).get('sid')
 def _read_any(self,path,index=None,verify_all=False):
  if path.is_symlink() or not path.is_file() or path.stat().st_size>MAX_FILE:
   raise ValueError('档案文件无效或过大')
  with path.open('rb') as f: header=f.read(16)
  if header!=b'SQLite format 3\x00':raise ValueError('请选择有效的单场 SQLite 归档')
  mode='?mode=ro' if path.parent==self.folder else '?mode=ro&immutable=1'
  try:
   with contextlib.closing(sqlite3.connect(path.resolve().as_uri()+mode,uri=True)) as db:
    version=db.execute('PRAGMA user_version').fetchone()[0]
  except sqlite3.DatabaseError as e:raise ValueError('归档 SQLite 文件无效') from e
  if version==1:
   meta,snapshot=self.read_path(path)
   return dict(identity=meta['sha256'],sid=snapshot['sid'],snapshot=snapshot,frames=[],created=meta['created'],origin=meta['origin'],version=1)
  if version==2:
   import session_store
   data=session_store.read_session(path,index,verify_all=verify_all)
   data['version']=2
   return data
  raise ValueError('归档版本不受支持')
 def snapshot(self,raw):
  if not isinstance(raw,dict) or not isinstance(raw.get('plan'),dict):raise ValueError('测试快照无效')
  plan=self.plans.verify(raw['plan'])
  if type(raw.get('rev'))!=int or raw['rev']<0 or not isinstance(raw.get('sid'),str) or len(raw['sid'])>96:raise ValueError('测试标识或版本无效')
  if raw.get('kind') not in ('old','archived','trash','live','review'):raise ValueError('测试类型无效')
  clocks=raw.get('clocks',{});clocks=clocks if isinstance(clocks,dict) else {}
  # Preserve removed tasks for later review, while omitting endpoint identity,
  # access, local display settings and operator credentials.
  from plans import validate_removed
  removed=validate_removed(raw.get('removed',[]),plan,self.plans.verify)
  result=dict(sid=raw['sid'],kind=raw['kind'],rev=raw['rev'],updated=str(raw.get('updated',''))[:40],plan=plan,
              removed=removed,clocks={k:clocks.get(k) for k in ('device','elapsed')})
  lifecycle=raw.get('lifecycle')
  if isinstance(lifecycle,dict):
   result['lifecycle']={k:str(lifecycle.get(k) or '')[:500] for k in ('phase','startedAt','endedAt','reason')}
  return result
 def source(self,ident):
  if not isinstance(ident,str):raise ValueError('历史来源无效')
  if ident.startswith('shelf:') and ID.fullmatch(ident[6:]):
   row=self.db.execute("SELECT kind,payload FROM shelf WHERE sid=? AND kind IN ('old','archived')",(ident[6:],)).fetchone()
   if not row:raise ValueError('历史场次不存在')
   kind,payload=row
  elif ident.startswith('revision:') and re.fullmatch(r'\d{1,12}',ident[9:]):
   row=self.db.execute('SELECT payload FROM archives WHERE rev=?',(int(ident[9:]),)).fetchone()
   if not row:raise ValueError('历史修订不存在')
   kind,payload='revision',row[0]
  else:raise ValueError('历史来源无效')
  return kind,payload,self.snapshot(json.loads(payload))
 def item(self,ident,snap,source,kind,size=0):
  p=snap['plan'];return dict(id=ident,name=' · '.join(str(p.get(k,'')) for k in ('day','model','place')),day=p.get('day',''),source=source,kind=kind,count=len(p['tasks']),rev=snap['rev'],bytes=size,readonly=True,archived=True)
 def sources(self):
  out=[]
  for sid,kind,payload in self.db.execute("SELECT sid,kind,payload FROM shelf WHERE kind IN ('old','archived') ORDER BY rowid DESC"):
   try:out.append(self.item('shelf:'+sid,self.snapshot(json.loads(payload)),'online',kind))
   except (ValueError,KeyError,TypeError,IndexError,json.JSONDecodeError):continue
  for rev,payload in self.db.execute('SELECT rev,payload FROM archives ORDER BY rev DESC'):
   try:out.append(self.item('revision:'+str(rev),self.snapshot(json.loads(payload)),'online','revision'))
   except (ValueError,KeyError,TypeError,IndexError,json.JSONDecodeError):continue
  return out
 def create(self,snapshot,origin,directory=None):
  raw=encode(self.snapshot(snapshot))
  if len(raw)>MAX_JSON:raise ValueError('测试数据超过单场归档容量')
  ident=secrets.token_hex(16);directory=directory or (self.imported if origin=='import' else self.folder)
  path=directory/(ident+'.sqlite');tmp=directory/(ident+'.part')
  db=sqlite3.connect(tmp)
  try:
   db.execute('PRAGMA user_version=1')
   db.execute('CREATE TABLE manifest(key TEXT PRIMARY KEY,value TEXT NOT NULL)')
   db.execute('CREATE TABLE snapshot(id INTEGER PRIMARY KEY CHECK(id=1),payload TEXT NOT NULL)')
   db.executemany('INSERT INTO manifest VALUES(?,?)',[('format',FORMAT),('version',str(VERSION)),('sha256',sha(raw)),('session_id',ident),('created',str(int(time.time()))),('origin',origin)])
   db.execute('INSERT INTO snapshot VALUES(1,?)',(raw.decode('utf8'),));db.commit()
   if db.execute('PRAGMA integrity_check').fetchone()[0]!='ok':raise ValueError('归档校验失败')
  except Exception:
   db.close();tmp.unlink(missing_ok=True);raise
  db.close()
  if tmp.stat().st_size>MAX_FILE:
   tmp.unlink(missing_ok=True);raise ValueError('测试数据超过单场归档容量')
  os.replace(tmp,path);return ident
 def read_path(self,path):
  if path.is_symlink() or not path.is_file() or path.stat().st_size>MAX_FILE:raise ValueError('归档文件无效或过大')
  db=sqlite3.connect(path.resolve().as_uri()+'?mode=ro&immutable=1',uri=True)
  # Imported archives are untrusted. Bound work before consulting the schema.
  stop=time.monotonic()+1.5
  db.set_progress_handler(lambda: int(time.monotonic()>stop),10000)
  db.setlimit(sqlite3.SQLITE_LIMIT_LENGTH,MAX_FILE)
  db.setlimit(sqlite3.SQLITE_LIMIT_COLUMN,32)
  try:
   db.execute('PRAGMA query_only=ON');db.execute('PRAGMA trusted_schema=OFF')
   rows=db.execute("SELECT type,name,sql FROM sqlite_master LIMIT 4").fetchall()
   if len(rows)!=3 or any(t=='table' and not sql.upper().startswith('CREATE TABLE ') for t,_,sql in rows):raise ValueError('归档格式无效')
   tables={(t,n) for t,n,_ in rows if t!='index'}
   if tables!={('table','manifest'),('table','snapshot')} or db.execute('PRAGMA user_version').fetchone()[0]!=VERSION:raise ValueError('归档格式无效')
   if db.execute('PRAGMA integrity_check').fetchone()[0]!='ok':raise ValueError('归档校验失败')
   entries=db.execute('SELECT key,value FROM manifest LIMIT 7').fetchall()
   if len(entries)!=6 or any(not isinstance(k,str) or not isinstance(v,str) or len(v)>256 for k,v in entries):raise ValueError('归档格式无效')
   meta=dict(entries)
   if set(meta)!={'format','version','session_id','created','origin','sha256'}:raise ValueError('归档格式无效')
   if meta.get('format')!=FORMAT or meta.get('version')!=str(VERSION):raise ValueError('归档版本不受支持')
   rows=db.execute('SELECT payload FROM snapshot WHERE id IS NOT NULL LIMIT 2').fetchall()
   if len(rows)!=1 or not isinstance(rows[0][0],str):raise ValueError('归档内容无效')
   raw=rows[0][0].encode('utf8')
   if len(raw)>MAX_JSON or sha(raw)!=meta.get('sha256'):raise ValueError('归档内容校验失败')
   return meta,self.snapshot(json.loads(raw))
  except (sqlite3.DatabaseError,RecursionError,TypeError,IndexError,KeyError,AttributeError) as e:raise ValueError('归档 SQLite 文件无效') from e
  finally:db.close()
 def read(self,ident):
  path=self.path(ident)
  if not path.exists():raise ValueError('归档不存在')
  data=self._read_any(path)
  if data['version']==1 and path.parent==self.folder:
   with contextlib.closing(sqlite3.connect(path.resolve().as_uri()+'?mode=ro&immutable=1',uri=True)) as db:
    original=dict(db.execute('SELECT key,value FROM manifest')).get('session_id')
   if original!=ident:raise ValueError('归档标识不匹配')
  return path,data,data['snapshot']
 def sessions(self):
  # Avoid revalidating every archive while holding the center lock on each
  # list refresh. Open, export and deletion always consult the actual file.
  out=[];cache={}
  for path in self._paths():
   try:
    if path.is_symlink():continue
    stat=path.stat();ident=path.stem
    if not ID.fullmatch(ident):continue
    key=(str(path.parent),ident,stat.st_size,stat.st_mtime_ns,stat.st_ino)
    item=self.index_cache.get(key)
    if item is None:
     data=self._read_any(path);s=data['snapshot'];phase=s.get('lifecycle',{}).get('phase','ended' if s.get('kind')!='live' else 'running')
     if path.parent==self.folder and self._protected(ident) and phase not in ('ended','aborted'):continue
     created=str(data.get('created') or int(stat.st_mtime));source='import' if path.parent==self.imported else data.get('origin','session')
     item=dict(self.item(ident,s,source,s.get('kind','archived'),stat.st_size),created=created,phase=phase,
               identity=data['identity'],format=data['version'],frames=len(data.get('frames',[])))
    item=dict(item,protected=self._protected(ident))
    if path.parent==self.folder and item['protected'] and item.get('phase') not in ('ended','aborted'):continue
    cache[key]=item;out.append(item)
   except (ValueError,OSError,KeyError,TypeError,IndexError,json.JSONDecodeError):
    if ID.fullmatch(path.stem) and not path.is_symlink() and not self._protected(path.stem):
     try:size=path.stat().st_size
     except OSError:continue
     out.append(dict(id=path.stem,name='损坏或不支持的归档',day='',source='file',kind='invalid',count=0,rev=0,bytes=size,readonly=True,archived=True,invalid=True,protected=False))
  self.index_cache=cache
  return sorted(out,key=lambda x:(x.get('created',''),x['id']),reverse=True)
 def trash(self):
  out=[]
  for path in self.backups.glob('session-delete-*.sqlite'):
   if path.is_symlink() or not RECOVERY.fullmatch(path.name):continue
   try:
    data=self._read_any(path);snap=data['snapshot'];item=self.item(path.name,snap,'trash',snap.get('kind','archived'),path.stat().st_size)
    item['originalId']=RECOVERY.fullmatch(path.name).group(1);out.append(item)
   except (ValueError,OSError,KeyError,TypeError,IndexError,json.JSONDecodeError):continue
  return out
 def list(self):
  sessions=self.sessions();trash=self.trash()
  return dict(ok=True,sessions=sessions,sources=self.sources(),trash=trash,
              storage=dict(bytes=sum(x['bytes'] for x in sessions),count=len(sessions),trashBytes=sum(x['bytes'] for x in trash)))
 def save_source(self,source_id):
  _,_,s=self.source(source_id)
  ident=s['sid']
  path=self.folder/session_filename(ident) if ID.fullmatch(ident) else None
  if path is not None and path.is_file():
   data=self._read_any(path)
   if data['sid']!=ident:raise ValueError('独立场次标识与历史记录不符')
   return ident
  ident=self.create(s,source_id);self.audit('已保存单场归档 '+ident)
  return ident
 def save(self,d):
  ident=self.save_source(d.get('sourceId'))
  return dict(ok=True,id=ident,sessions=self.sessions(),sources=self.sources())
 def open(self,d):
  ident=d.get('id')
  if ident=='live':
   ident=getattr(self.plans,'live',{}).get('sid')
   if not ID.fullmatch(ident):raise ValueError('当前现场没有独立档案')
  _,data,s=self.read(ident)
  phase=s.get('lifecycle',{}).get('phase','ended' if s.get('kind')!='live' else 'running')
  if self._protected(ident) and phase not in ('ended','aborted'):raise ValueError('测试仍在进行，请结束后回访')
  return dict(ok=True,readonly=True,snapshot=s,frames=data.get('frames',[]),origin=data.get('origin',''),created=data.get('created',''))
 def frame(self,d):
  ident=d.get('id');index=d.get('index')
  if type(index)!=int or index<0:raise ValueError('回访帧编号无效')
  if ident=='live':ident=getattr(self.plans,'live',{}).get('sid')
  if self._protected(ident):
   current=getattr(self.plans,'live',{}).get('lifecycle',{}).get('phase')
   if current not in ('ended','aborted'):raise ValueError('测试仍在进行，请结束后回访')
  path=self.path(ident);data=self._read_any(path,index=index)
  if data['version']==1:raise ValueError('旧档案没有历史帧')
  return dict(ok=True,readonly=True,snapshot=data['snapshot'],index=index)
 def export(self,d):
  ident=d.get('id');source_id=d.get('sourceId')
  if ident=='live':
   live=getattr(self.plans,'live',{});phase=live.get('lifecycle',{}).get('phase')
   if phase in (None,'idle','draft'):raise ValueError('当前现场尚无可导出的测试')
   ident=live.get('sid')
  if ident:
   path,_,snap=self.read(ident)
   if path.parent==self.folder and self._protected(ident) and snap.get('lifecycle',{}).get('phase') in ('idle',None):
    raise ValueError('当前现场尚无可导出的测试')
  else:
   _,_,s=self.source(source_id);ident=s['sid']
   path=self.folder/session_filename(ident) if ID.fullmatch(ident) else None
   if path is None or not path.is_file():
    # A legacy online source has no independent database. Build a temporary
    # compatible file and discard it after the download has been assembled.
    with tempfile.TemporaryDirectory(dir=self.backups) as scratch:
     generated=self.create(s,source_id,Path(scratch))
     content=(Path(scratch)/(generated+'.sqlite')).read_bytes()
    return dict(ok=True,filename='AIT-Pulse-session-'+generated+'.sqlite',base64=base64.b64encode(content).decode('ascii'),sha256=sha(content))
  data=self._read_any(path)
  if data['version']==2:
   import session_store
   tmp=self.backups/(secrets.token_hex(16)+'.part')
   try:
    session_store.copy_session(path,tmp,self.plans.verify)
    if tmp.stat().st_size>MAX_FILE:raise ValueError('单场档案超过导出容量')
    content=tmp.read_bytes()
   finally:tmp.unlink(missing_ok=True)
  else:content=path.read_bytes()
  return dict(ok=True,filename='AIT-Pulse-session-'+ident+'.sqlite',base64=base64.b64encode(content).decode('ascii'),sha256=sha(content))
 def import_file(self,d):
  value=d.get('base64')
  if not isinstance(value,str) or len(value)>MAX_FILE*4//3+8:raise ValueError('导入文件过大')
  try:content=base64.b64decode(value,validate=True)
  except (ValueError,base64.binascii.Error) as e:raise ValueError('归档编码无效') from e
  if len(content)>MAX_FILE or not content.startswith(b'SQLite format 3\x00'):raise ValueError('请选择有效的单场 SQLite 归档')
  tmp=self.imported/(secrets.token_hex(16)+'.part')
  try:
   tmp.write_bytes(content);data=self._read_any(tmp,verify_all=True)
   if not ID.fullmatch(data['sid']):raise ValueError('归档标识无效')
   for item in self.sessions():
    if not item.get('invalid') and item.get('identity')==data['identity'] and item.get('format')==data['version']:
     return dict(duplicate=True,id=item['id'],readonly=True,**self.list())
   if data['version']==1:ident=self.create(data['snapshot'],'import')
   else:
    import session_store
    ident=secrets.token_hex(16);target=self.imported/(ident+'.sqlite')
    build=self.imported/(ident+'.part')
    try:
     session_store.copy_session(tmp,build,self.plans.verify)
     if build.stat().st_size>MAX_FILE:raise ValueError('单场档案超过导入容量')
     os.replace(build,target)
    finally:build.unlink(missing_ok=True)
  finally:tmp.unlink(missing_ok=True)
  self.audit('已导入只读回访 '+ident)
  return dict(duplicate=False,id=ident,readonly=True,**self.list())
 def targets(self,action,ids):
  if action not in ('delete-session','clear-sessions','delete-source','clear-sources'):raise ValueError('维护范围无效')
  session=action in ('delete-session','clear-sessions')
  available=self.sessions() if session else self.sources();by_id={x['id']:x for x in available}
  if action.startswith('clear-'):chosen=[x for x,item in by_id.items() if not item.get('protected')]
  else:
   if not isinstance(ids,list) or not ids or len(ids)>1000 or len(set(ids))!=len(ids):raise ValueError('请选择要删除的归档')
   chosen=ids
  if not chosen or any(x not in by_id or by_id[x].get('protected') for x in chosen):raise ValueError('维护范围已变化或正在使用，请重新预览')
  return [by_id[x] for x in chosen]
 def fingerprint(self,action,items):
  session=action in ('delete-session','clear-sessions');records=[]
  for item in items:
   ident=item['id']
   if session:
    path=self.path(ident);records.append((ident,sha_file(path)))
   else:
    _,payload,_=self.source(ident);records.append((ident,sha(payload.encode('utf8'))))
  return sha(encode(records))
 def preview(self,d):
  action=d.get('action');items=self.targets(action,d.get('ids'))
  token=secrets.token_urlsafe(24);expires_at=time.time()+90
  self.previews={k:v for k,v in self.previews.items() if v['expires_at']>time.time()}
  self.previews[token]=dict(action=action,ids=[x['id'] for x in items],fingerprint=self.fingerprint(action,items),expires_at=expires_at)
  return dict(ok=True,token=token,expires_at=int(expires_at),count=len(items),bytes=sum(x['bytes'] for x in items),items=items,action=action)
 def delete(self,d,clear=False):
  token=d.get('token');saved=self.previews.pop(token,None) if isinstance(token,str) else None
  if not saved or saved['expires_at']<time.time():raise ValueError('操作预览已过期，请重新预览')
  action=saved['action']
  if clear!=action.startswith('clear-'):raise ValueError('操作范围不匹配')
  items=self.targets(action,saved['ids'])
  if [x['id'] for x in items]!=saved['ids'] or self.fingerprint(action,items)!=saved['fingerprint']:raise ValueError('归档数据已变化，请重新预览')
  backups=[]
  if action in ('delete-session','clear-sessions'):
   # Exact files move to a separate recovery folder, away from full DB restore.
   moved=[]
   try:
    for item in items:
     src=self.path(item['id']);dst=self.backups/('session-delete-'+src.stem+'-'+secrets.token_hex(4)+'.sqlite')
     os.replace(src,dst);moved.append((src,dst));backups.append('session-recovery/'+dst.name)
   except OSError:
    for src,dst in reversed(moved):
     if dst.exists() and not src.exists():os.replace(dst,src)
    raise
  else:
   backups.append(self.backup('before-session-delete'))
   with self.db:
    for item in items:
     ident=item['id'];_,payload,_=self.source(ident)
     if ident.startswith('shelf:'):
      row=self.db.execute("DELETE FROM shelf WHERE sid=? AND kind IN ('old','archived') AND payload=?",(ident[6:],payload))
     else:row=self.db.execute('DELETE FROM archives WHERE rev=? AND payload=?',(int(ident[9:]),payload))
     if row.rowcount!=1:raise ValueError('历史数据已变化，请重新预览')
  self.audit(('已清空归档 ' if clear else '已删除归档 ')+str(len(items)))
  return dict(deleted=len(items),backups=backups,**self.list())
 def recover(self,d):
  ident=d.get('id')
  if not isinstance(ident,str) or not RECOVERY.fullmatch(ident):raise ValueError('恢复标识无效')
  # Only restore an entry from this center's recovery directory.
  if self.backups.is_symlink():raise ValueError('测试档案目录无效')
  src=next((p for p in self.backups.iterdir() if p.name==ident),None)
  if src is None or src.is_symlink() or not src.is_file():raise ValueError('回收档案不存在')
  original=RECOVERY.fullmatch(src.name).group(1)
  data=self._read_any(src,verify_all=True)
  if self._protected(original):raise ValueError('该场次正被使用，不能恢复覆盖')
  # An imported file has a distinct local ID. Keep that provenance on restore.
  directory=self.folder if data['version']==2 and data['sid']==original else self.imported
  if self.imported.is_symlink() or directory.is_symlink():raise ValueError('测试档案目录无效')
  dest=directory/session_filename(original)
  if dest.exists() or dest.is_symlink():
   original=secrets.token_hex(16);dest=self.imported/(original+'.sqlite')
  os.replace(src,dest)
  self.audit('已恢复独立档案 '+original)
  return dict(id=original,**self.list())
 def execute(self,d):
  op=d.get('op')
  if op=='session-list':return self.list()
  if op=='session-save':return self.save(d)
  if op=='session-open':return self.open(d)
  if op=='session-frame':return self.frame(d)
  if op=='session-export':return self.export(d)
  if op=='session-import':return self.import_file(d)
  if op=='session-preview':return self.preview(d)
  if op=='session-delete':return self.delete(d)
  if op=='session-clear':return self.delete(d,clear=True)
  if op=='session-recover':return self.recover(d)
  raise ValueError('未知归档命令')
