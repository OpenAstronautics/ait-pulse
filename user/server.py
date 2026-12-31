"""AIT Pulse. Single-host, offline, transactional day board."""
import sys,os
def startup_stage(name):
 if __name__=='__main__' and '--desktop' in sys.argv and os.environ.get('PULSE_HOST_PROGRESS')=='1':
  print('PULSE-STAGE '+name,flush=True)
startup_stage('interpreter')
import json,sqlite3,threading,time,secrets,datetime as dt,uuid,urllib.parse as url,urllib.request as net,argparse,re,copy,mimetypes
from pathlib import Path
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from contextlib import nullcontext
BASE=Path(__file__).resolve().parent
sys.path.insert(0,str(BASE))
import paper,center,http.client,field,siteclock,clockrun
from bridge import Bridge
from plans import Plans
import session_store
from paper import SECTIONS,STATES,team_options,fresh,txt
startup_stage('imports')
args=argparse.ArgumentParser()
args.add_argument('--data',type=Path,default=Path(os.environ.get('LOCALAPPDATA',str(Path.home())))/'AIT-Pulse'/'v2')
args.add_argument('--no-open',action='store_true')
args.add_argument('--port',type=int,default=18765)
args.add_argument('--demo',action='store_true')
args.add_argument('--desktop',action='store_true')
args.add_argument('--center',action='store_true')
args.add_argument('--user-center',action='store_true')
args.add_argument('--managed',action='store_true')
args.add_argument('--role',default='control',choices=['control','manager','standalone'])
cfg=args.parse_args()
if cfg.user_center:
 if cfg.desktop or not cfg.center or cfg.role!='control':args.error('invalid user center mode')
 cfg.data=Path(os.environ['LOCALAPPDATA'])/'AIT-Pulse'/'UserServer'
 cfg.data.mkdir(exist_ok=True,parents=True)
 import msvcrt
 # Lock the data directory before opening SQLite or creating a certificate, including across logon sessions.
 guard=(cfg.data/'center.lock').open('a+b')
 guard.seek(0)
 try:msvcrt.locking(guard.fileno(),msvcrt.LK_NBLCK,1)
 except OSError:sys.exit(0)
 (cfg.data/'manager.json').unlink(missing_ok=True)
if cfg.role!='control':cfg.data=cfg.data.parent/cfg.role
cfg.data.mkdir(exist_ok=True,parents=True)
token=sys.stdin.readline().strip() if cfg.desktop else secrets.token_urlsafe(20)
viewer=sys.stdin.readline().strip() if cfg.desktop else ''
if cfg.desktop and (len(token)!=64 or len(viewer)!=64):sys.exit('host required')
run=uuid.uuid4().hex[:8]
lock=threading.Condition(threading.RLock())
clock_run=clockrun.ClockRun(cfg.data/'clock-checkpoints.json')
boards={}
def encode(x):return json.dumps(x,ensure_ascii=False,separators=(',',':'))
def now():return dt.datetime.now(paper.BJ).strftime('%Y-%m-%d %H:%M:%S')
def demo():return paper.sample()
def defaults():return dict(defaultModel='',locations='',controlTheme='system',boardTheme='system',density='normal',snap=5)
def prefs(d):
 result=defaults()
 for k in ('defaultModel','locations'):result[k]=txt(d.get(k,''))[:800]
 for k,values in [('controlTheme',['dark','light','system','nasa','oled']),('boardTheme',['dark','light','system','nasa','oled']),('density',['normal','compact']),('snap',[1,5,10,15,30,60])]:
  if d.get(k,result[k]) not in values:raise ValueError('无效的外观或吸附设置')
  if k in d:result[k]=d[k]
 return result
def newstate():
 p=demo() if cfg.demo else fresh()
 if cfg.demo:p['order']='running'
 return dict(plan=p,prefs=defaults(),rev=0,updated=now(),clocks={'device':None,'elapsed':None},screen=dict(rotate=True,period=15,focus='',page=0,seq=0,showPlace=True,layout='task',dense=False),log=[])
MODES={'source':'导入序号','manual':'手动排序','running':'运行在前'}
def rank(p):
 # The paper order remains unchanged. Sequence is shared by both browser clients.
 rows=p['tasks']
 if p['order']=='manual':return p['manual'][:]
 return [x['id'] for x in sorted(rows,key=lambda t:(p['order']=='running' and t['status']!=1,t['source']))]
def normalize(p):
 rows=p['tasks']
 for i,t in enumerate(rows):
  t.setdefault('source',i+1)
  if type(t['source'])!=int or not 1<=t['source']<=999999999:raise ValueError('工作序号无效')
 p.setdefault('order','source')
 if p['order'] not in MODES:raise ValueError('排序方式无效')
 ids={t['id'] for t in rows}
 manual=p.setdefault('manual',[t['id'] for t in sorted(rows,key=lambda t:t['source'])])
 if not isinstance(manual,list) or len(manual)!=len(rows) or set(manual)!=ids:raise ValueError('手动顺序与任务不符')
