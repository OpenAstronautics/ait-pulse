"""Transactional session library and multi-operator command log."""
import json,uuid,copy,time,datetime as dt,re,sqlite3,hashlib
import paper,field,session_store
def enc(x):return json.dumps(x,ensure_ascii=False,separators=(',',':'))
def unique():return uuid.uuid4().hex
def title(p):return ' · '.join([p['day'].replace('-','.'),p.get('model') or '型号待确认',p['place'] or '位置待确认'])
def stamp():return dt.datetime.now(paper.BJ).strftime('%Y-%m-%d %H:%M:%S')
def opened(db,default,verify):
 # A single rollback journal transaction spans the catalog and the run file.
 db.execute('PRAGMA journal_mode=DELETE')
 db.executescript("""
 CREATE TABLE IF NOT EXISTS metadata(k TEXT PRIMARY KEY,v TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS shelf(sid TEXT PRIMARY KEY,kind TEXT,payload TEXT);
 CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY AUTOINCREMENT,sid TEXT,actor TEXT,rev INTEGER,before TEXT,after TEXT,undone INT DEFAULT 0);
 CREATE TABLE IF NOT EXISTS requests(actor TEXT,k TEXT,digest TEXT,answer TEXT,PRIMARY KEY(actor,k));
 CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY AUTOINCREMENT,at TEXT,actor TEXT,sid TEXT,rev INT,detail TEXT);
 """)
 r=db.execute('SELECT payload FROM versions ORDER BY rev DESC LIMIT 1').fetchone()
 s=json.loads(r[0]) if r else default()
 verify(s['plan']);s.setdefault('sid',unique());s.setdefault('prefs',default()['prefs']);s['screen'].setdefault('layout','task')
 s['plan'].setdefault('model','');s['kind']='live'
 with db:db.execute('INSERT OR REPLACE INTO versions VALUES(?,?)',(s['rev'],enc(s)))
 return s

def validate_source(ref,s):
 if not isinstance(ref,dict):raise ValueError('来源信息无效')
 ids={t['id'] for t in s['plan']['tasks']}|{r['task']['id'] for r in s['removed']}
 def key(x):
  if not isinstance(x,str) or not re.fullmatch(r'[a-zA-Z0-9_-]{1,96}',x):raise ValueError('来源标识无效')
  return x
 if type(ref.get('rev'))!=int or ref['rev']<0 or not isinstance(ref.get('tasks'),dict):raise ValueError('来源版本无效')
 return dict(workspace=key(ref['workspace']),sid=key(ref['sid']),rev=ref['rev'],tasks={k:key(v) for k,v in ref['tasks'].items() if k in ids})
def validate_removed(items,plan,verify):
 if not isinstance(items,list) or len(items)>500:raise ValueError('回收记录无效')
 seen={r['id'] for r in plan['tasks']}
 for r in items:
  if r['kind'] not in ('archived','trash') or any(type(r[k])!=int or not 0<=r[k]<=500 for k in ('position','index')):raise ValueError('回收记录无效')
  t=r['task']
  if t['id'] in seen:raise ValueError('任务重复')
  seen.add(t['id']);verify(dict(plan,tasks=[t],manual=[t['id']]))
 return items