def verify(p):
 if not isinstance(p,dict) or not isinstance(p['tasks'],list) or len(p['tasks'])>500:raise ValueError('单日最多 500 项')
 dt.date.fromisoformat(p['day'])
 if len(p['day'])!=10:raise ValueError('计划日期应为 YYYY-MM-DD')
 p.setdefault('model','')
 team_options(p)
 for k in ('workspaceName','defaultTeam','shift'):
  if not isinstance(p.get(k,''),str) or len(p.get(k,''))>500:raise ValueError('工作区信息无效')
 for k in ['title','serial','place','stage','model']:
  if not isinstance(p[k],str) or len(p[k])>150:raise ValueError('计划标题、期号、阶段或地点过长')
 if not isinstance(p['sample'],bool):raise ValueError('计划类型异常')
 if not p['sample']:p.pop('demoMinute',None)
 if 'demoMinute' in p and (type(p['demoMinute'])!=int or not 0<=p['demoMinute']<1440):raise ValueError('计划类型异常')
 if set(p['sections'])!=set(SECTIONS)-{'工作内容'}:raise ValueError('日报栏目不完整')
 for rows in p['sections'].values():
  if not isinstance(rows,list) or len(rows)>600 or not all(isinstance(r,list) and len(r)==3 and all(isinstance(x,str) and len(x)<=6000 for x in r) for r in rows):raise ValueError('附加栏目数据异常')
 ids=set();groups={}
 for i,t in enumerate(p['tasks']):
  for k in ['name','team','note','short','group','id','actual','done']:
   if not isinstance(t[k],str) or len(t[k])>4000:raise ValueError('工作内容字段无效')
  if not re.fullmatch(r'[a-zA-Z0-9_-]{0,70}',t['group']):raise ValueError('共享分组无效')
  if not t['name'].strip() or not re.fullmatch(r'[\da-zA-Z_-]{1,70}',t['id']) or t['id'] in ids:raise ValueError('工作内容为空或任务标识重复')
  ids.add(t['id'])
  field.normalize_task(t)
  if type(t['status'])!=int or t['status'] not in range(len(STATES)):raise ValueError('执行状态无效')
  if type(t.get('ver',0))!=int or t.get('ver',0)<0:raise ValueError('无效任务版本')
  if t.get('locked',False) not in (True,False):raise ValueError('锁定标志错误')
  for k,lo,hi in [('start',0,1439),('minutes',1,1440)]:
   if t[k] is not None and (type(t[k])!=int or not lo<=t[k]<=hi):raise ValueError('开始须在当日，时长为 1 至 1440 分钟')
  if t['group']:
   key=t['group']
   if key in groups and (groups[key][0]!=i-1 or groups[key][1:]!=(t['start'],t['minutes'])):raise ValueError('共享时段的成员需相邻，并使用相同的开始与时长')
   groups[key]=(i,t['start'],t['minutes'])
 normalize(p)
 if len(encode(p).encode())>2500000:raise ValueError('单日记录过大，请拆分')
 return p
def members(tasks,t):return [x for x in tasks if x['id']==t['id'] or (t['group'] and t['group']==x['group'])]
def safe(t):return t.get('locked',False)
def tick(c):
 return clock_run.value(c)
def clockval(c):
 if c is None:return
 if type(c['value'])!=int or not 0<=c['value']<=99999999999 or type(c['running'])!=bool or not isinstance(c['anchor'],(float,int)) or not 0<=c['anchor']<1e11:raise ValueError('计时校准值无效')
def timebar(t):return f"{t['start']//60:02}:{t['start']%60:02}" if t['start']!=None else '待排时'
def change(state,d):
 with lock:
  op=d['op'];s=copy.deepcopy(state);p=s['plan'];tasks=p['tasks'];v=s['screen']
  action='';focus='';at=now()
  save_old=op in ('replace','empty','demo','restore','history') and bool(tasks)
  if op=='prefs':
   s['prefs']=prefs(d['prefs']);action='保存外观与操作偏好'
  elif op in ('replace','empty','demo','restore'):
   s['plan']=fresh() if op=='empty' else demo() if op=='demo' else verify(d['plan'])
   if op=='restore':
    for k in ['device','elapsed']:clockval(d['clocks'][k])
    s['clocks']={k:d['clocks'][k] for k in ['device','elapsed']}
   elif op=='demo' or p.get('sample'):s['clocks']=dict(device=None,elapsed=None)
   v.update(focus='',page=0,seq=v['seq']+1,layout='task')
   action={'replace':'载入日报','demo':'载入合成演示','empty':'新建日报','restore':'恢复进度'}[op]+' · '+s['plan']['day']+' · '+str(len(s['plan']['tasks']))+' 项'
  elif op=='order':
   mode=d['mode']
   if mode not in MODES:raise ValueError('请选择有效排序')
   if 'id' in d:
    if mode!='manual':raise ValueError('只可手动移动单行')
    order=rank(p);ident=d['id'];to=d['to']
    if ident not in order or type(to)!=int or not 0<=to<len(order):raise ValueError('调序位置无效')
    t=next(x for x in tasks if x['id']==ident)
    old=order.index(ident);order.remove(ident);order.insert(to,ident);p['manual']=order
    action=f"手动排序 · {t['name'][:48]} · 第 {old+1} 行 → 第 {to+1} 行"
    focus=ident
   else:
    action='两屏排序 · '+MODES[mode]
   p['order']=mode
   v.update(focus='',seq=v['seq']+1,page=0,layout='task')
  elif op=='info':
   for k in ['day','title','place','stage','serial']:p[k]=txt(d[k])
   action='修改计划信息'
  elif op=='section':
   k=d['label']
   if k not in p['sections']:raise ValueError('栏目不存在')
   p['sections'][k]=d['rows'];action='修改日报 · '+k
  elif op=='clock':
   k=d['key']
   if k not in s['clocks']:raise ValueError('时钟无效')
   old=s['clocks'][k]
   if d.get('clear'):c=None
   else:
    val=d.get('value')
    if val is None:
     if not old:raise ValueError('请先校准时钟')
     val=tick(old)
    c=dict(value=val,anchor=time.time(),running=d['running'],dated=bool(d.get('dated',old.get('dated',old['value']>=86400) if old else False)));clockval(c);clock_run.arm(c)
   s['clocks'][k]=c;action=('器时' if k=='device' else '器累计时间')+' · '+('清除' if not c else ('运行' if c['running'] else '暂停')+' / '+str(c['value'])+' 秒')
  elif op=='screen':
   for k in ['rotate','showPlace','dense']:
    if k in d:v[k]=bool(d[k])
   if 'layout' in d:
    if d['layout'] not in ['group','task','team']:raise ValueError('视图无效')
    v.update(page=0,seq=v['seq']+1,focus='',layout=d['layout'])
   if 'period' in d:v['period']=max(5,min(120,int(d['period'])))
   if 'page' in d:v.update(page=int(d['page']),seq=v['seq']+1,focus='')
   if 'focus' in d:focus=txt(d['focus'])
   action='调整大厅展示'
  elif op=='arrange':
   if d.get('start') is None:raise ValueError('请先设置起点')
   cursor=int(d['start']);base=cursor;last=cursor;seen=set();n=0
   byid={t['id']:t for t in tasks}
   for ident in rank(p):
    t=byid[ident]
    key=t['group'] or t['id']
    if key in seen:continue
    seen.add(key);g=members(tasks,t)
    if t['start']!=None:
     last=t['start'];cursor=max(cursor,last+(t['minutes'] or 0));continue
    if not t['minutes'] or any(safe(x) or x['status']==6 for x in g):continue
    if '串行' in t['note']:a=cursor
    elif '并行' in t['note'] and d.get('parallel'):a=base
    else:continue
    if a>=1440:continue
    for x in g:x['start']=a;field.scheduled(x)
    cursor=max(cursor,a+t['minutes']);n+=1
   if not n:raise ValueError('没有可顺排的时段。请核对时长、串并行备注或手动设置开始。')
   action=f'按指定起点排入 {n} 个时段'
  else:
   if op=='create':
    t=dict(source=max([x['source'] for x in tasks]+[0])+1,id=uuid.uuid4().hex,status=5,group='',actual='',done='',locked=False,name='',team='',note='',short='',minutes=None,start=None);tasks.append(t);p['manual'].append(t['id'])
   else:
    t=next((x for x in tasks if x['id']==d.get('id')),None)
    if not t:raise ValueError('找不到原任务，请刷新')
   group=members(tasks,t);focus=t['id']
   if op=='status':
    st=d['status'];before=t['status']
    if type(st)!=int or st not in range(len(STATES)):raise ValueError('状态无效')
    if st==before:return s,'状态未变'
    if st in (5,6) and len(group)>1:raise ValueError('请先拆分共享时段或选择整组')
    field.schedule_status(t,st,paper.scenario_stamp(p,at))
    action=t['name'][:70]+' · '+STATES[before]+' → '+STATES[st]
   elif op in ('create','edit','move'):
    a,m=d['start'],d['minutes']
    changed=(a,m)!=(t['start'],t['minutes'])
    if changed and any(safe(x) for x in group):raise ValueError('该时段内有锁定项，请先解除保护')
    prev=timebar(t);prior_minutes=t['minutes']
    for x in group:
     x.update(start=a,minutes=m);field.scheduled(x)
     if op!='move':
      x['team']=txt(d['team']);x['note']=txt(d['note'])
     if m and m!=prior_minutes and paper.length(x['note'])!=m:
      x['note']=paper.with_duration(x['note'],m)
    if op!='move':t['name']=txt(d['name']);t['short']=txt(d['short'])
    action=('新增' if op=='create' else '修改')+' · '+t['name'][:56]+' · '+prev+' → '+timebar(t)+' / '+str(m or '未定')+' 分钟'
   elif op=='unlock':
    t['locked']=not t.get('locked',False);action=('锁定' if t['locked'] else '解锁')+' · '+t['name'][:70]
   elif op=='detach':
    if any(safe(x) for x in group):raise ValueError('请先核实共享时段内受保护的任务')
    t['group']='';tasks.remove(t);tasks.insert(tasks.index(next(x for x in reversed(group) if x!=t))+1,t) if len(group)>1 else tasks.append(t)
    action='拆出独立时段 · '+t['name'][:70]
   elif op=='delete':
    if safe(t) or t['status'] in (1,4):raise ValueError('受保护任务不可直接删除')
    tasks.remove(t);p['manual'].remove(t['id']);action='删除 · '+t['name'][:70];focus=''
   else:raise ValueError('未知操作')
  if focus:v.update(focus=focus,seq=v['seq']+1)
  if op=='status' and p['order']=='running':
   v.update(page=0,focus='',seq=v['seq']+1)
  s['screen'].setdefault('layout','task')
  verify(s['plan'])
  return s,action