class Plans:
 def __init__(self,db,default,verify,change):
  self.db=db;self.default=default;self.verify=verify;self.change=change
  self.live=opened(db,default,verify);self.counter=0
  self.recorder=session_store.Recorder(db)
  self.recorder.hydrate(self.live)
  self.clock_value=None
  with db:
   db.execute("INSERT OR IGNORE INTO metadata VALUES('workspace',?)",(unique(),))
 @property
 def workspace(self):
  return self.db.execute("SELECT v FROM metadata WHERE k='workspace'").fetchone()[0]
 def get(self,sid):
  if not sid or sid==self.live['sid']:return self.live
  r=self.db.execute('SELECT payload FROM shelf WHERE sid=?',(sid,)).fetchone()
  if not r:raise ValueError('测试日不存在，请返回现场')
  s=json.loads(r[0]);self.verify(s['plan'])
  s.setdefault('lifecycle',dict(phase='draft' if s['kind']=='draft' else 'legacy'))
  return s
 def store(self,s):
  if s['kind']=='live':
   self.db.execute('INSERT INTO versions VALUES(?,?)',(s['rev'],enc(s)))
   self.db.execute('DELETE FROM versions WHERE rev<?',(s['rev']-30,))
  else:self.db.execute('INSERT OR REPLACE INTO shelf VALUES(?,?,?)',(s['sid'],s['kind'],enc(s)))
 def index(self):
  def info(s):
   p=s['plan']
   return dict(lifecycle=s.get('lifecycle',dict(phase='draft' if s['kind']=='draft' else 'legacy')),teamOptions=p.get('teamOptions',''),defaultTeam=p.get('defaultTeam',''),shift=p.get('shift',''),workspaceName=p.get('workspaceName','默认工作区'),prior=s.get('prior',''),sid=s['sid'],kind=s['kind'],day=p['day'],model=p.get('model',''),place=p['place'],stage=p['stage'],serial=p['serial'],count=len(p['tasks']),left=sum(t['status']!=4 for t in p['tasks']),rev=s['rev'],sample=p['sample'])
  return [info(self.live)]+[info(json.loads(r[0])) for r in self.db.execute('SELECT payload FROM shelf ORDER BY rowid DESC')]
 def apply(self,d,actor,level,run):
  if d.get('run')!=run:raise RuntimeError('服务或连接已变化，请刷新后重试')
  key=d.get('request','');digest=hashlib.sha256(enc(d).encode()).hexdigest()
  if not re.fullmatch('[a-zA-Z0-9_-]{8,90}',key):raise ValueError('操作流水无效')
  cached=self.db.execute('SELECT digest,answer FROM requests WHERE actor=? AND k=?',(actor,key)).fetchone()
  if cached:
   if cached[0]!=digest:raise RuntimeError('重复的操作流水')
   return self.get(cached[1])
  op=d['op'];sid=d.get('sid','');before=self.get(sid)
  if level not in ['lead','operator','admin']:raise PermissionError('只读终端')
  if level=='operator' and op not in ['status','batch','create','edit','move','order','arrange','undo','redo','section','detach','taskMeta','libraryAdd']:
   raise PermissionError('此操作需要总指挥权限')
  if not sid or d.get('kind')!=before['kind']:raise RuntimeError('场次已变化，请重新打开')
  if before['kind'] in ('old','archived','trash') and op not in ('new','import','archive','restore','demo','filePlan','trashPlan','recoverPlan'):raise ValueError('历史场次只读')
  if before['kind']=='draft' and (op in ('status','clock','prefs','sequenceEvent') or (op=='batch' and d['mode']=='status')):raise ValueError('草稿不能改变执行状态或现场校时')
  phase=before.get('lifecycle',{}).get('phase','idle')
  transition=op in ('pause','resume','finish','abort')
  if transition and before['kind']!='live':raise ValueError('仅可操作当前现场')
  if op=='publish' and self.live['lifecycle']['phase'] not in ('idle','ended','aborted'):
   raise ValueError('请先结束或终止当前测试')
  if before['kind']=='live' and phase in ('paused','ended','aborted') and not transition:
   if op not in ('new','import','restore','archive','demo','prefs','screen'):
    raise ValueError('测试已暂停或结束，禁止修改')
  if op in ('filePlan','trashPlan') and before['kind']=='live':raise ValueError('当前现场受保护')
  ids=d.get('ids') or [d.get('id')]
  if not isinstance(ids,list) or len(ids)>500 or len(set(ids))!=len(ids):raise ValueError('选区无效')
  current=before['plan']['tasks'];lookup={r['id']:r for r in current}
  if d.get('rev')!=before['rev']:
   can=op in ['status','batch','edit','move','unlock','delete','create'] and type(d.get('rev'))==int and 0<=d['rev']<before['rev']
   if can and op!='create':
    for ident in ids:
     task=lookup.get(ident)
     if not task or task.get('ver',0)>d['rev']:can=False;break
     if op not in ['status','batch'] and task['group'] and any(o.get('ver',0)>d['rev'] for o in current if o['group']==task['group']):can=False
   if not can:raise RuntimeError('此记录已由其他窗口或指挥更新，未覆盖更改。请核对最新内容。')
  s=copy.deepcopy(before);p=s['plan'];rows=p['tasks'];v=s['screen'];now=stamp()
  track=True;swap=False;prev=before;changed=[]
  with self.recorder.transaction():
   if transition:
    allowed={'pause':('running',),'resume':('paused',),'finish':('running','paused'),'abort':('running','paused')}
    if phase not in allowed[op]:raise ValueError('当前状态不允许此操作')
    reason=d.get('reason','')
    if not isinstance(reason,str) or len(reason)>1000:raise ValueError('说明不能超过 1000 字')
    reason=reason.strip()
    if op=='abort' and not reason:raise ValueError('请填写异常终止原因')
    if op=='finish' and any(t['status']==1 or t.get('sequenceState')=='running' for t in rows):
     raise ValueError('请先处理运行中的任务和程序')
    lc=s['lifecycle']
    at=session_store.now()
    lc.update(phase={'pause':'paused','resume':'running','finish':'ended','abort':'aborted'}[op],reason=reason,changedAt=at)
    if op=='pause':lc['pausedAt']=at
    if op=='resume':lc.pop('pausedAt',None)
    if op in ('finish','abort'):
     lc['endedAt']=at
     lc['closedBy']=actor
     for c in s['clocks'].values():
      if c and c.get('running'):
       c.update(value=self.clock_value(c) if self.clock_value else c['value']+int(max(0,time.time()-c['anchor'])),running=False)
    action={'pause':'暂停测试','resume':'继续测试','finish':'结束测试','abort':'异常终止'}[op]
    track=False
   elif op in ('new','import','restore','demo','archive'):
    s=self.default();s.update(kind='draft',sid=unique(),rev=0,lifecycle=dict(phase='draft'))
    if op=='new':
     if d.get('copy'):
      s['plan']=copy.deepcopy(p)
      for t in s['plan']['tasks']:field.reset_execution(t);t.update(locked=False,ver=0)
      mapping={t['id']:unique() for t in s['plan']['tasks']}
      for t in s['plan']['tasks']:t['id']=mapping[t['id']]
      s['plan']['manual']=[mapping[i] for i in p['manual']]
      s['sourceRef']={'sid':sid,'rev':before['rev'],'workspace':self.workspace,'tasks':{b:a for a,b in mapping.items()}}
     for k in ('workspaceName','defaultTeam','shift','teamOptions'):s['plan'][k]=paper.txt(d.get(k)) or ('默认工作区' if k=='workspaceName' else '')
     for k in ['model','place','day','stage','serial']:s['plan'][k]=paper.txt(d.get(k))
    elif op=='demo':
     s['plan']=self.change(before,dict(op='demo'))[0]['plan']
    elif op=='archive':
     r=self.db.execute('SELECT payload FROM archives WHERE rev=?',(int(d['fromRev']),)).fetchone()
     if not r:raise ValueError('找不到归档')
     x=json.loads(r[0]);s.update(plan=x['plan'],clocks=x['clocks'])
    else:
     s['plan']=self.verify(d['plan'])
     if op=='restore':
      s.update(clocks=self.change(before,dict(op='restore',plan=s['plan'],clocks=d['clocks']))[0]['clocks'])
     if op=='import':
      for t in s['plan']['tasks']:field.reset_execution(t)
    if before['kind']=='draft' and op=='import' and d.get('overwrite'):
     if before.get('removed'):raise ValueError('草稿含归档或回收任务，请另建草稿')
     s.update(sid=sid,rev=before['rev'],log=before['log'])
    if op=='import' and not d.get('sequence') and not d.get('sceneApplied'):
     s['plan']['workspaceName']=p.get('workspaceName','默认工作区')
     if before['kind']=='draft' and d.get('overwrite'):
      for k in ('defaultTeam','teamOptions','shift','serial','stage','sections'):
       if k in p:s['plan'][k]=p[k]
    if op=='restore':
     s['removed']=validate_removed(d.get('removed',[]),s['plan'],self.verify)
     if d.get('sourceRef'):s['sourceRef']=validate_source(d['sourceRef'],s)
    for t in s['plan']['tasks']:t['ver']=s['rev']+1
    if self.live['lifecycle']['phase']=='idle' and not self.live['plan']['tasks'] and op=='demo' and before['kind']=='live':
     s.update(kind='live',sid=sid,rev=before['rev'],prefs=before['prefs'])
    action={'new':'新建测试日','import':'导入工作内容','demo':'载入合成演示','restore':'恢复交接备份','archive':'恢复历史归档'}[op];track=False
   elif op in ('filePlan','trashPlan','recoverPlan'):
    oldkind=before['kind']
    if oldkind=='live':raise ValueError('现场受保护，请先发布另一份计划')
    if op=='recoverPlan':
     if oldkind not in ('archived','trash'):raise ValueError('该计划未归档')
     s['kind']=s.pop('prior','old');action='还原测试日'
    else:
     if oldkind=='trash' or (op=='filePlan' and oldkind=='archived'):raise ValueError('计划已移入该分区')
     if oldkind!='archived':s['prior']=oldkind
     s['kind']='archived' if op=='filePlan' else 'trash'
     action='归档测试日' if op=='filePlan' else '移入回收站'
    track=False
   elif op in ('delete','fileTask','restoreTask'):
    track=False
    if not ids or not all(isinstance(k,str) for k in ids):raise ValueError('请选择任务')
    removed=s.setdefault('removed',[])
    if op=='restoreTask':
     group=[x for x in removed if x['task']['id'] in ids]
     if len(group)!=len(ids):raise ValueError('任务已变更')
     if any(x['task']['source'] in {r['source'] for r in rows} for x in group):raise ValueError('原序号已占用，请先调整冲突任务')
     for x in sorted(group,key=lambda r:r['index']):
      t=x['task'];rows.insert(x['index'],t);p['manual'].insert(x['position'],t['id']);removed.remove(x)
     action='还原任务'
    else:
     chosen=[t for t in rows if t['id'] in ids]
     if len(chosen)!=len(ids) or any(t.get('locked') or t['status'] not in (0,5,6) or t['actual'] or t['done'] for t in chosen):raise ValueError('锁定或已有执行记录的任务须保留')
     if any(t['group'] and any(y['group']==t['group'] and y not in chosen for y in rows) for t in chosen):raise ValueError('请先拆出共享时段或选择全组')
     if len(removed)+len(chosen)>500:raise ValueError('归档与回收记录已满，请另建草稿')
     for t in chosen:removed.append(dict(task=t,index=rows.index(t),position=p['manual'].index(t['id']),kind='trash' if op=='delete' else 'archived'))
     for t in chosen:rows.remove(t);p['manual'].remove(t['id'])
     if v.get('focus') in ids:v.update(focus='',seq=v['seq']+1)
     action='任务移入回收站' if op=='delete' else '归档任务'
    self.db.execute('DELETE FROM history WHERE sid=?',(sid,))
    action+=' · '+str(len(ids))+' 项'
   elif op=='publish':
    if before['kind']!='draft' or d.get('liveRev')!=self.live['rev'] or d.get('liveId')!=self.live['sid']:raise RuntimeError('现场已更新，请再次核对新旧场次')
    if not rows or not p.get('model') or not p.get('place'):raise ValueError('请先补全型号、航天器所在位置和测试内容')
    old=copy.deepcopy(self.live);old['kind']='old'
    if old['lifecycle']['phase'] in session_store.TERMINAL or old['plan']['tasks'] or old.get('removed'):
     self.store(old)
     # The shelf is the sole history projection for a new run. Legacy
     # revisions stay available without duplicating every new session.
    self.db.execute('DELETE FROM shelf WHERE sid=?',(sid,))
    s.update(kind='live',rev=self.live['rev'],prefs=self.live['prefs'],screen={**self.live['screen'],'focus':'','seq':self.live['screen']['seq']+1,'page':0,'layout':'task'})
    for t in rows:t['ver']=s['rev']+1
    self.db.execute('DELETE FROM history WHERE sid=?',(sid,))
    action='开始测试 · '+title(p);track=False;swap=True
   elif op in ['undo','redo']:
    redo=int(op=='redo')
    r=self.db.execute('SELECT id,actor,before,after FROM history WHERE sid=? AND undone=? ORDER BY id '+('ASC' if redo else 'DESC')+' LIMIT 1',(sid,redo)).fetchone()
    if not r:raise ValueError('没有可'+('重做' if redo else '撤销')+'的修改')
    if actor!=r[1]:raise RuntimeError('最近一次操作属于其他指挥，无法直接撤销')
    restored=json.loads(r[3 if redo else 2])
    for k in restored:s[k]=restored[k]
    s['screen']['seq']=v['seq']+1
    self.db.execute('UPDATE history SET undone=? WHERE id=?',(1-redo,r[0]))
    action=('重做' if redo else '撤销')+' · 原操作 '+str(r[0]);track=False
   elif op=='batch':
    if not ids or any(i not in lookup for i in ids):raise ValueError('选择已失效')
    chosen=[t for t in rows if t['id'] in ids];mode=d['mode']
    if mode=='status':
     st=d['status']
     if type(st)!=int or st not in range(len(paper.STATES)):raise ValueError('无效状态')
     if st in (5,6) and any(t['group'] and any(o['group']==t['group'] and o not in chosen for o in rows) for t in chosen):raise ValueError('请先选择整组共享时段')
     for t in chosen:field.schedule_status(t,st,paper.scenario_stamp(p,now))
     v.update(focus='' if p['order']=='running' else ids[0],page=0,seq=v['seq']+1)
     action='设置状态 · '+paper.STATES[st]
    elif mode=='sort':
     if p['order']!='manual':raise ValueError('请先切换到手动排序')
     ordered=[i for i in p['manual'] if i in ids];remaining=[i for i in p['manual'] if i not in ids]
     at=max(0,min(len(remaining),int(d['to'])))
     p['manual']=remaining[:at]+ordered+remaining[at:]
     action='手动调序至第 '+str(at+1)+' 行'
    elif mode in ['shift','align','plan']:
     if mode=='align' and before['kind']!='live':raise ValueError('请先返回现场')
     shared={t['group'] for t in chosen if t['group']}
     if any(t['group'] in shared and t['id'] not in ids for t in rows):raise ValueError('所选包含共享时段，请勾选整组或拆分后再排时')
     if any(t.get('locked') for t in chosen):raise ValueError('包含已锁定时段，整组未更改')
     if mode=='align':
      bj=dt.datetime.fromisoformat(paper.scenario_stamp(p,now));base=bj.hour*60+bj.minute
     elif mode=='plan':base=int(d['start'])
     else:base=0
     earliest=min((t['start'] for t in chosen if t['start'] is not None),default=base)
     cursor=base;groupStarts={}
     for t in sorted(chosen,key=lambda t:(p['manual'].index(t['id']) if p['order']=='manual' else t['source'])):
      if mode=='plan' and not t['minutes']:t['minutes']=d.get('duration')
      if not t['minutes']:raise ValueError('第 '+str(t['source'])+' 项缺时长，请先排入时段')
      if mode=='align':a=base
      elif mode=='shift':
       if t['start'] is None:raise ValueError('包含待排项，请先排入时段')
       a=t['start']+int(d['delta'])
      elif t['start'] is not None:a=t['start']+base-earliest
      else:a=base if d.get('parallel') else cursor
      if t['group']:a=groupStarts.setdefault(t['group'],a)
      if a<0 or a>=1440:raise ValueError('开始超出测试日，整组未更改')
      t['start']=a;field.scheduled(t);cursor=max(cursor,a+t['minutes'])
     action={'align':'对齐到北京时间','shift':'平移时段','plan':'排入时段'}[mode]
    else:raise ValueError('不支持的批量操作')
    action+=' · '+str(len(chosen))+' 项'
   elif op in ('taskMeta','sequenceEvent'):
    t=next((x for x in rows if x['id']==d.get('id')),None)
    if not t:raise ValueError('任务不存在')
    if op=='taskMeta':field.metadata(t,d['changes']);action='修改任务扩展信息'
    else:
     field.sequence_event(t,d['event'],now);action='外部序列事件 · '+t['sequenceState'];track=False
     self.db.execute('DELETE FROM history WHERE sid=?',(sid,))
   elif op=='libraryAdd':
    items=d.get('items',[])
    if not isinstance(items,list) or not 1<=len(items)<=100 or len(rows)+len(items)>500:raise ValueError('项目数量无效')
    source=max([t['source'] for t in rows]+[x['task']['source'] for x in s.get('removed',[])]+[0])
    for item in items:
     item=field.library_item(item)
     source+=1
     t=dict(id=unique(),source=source,name=item['name'],short='',team=item['team'],note=item['note'],minutes=item['minutes'],start=None,group='',status=5,actual='',done='',locked=False,libraryRef=item['id'])
     field.normalize_task(t);rows.append(t);p['manual'].append(t['id'])
    action='从项目库添加 · '+str(len(items))
   elif op in ['info','status','move','edit','order','create','screen','prefs','clock','unlock','detach','delete','arrange','section']:
    s,action=self.change(before,d)
    if op in ('create','edit') and 'taskFields' in d:
     # Apply to the selected task only. Validate before writing a revision or undo entry.
     tasks=s['plan']['tasks']
     edited=tasks[-1] if op=='create' else next(x for x in tasks if x['id']==d['id'])
     field.metadata(edited,d['taskFields'])
    if op=='info':
     for k in ('workspaceName','defaultTeam','shift','teamOptions'):
      if k in d:s['plan'][k]=paper.txt(d[k]) or ('默认工作区' if k=='workspaceName' else '')
     s['plan']['model']=paper.txt(d.get('model',p.get('model')))
     action=title(p)+' → '+title(s['plan'])
    if op in ('screen','prefs','clock'):track=False
   else:raise ValueError('无效操作')
   if op=='create' and s.get('removed'):
    newrow=s['plan']['tasks'][-1];occupied={x['task']['source'] for x in s['removed']}
    while newrow['source'] in occupied:newrow['source']+=1
   self.verify(s['plan'])
   if s['sid']==sid and not swap:
    for r in s['plan']['tasks']:
     old=lookup.get(r['id'])
     if old!=r:
      changed.append(dict(id=r['id'],seq=r['source'],before={k:old.get(k) for k in r if old and r[k]!=old.get(k) and k!='ver'},after={k:r[k] for k in r if (not old or r[k]!=old.get(k)) and k!='ver'}))
      r['ver']=s['rev']+1
    if track:
     keys=['plan']
     self.db.execute('DELETE FROM history WHERE sid=? AND undone=1',(sid,))
     self.db.execute('INSERT INTO history(sid,actor,rev,before,after) VALUES(?,?,?,?,?)',(sid,actor,s['rev']+1,enc({k:before[k] for k in keys}),enc({k:s[k] for k in keys})))
     self.db.execute('DELETE FROM history WHERE sid=? AND id NOT IN (SELECT id FROM history WHERE sid=? ORDER BY id DESC LIMIT 40)',(sid,sid))
   if not track and op in ['delete','fileTask','restoreTask','import','demo','new','restore','archive']:self.db.execute('DELETE FROM history WHERE sid=?',(s['sid'],))
   first=s['kind']=='live' and (swap or (phase=='idle' and bool(s['plan']['tasks'])))
   if first:
    s['lifecycle']=dict(phase='running',startedAt=session_store.now(),startedBy=actor,endedAt=None,reason='',implicit=not swap)
   s['rev']+=1;s['updated']=now
   record=dict(at=now,rev=s['rev'],text=action,actor=actor,sid=s['sid'])
   self.db.execute('INSERT INTO events(at,actor,sid,rev,detail) VALUES(?,?,?,?,?)',(now,actor,s['sid'],s['rev'],enc({**record,'changes':changed})))
   record['changes']=[{k:v for k,v in r.items() if k in ['seq','before','after']} for r in changed[:30]] if op in ('status','batch') else []
   s['log']=([record]+s['log'])[:150]
   if s['kind']=='live' and op not in ('screen','prefs'):
    self.recorder.record(s,actor,action,first=first)
   self.store(s)
   self.db.execute('INSERT INTO requests VALUES(?,?,?,?)',(actor,key,digest,s['sid']))
  if s['kind']=='live':self.live=s
  self.counter+=1
  return s