def summary(full,sid=''):
 src=plans.get(sid if full else '')
 s={k:src[k] for k in ('sid','kind','rev','updated','screen')}
 s['lifecycle']=src['lifecycle'] if full else {k:v for k,v in src['lifecycle'].items() if k in ('phase','startedAt','endedAt','pausedAt')}
 p=src['plan'];s.update(sequence=rank(p),order=p['order'],prefs=plans.live['prefs'],clocks=clock_run.snapshot(plans.live['clocks']),liveRev=plans.live['rev'])
 if full:
  s.update(workspace=plans.workspace,sourceRef=src.get('sourceRef'),removed=src.get('removed',[]),plan=p,log=src['log'],teams=team_options(p),days=plans.index(),event=plans.counter)
 else:
  s['prefs']={'boardTheme':plans.live['prefs']['boardTheme']}
  slim=dict(day=p['day'],title=p['title'],sample=p['sample'],stage=p['stage'],model=p.get('model',''),place=p['place'],tasks=[])
  if p['sample'] and 'demoMinute' in p:slim['demoMinute']=p['demoMinute']
  for t in p['tasks']:
   q={k:t[k] for k in ('id','group','team','minutes','start','status','actual','done','source','sequenceState','highlight','pinned','risk','warning','observedEnd')}
   q['name']=t['short'] or t['name'];slim['tasks'].append(q)
  s['plan']=slim
 if hub:s['prefs']=dict(s['prefs'],boardTheme='system',**({'controlTheme':'system'} if full else {}))
 return dict(**s,run=run,clockRun=clock_run.run,epoch=time.time(),contract=field.contract())
def live():
 with lock:
  active=[v for v in boards.values() if time.monotonic()-v['when']<5.5]
  front=[v for v in active if v['visible']];rev=plans.live['rev']
  return dict(epoch=time.time(),run=run,rev=rev,count=len(front),connected=len(active),matched=sum(x['rev']==rev for x in front),page=front[-1]['page'] if front else '')
tools=['about','boardprefs','settings','task','plan','period','importer','exporter','audit','guide','detail','position']
site=None
def time_reply(received,private=False,public=False):
 data=site.snapshot(private)
 if public:
  data.pop('epoch',None)
  if data['basis']=='mission':data['basis']='unix'
 data['processing']=time.monotonic()-received
 data['run']=run
 return data

class Handler(BaseHTTPRequestHandler):
 # Let browsers pool sockets, but preserve HTTP/1.0 exports read until EOF.
 protocol_version='HTTP/1.1'
 def parse_request(self):
  if not super().parse_request():return False
  if self.request_version=='HTTP/1.0':
   self.protocol_version='HTTP/1.0'
   self.close_connection=True
  # Only length-delimited POST bodies are consumed. Do not let a leftover
  # body become the next request on a persistent connection.
  lengths=self.headers.get_all('Content-Length',[])
  if ('Transfer-Encoding' in self.headers or len(lengths)>1 or
      (lengths and (not re.fullmatch(r'[0-9]{1,12}',lengths[0]) or
       (self.command!='POST' and int(lengths[0])!=0)))):
   self.send({'error':'Invalid request framing'},code=400)
   return False
  return True
 disable_nagle_algorithm=True
 def log_message(self,*a):pass
 def send(self,v,kind='application/json; charset=utf-8',code=200,filename=None,disp=None,cookie=None,asset=False,offline_poll=False):
  data=v if isinstance(v,bytes) else encode(v).encode()
  try:
   # Only a well-framed, bodyless local GET can keep its loopback
   # connection on a transient upstream failure. Never reopen a closed one.
   close_error=code>=400 and not (offline_poll and code==503 and self.command=='GET' and
                                   self.protocol_version=='HTTP/1.1' and not self.close_connection)
   if close_error:self.close_connection=True
   self.send_response(code)
   if close_error:self.send_header('Connection','close')
   self.send_header('Content-Type',kind);self.send_header('Content-Length',str(len(data)));self.send_header('Cache-Control','private, max-age=86400, immutable' if asset else 'no-store')
   self.send_header('Content-Security-Policy',"default-src 'self'; connect-src 'self' ipc: http://ipc.localhost https://ipc.localhost; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'")
   self.send_header('X-Content-Type-Options','nosniff');self.send_header('Referrer-Policy','no-referrer')
   if filename:self.send_header('Content-Disposition',"attachment; filename*=UTF-8''"+url.quote(filename))
   if disp:self.send_header('Content-Disposition',disp)
   if cookie:
    name,value=cookie
    self.send_header('Set-Cookie',name+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Strict'+('' if value else '; Max-Age=0'))
   self.end_headers();self.wfile.write(data)
  except OSError:pass
 def handle(self):
  try:super().handle()
  except (ConnectionAbortedError,ConnectionResetError,BrokenPipeError):
   # A browser can retire idle keep-alive sockets between requests.
   self.close_connection=True
 def do_GET(self):self.route(False)
 def do_POST(self):self.route(True)
 def route(self,post):
  received=time.monotonic()
  try:
   u=url.urlparse(self.path);q=dict(url.parse_qsl(u.query));path=u.path
   if not path.startswith('/') or u.netloc:raise PermissionError('无效地址')
   who=self.client_address[0];h=self.headers.get('Host','');org=self.headers.get('Origin')
   if (not hub and h!=host) or (org and org!=('https://' if hub else 'http://')+h) or self.headers.get('Sec-Fetch-Site','none') not in ('none','same-origin'):raise PermissionError('请在原窗口操作')
   raw=None
   web=False
   channel=self.headers.get('X-Pulse-Web','')
   control_cookie='__Host-PulseControl'
   cache_asset=not hub and q.get('build')==run
   if post:
    n=int(self.headers.get('Content-Length','0'))
    if not 0<n<=(48 if path=='/api/admin' else 16)*1024**2:raise ValueError('请选择 16 MiB 内的文件')
    raw=self.rfile.read(n)
    if len(raw)!=n:raise ValueError('Incomplete request body')
   if hub and not post and path=='/public/state':
    return self.send(hub.public(q,run))
   if hub and not post and path=='/public/time':
    with lock:
     if not hub.hall:raise PermissionError('免配对大厅已关闭')
     return self.send(time_reply(received,public=True))
   if hub and not post and path=='/public/status':return self.send(dict(enabled=hub.hall))
   if not post and path in ('/icon.svg','/favicon.ico'):
    icon='ait-pulse' if cfg.role=='control' else 'server' if cfg.role=='manager' else 'board'
    return self.send((BASE/'assets'/'brand'/(icon+'.svg')).read_bytes(),'image/svg+xml',asset=cache_asset)
   if not post and path in ['/boot.js','/lifecycle.js','/lifecycle.css','/replay.js','/replay.css','/entry-time.js','/time.js','/time.css','/shared.js','/shared.css','/desktop.css','/app.js','/control.js','/files.js','/style.css','/platform.js','/shell.css','/settings.js','/workspace.js','/library.js','/tools.js','/next.css','/connection.js','/manager.js','/admin.css','/intranet.css','/intranet.js','/session-archive.js','/session-archive.css','/center-art.svg','/board.js','/login.js','/field-view.js','/field-tools.js','/field.css','/i18n.js']:
    if hub and path in ('/boot.js','/manager.js','/admin.css','/intranet.css','/intranet.js','/session-archive.js','/session-archive.css','/center-art.svg'):raise PermissionError('仅供本机管理')
    return self.send((BASE/'web'/path[1:]).read_bytes(),'image/svg+xml' if path.endswith('.svg') else 'text/css; charset=utf-8' if path.endswith('css') else 'text/javascript; charset=utf-8',asset=cache_asset)
   if not post and path in ['/','/control','/board','/standalone','/manager']+(['/hall'] if hub else [])+['/'+x for x in tools]:
    if hub:
     if path in ('/manager','/standalone','/boardprefs'):raise PermissionError('仅供本机管理')
     page='login'
     if path=='/hall':
      if hub.hall:page='board';channel='hall'
     elif path!='/':
      channel='display' if path=='/board' and q.get('from')=='control' else 'board' if path=='/board' else 'control'
      try:
       owner,*_=hub.identity(self.cookie(channel),who,browser='control' if channel!='board' else True)
       page='board' if path=='/board' else 'about' if path=='/about' else 'control'
      except PermissionError:pass
    else:
     page='about' if path=='/about' else 'board' if path in ('/standalone','/board','/boardprefs') else 'manager' if path=='/manager' else 'control'
     if path!='/about' and cfg.role!='control' and path!='/'+cfg.role and not (path=='/boardprefs' and cfg.role=='standalone'):raise PermissionError('终端角色不匹配')
    data=(BASE/'web'/f'{page}.html').read_bytes().replace(b'__TOKEN__',token.encode() if not hub and page=='control' and not cfg.desktop else b'')
    if not hub and page!='login':
     import html
     localfile=cfg.data/'desktop.json'
     pref=json.loads(localfile.read_text('utf8')) if localfile.exists() else {}
     if page=='about':pref={}
     if page=='board' and cfg.role=='control':pref={k:pref[k] for k in ['boardTheme','boardHours'] if k in pref}
     if page=='board':
      display_role='standalone' if cfg.role=='standalone' else 'board'
      language=field.read_json(cfg.data/('view-'+display_role+'.json'),{}).get('language')
      if language:pref['language']=language
     data=data.replace(b'<head>',b'<head><meta name="appearance" content="'+html.escape(encode(pref)).encode()+b'">')
    if hub and page!='login':
     import html
     pref={} if channel=='hall' else hub.webprefs.get(owner,{}).get('desktop.json',{})
     if page=='board':pref={k:v for k,v in pref.items() if k in ('boardTheme','boardHours')}
     meta='<head><meta name="pulse-web" content="'+channel+'"><meta name="appearance" content="'+html.escape(encode(pref))+'">'
     data=data.replace(b'<head>',meta.encode())
    if not hub:
     # HTML (local grant, preferences), API data and exports stay no-store.
     # Only the allowlisted static files get a per-process cache key.
     data=data.replace(b'<head>',b'<head><script src="/boot.js"></script>',1)
     data=re.sub(rb'((?:src|href)="/[a-z0-9.-]+\.(?:js|css|svg))"',rb'\1?build='+run.encode()+b'"',data)
    return self.send(data,'text/html; charset=utf-8')
   if path=='/health':return self.send(dict(product='AIT-Pulse',run=run))
   if path=='/api/hello':return self.send(dict(name='AIT Pulse Server',at=now(),**field.contract()))
   actor='本机指挥';owner='local';level='lead';modern=field.modern(self.headers)
   if hub:
    if post and path in ('/api/pair','/api/browser'):
     if self.headers.get_content_type()!='application/json':raise PermissionError('需要 JSON')
     payload=json.loads(raw)
     if not isinstance(payload,dict):raise ValueError('请输入配对信息')
     browser=path.endswith('browser')
     if browser and payload.get('channel')=='control':
      if org!='https://'+h:raise PermissionError('请从中心页面登录')
      browser='control'
     info=hub.pair(payload,who,browser)
     if browser:return self.send({'ok':True},cookie=(control_cookie if browser=='control' else '__Host-Board',info['reference']))
     return self.send(info)
    bearer=self.headers.get('Authorization','').removeprefix('Bearer ')
    web=not bearer
    controller=channel in ('control','display')
    browser=('control' if controller else True) if web else False
    if web and controller and post and org!='https://'+h:raise PermissionError('需要同源请求')
    identity=bearer or self.cookie(channel)
    owner,person,terminal,level=hub.identity(identity,who,browser=browser);actor=person+' / '+terminal+' · '+owner
    if web and path=='/api/logout' and post:
     if org!='https://'+h:raise PermissionError('需要同源请求')
     hub.revoke(owner)
     return self.send({'ok':True},cookie=(control_cookie if controller else '__Host-Board',''))
    if web and path=='/api/connection' and not post:
     return self.send(dict(remote=True,paired=True,person=person,terminal=terminal,role=level,version=field.VERSION))
    if path=='/api/me':return self.send(dict(role=level,person=person,terminal=terminal))
    if path=='/api/admin' and level!='admin':raise PermissionError('仅供本机管理')
    if path=='/api/admin' and post and level=='admin':
     clock_command=json.loads(raw)
     if clock_command.get('op') in ('site-time','site-time-save'):
      if clock_command['op']=='site-time-save':
       site.configure(clock_command['config'])
       with lock:hub.audit('更新现场授时设置')
      return self.send(time_reply(received,private=True))
    if path=='/api/admin' and post and level=='admin':
     command=json.loads(raw)
     if cfg.user_center and command.get('op')=='stop-user-center':
      with lock:
       hub.audit('本机管理员停止用户中心')
       hub.stopping=True
      self.send(dict(code=0,text='中心正在停止。'))
      server.shutdown()
      return
     return self.send(hub.manage(command))
    full=level!='viewer' and self.headers.get('X-Display')!='yes' and channel!='display'
   else:
    full=self.headers.get('X-Pulse')==token
    view=(self.headers.get('X-Viewer')==viewer and cfg.desktop) or (not cfg.desktop and not full)
    if not full and not view:raise PermissionError('未授权')
   if not hub or web:
    def pref_read(name,default):
     if web:return hub.webprefs.get(owner,{}).get(name,default)
     return field.read_json(cfg.data/name,default)
    def pref_save(name,value):
     if web:hub.webprefs.setdefault(owner,{})[name]=value
     else:center.atom(cfg.data/name,value)
    if path=='/api/preferences' and post and full and cfg.role in ('control','manager'):
     with lock:
      new=json.loads(raw)
      if not isinstance(new,dict) or len(raw)>160000:raise ValueError('偏好超限')
      prefs0=dict(pref_read('desktop.json',{}))
      for k in new:
       if k not in ('controlTheme','boardTheme','density','snap','defaultModel','locations','hours','boardHours','presets','defaultPreset','folder','language'):raise ValueError('未知偏好')
       if k=='language' and new[k] not in field.LANGUAGES:raise ValueError('语言选项无效')
       if k in ('hours','boardHours') and type(new[k])!=bool:raise ValueError('时间格式无效')
       if k=='presets' and (not isinstance(new[k],list) or len(new[k])>100 or any(not isinstance(a,dict) or any(not isinstance(t,str) or len(t)>800 for t in a.values()) for a in new[k])):raise ValueError('常用信息无效')
      for scene in new.get('presets',[]):team_options(scene)
      prefs(new);prefs0.update(new)
      pref_save('desktop.json',prefs0)
     return self.send({'ok':True})
    if path=='/api/viewprefs':
     role= q.get('role','control')
     expected={'control':('control','board'),'manager':('manager',),'standalone':('standalone',)}[cfg.role]
     if role not in expected or (not full and role!='board' and cfg.role!='standalone'):raise PermissionError('显示设置权限不足')
     f='view-'+role+'.json'
     with lock:
      if post:pref_save(f,field.validate_view({**pref_read(f,{}),**json.loads(raw)}))
      return self.send(pref_read(f,{}))
    if not hub and path=='/api/assistant' and post and full and cfg.role=='control':
     return self.send(field.ask_model(json.loads(raw)))
    if path=='/api/library' and full and cfg.role=='control':
     f='test-library.json'
     with lock:
      items=pref_read(f,[])
      if post:
       imported=field.read_library_archive(raw)
       if isinstance(imported,dict):imported=imported['items']
       byid={x['id']:x for x in items}
       for item in imported:
        if item['id'] in byid and byid[item['id']]!=item:raise ValueError('项目库 ID 冲突，请为不同项目使用独立 ID')
        byid[item['id']]=item
       items=list(byid.values())
       if len(items)>2000:raise ValueError('项目库最多 2000 项')
       pref_save(f,items)
     return self.send(items)
    if cfg.role=='manager':
     if not full:raise PermissionError('需要管理员')
     if path=='/api/service' and post:return self.send(bridge.service(json.loads(raw)['cmd']))
     if path!='/api/admin' or not post:raise PermissionError('非管理请求')
    if cfg.role=='standalone':full=False
    if not hub and (full or cfg.role=='standalone') and path=='/api/connection':
     return self.send(bridge.connect(json.loads(raw)) if post else bridge.info())
    if cfg.role=='standalone' and path=='/api/display':
     f=cfg.data/'display.json'
     if post:
      x=json.loads(raw)
      if x['theme'] not in ['light','dark','system','nasa','oled'] or not 5<=x['period']<=120 or not re.fullmatch('[0-9]{0,3}',x['monitor']):raise ValueError('显示参数无效')
      center.atom(f,x)
     return self.send(json.loads(f.read_text('utf8')) if f.exists() else {})
    if full and cfg.role=='control' and path=='/api/window':
     f='window.json'
     if post:
      x=json.loads(raw)
      if not all(type(x[k])==bool for k in ('rail','inspector')):raise ValueError('窗口设置无效')
      with lock:pref_save(f,dict(rail=x['rail'],inspector=x['inspector']))
     return self.send(pref_read(f,{}))
    if path=='/api/time' and post:
     if hub or not full or cfg.role!='control' or bridge.remote:raise PermissionError('仅供本机管理')
     site.configure(json.loads(raw))
     return self.send(time_reply(received,private=True))
    if not hub and bridge.remote:
     if not full and path not in ('/api/time','/api/state','/api/live','/api/ack'):raise PermissionError('只读看板')
     if path not in ('/api/time','/api/live','/api/ack','/api/state','/api/change','/api/review','/api/history','/api/events','/api/import','/api/export','/template','/api/admin'):raise PermissionError('请求不可用')
     if path=='/api/admin' and cfg.role!='manager':raise PermissionError('非管理端')
     # Snapshot the destination under the same lock as connect(). Never hold
     # the lock across TLS or long polling. An old observer cannot acknowledge
     # a different center or receive its private data after switching modes.
     with bridge.guard:
      generation=bridge.generation
      target=bridge.current if cfg.role!='manager' else None
     observer=cfg.role=='standalone'
     source=self.headers.get('X-Pulse-Source')
     if observer and source is not None and source!=str(generation):
      return self.send({'sourceChanged':True})
     try:status,data,mime,disp=bridge.request(self.command,self.path,raw,view=not full,options=target)
     except PermissionError:raise
     except (OSError,http.client.HTTPException) as e:
      if observer and bridge.generation!=generation:return self.send({'sourceChanged':True})
      return self.send({'error':'中心连接失败 · '+str(e)[:130]},code=503,offline_poll=path=='/api/state' and not post)
     if bridge.generation!=generation:
      if observer:return self.send({'sourceChanged':True})
      raise RuntimeError('数据源已切换')
     if path in ('/api/state','/api/change') and status==200 and not modern:
      return self.send(field.compatible_data(json.loads(data),False))
     return self.send(data,mime,status,disp=disp)
   if path=='/api/time' and not post:
    return self.send(time_reply(received,private=not hub and full and cfg.role=='control'))
   if path=='/api/live' and not post:return self.send(live())
   if path=='/api/ack' and post:
    d=json.loads(raw)
    seq=d.get('seq',0)
    if type(seq)!=int or not 0<=seq<=9007199254740991:raise ValueError('无效的显示确认序号')
    with lock:
     if d['run']==run:
      identity=owner+str(d['key'])[:44]
      previous=boards.get(identity)
      # Late confirmations must not replace a newer displayed revision.
      if not previous or seq>previous.get('seq',0) or seq==previous.get('seq',0)==0:
       boards[identity]=dict(owner=owner,when=time.monotonic(),visible=bool(d['visible']),rev=int(d['rev']),page=txt(d['page'])[:20],seq=seq)
      for k in list(boards):
       if time.monotonic()-boards[k]['when']>30:del boards[k]
    return self.send(live())
   if path=='/api/state' and not post:
    with lock:
     sid=q.get('sid','') if full else ''
     poll_wait=2 if web or q.get('wait')=='2' else 8
     def same():return q.get('run')==run and q.get('since')==str(plans.get(sid)['rev']) and (not full or q.get('event')==str(plans.counter))
     if same():lock.wait_for(lambda:not same() or (web and not hub.clients.get(owner)),timeout=poll_wait)
     if hub:hub.identity(identity,who,browser=browser)
     data=summary(full,sid) if not same() else dict(same=True,epoch=time.time(),run=run,rev=plans.get(sid)['rev'],clocks=clock_run.snapshot(plans.live['clocks']))
     data['pollWait']=poll_wait
     if full:data['role']=level
    return self.send(field.compatible_data(data,modern))
   if not full:raise PermissionError('只读看板不能进行此操作')
   if path=='/api/review' and post:
    if level!='lead' or cfg.role in ('standalone','manager') and not hub:
     raise PermissionError('仅限总指挥回访')
    cmd=json.loads(raw)
    if cmd.get('op') not in ('session-list','session-open','session-frame','session-export'):
     raise PermissionError('回访仅可读取档案')
    # Serialize export with live edits. Scratch files stay outside the
    # captured library. Recheck authorization after any wait.
    with (hub.mutations if hub and cmd['op']=='session-export' else nullcontext()), lock:
     if hub:
      current_owner,_,_,current_role=hub.identity(identity,who,browser=browser)
      if current_owner!=owner or current_role!='lead':raise PermissionError('仅限总指挥回访')
     result=sessions.execute(cmd)
    return self.send(result)
   if path=='/api/events' and not post:
    with lock:
     after=max(0,int(q.get('after','0')));rows=db.execute('SELECT id,detail FROM events WHERE id>? ORDER BY id LIMIT 100',(after,)).fetchall()
    return self.send({'events':[dict(id=i,**json.loads(detail)) for i,detail in rows]})
   if path=='/api/history':
    with lock:rows=db.execute('SELECT rev,day,updated,number FROM archives ORDER BY rev DESC').fetchall()
    return self.send(rows)
   if path=='/template':return self.send(paper.TEMPLATE.read_bytes(),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',filename=paper.TEMPLATE.name)
   if path=='/api/export' and not post:
    with lock:s=copy.deepcopy(plans.get(q.get('sid','')))
    mode=q.get('mode','result')
    if mode=='backup':
     s.pop('prefs',None)
     return self.send(encode(dict(format='Pulse2',**s)).encode(),filename='AIT-Pulse-'+s['plan']['day']+'-r'+str(s['rev'])+'.json')
    label={'list':'工作内容','result':'当日执行结果','handover':'次日交接'}.get(mode)
    if not label:raise ValueError('请选择导出类型')
    day=(dt.date.fromisoformat(s['plan']['day'])+dt.timedelta(days=int(mode=='handover'))).isoformat()
    return self.send(paper.excel(s,mode),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',filename=label+'-'+day+'.xlsx')
   if path=='/api/import' and post:return self.send(verify(paper.parse(raw)))
   if path=='/api/change' and post:
    with (hub.mutations if hub else nullcontext()), lock:
     # Reauthorize after contention. Do not start an expired edit.
     if hub:
      current_owner,_,_,current_role=hub.identity(identity,who,browser=browser)
      if (current_owner,current_role)!=(owner,level):raise PermissionError('授权失效，请重新配对')
     if hub and getattr(hub,'stopping',False):raise RuntimeError('中心正在停止，未保存本次操作。')
     d=json.loads(raw)
     if not modern:field.check_legacy_write(plans.get(d.get('sid',''))['plan'],d)
     # Leave response headroom inside the desktop bridge's six-second
     # timeout. Once admitted, SQLite must finish commit or rollback.
     if hub and time.monotonic()-received>=4:
      raise RuntimeError('请求等待过久，未执行本次提交，请核对现场后重试')
     s=plans.apply(d,actor,level,run)
     data=summary(True,s['sid']);data['role']=level;lock.notify_all()
    return self.send(field.compatible_data(data,modern))
   return self.send({},code=404)
  except PermissionError as e:return self.send({'error':str(e)[:140]},code=403)
  except RuntimeError as e:return self.send({'error':str(e)[:140]},code=409)
  except ValueError as e:return self.send({'error':str(e)[:200] or '字段格式无效'},code=400)
  except Exception as e:return self.send({'error':'操作未写入，请检查文件格式和权限（'+type(e).__name__+'）'},code=400)
 def cookie(self,channel='board'):
  from http.cookies import SimpleCookie
  c=SimpleCookie();c.load(self.headers.get('Cookie',''))
  key='__Host-PulseControl' if channel in ('control','display') else '__Host-Board'
  return c[key].value if key in c else ''
class Server(ThreadingHTTPServer):
 daemon_threads=True
 allow_reuse_address=False
 request_queue_size=128
 def verify_request(self,request,addr):
  return not hub or (center.private(addr[0]) and (hub.bind=='0.0.0.0' or request.getsockname()[0] in ('127.0.0.1',hub.bind)))
 def process_request_thread(self,request,addr):
  request.settimeout(20)
  if hub:
   try:request=hub.ctx.wrap_socket(request,server_side=True)
   except OSError:request.close();return
  super().process_request_thread(request,addr)
if __name__=='__main__':
 hub=None;bridge=None
 site=siteclock.SiteClock(cfg.data)
 if cfg.role not in ('standalone','manager'):
  db=session_store.database(cfg.data,verify)
  db.execute('PRAGMA synchronous=FULL');db.execute('CREATE TABLE IF NOT EXISTS versions(rev INTEGER PRIMARY KEY,payload TEXT NOT NULL)')
  db.execute('CREATE TABLE IF NOT EXISTS archives(rev INTEGER PRIMARY KEY,day TEXT,updated TEXT,number INTEGER,payload TEXT)')
  plans=Plans(db,newstate,verify,change)
  plans.clock_value=clock_run.value
  clock_run.start(lambda:plans.live['clocks'],lock)
 if cfg.center:
  hub=center.Center(cfg.data,plans,lock,boards);hub.bind=hub.cfg['bind']
  sessions=hub.sessions
  server=Server(('127.0.0.1' if hub.bind=='127.0.0.1' else '0.0.0.0',hub.cfg['port']),Handler);hub.ready(server.server_port)
 else:
  bridge=Bridge(cfg.data,cfg.role)
  if cfg.role=='control':
   sessions=center.SessionArchive(cfg.data,plans,None,lambda event:None,cfg.data/'backups')
  startup_stage('storage')
  server=Server(('127.0.0.1',cfg.port),Handler)
 host='127.0.0.1:'+str(server.server_port);origin='http://'+host
 if cfg.desktop:print('PULSE '+str(server.server_port),flush=True)
 else:print('AIT Pulse 0.7.2',host,flush=True)
 if cfg.managed:
  def supervisor():
   sys.stdin.readline()
   server.shutdown()
  threading.Thread(target=supervisor,daemon=True).start()
 try:server.serve_forever()
 except KeyboardInterrupt:pass
 finally:
  if cfg.role not in ('standalone','manager'):clock_run.close(lambda:plans.live['clocks'],lock)
  server.server_close()
  if hub:hub.publication.close()
  if cfg.user_center:
   with lock:
    (cfg.data/'manager.json').unlink(missing_ok=True)
    hub.accounts.close()
    db.close()
