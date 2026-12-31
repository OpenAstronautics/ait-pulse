import os,json,sys,time,tempfile,subprocess,socket,threading,concurrent.futures as futures
from pathlib import Path
app=Path(sys.argv[1] if len(sys.argv)>1 else 'app').resolve();sys.path.insert(0,str(app))
from bridge import Bridge
from plans import unique,enc
root=Path(tempfile.mkdtemp(dir=Path('qa').resolve()));port=0
with socket.socket() as sk:sk.bind(('127.0.0.1',0));port=sk.getsockname()[1]
(root/'service.json').write_text(enc(dict(port=port,interval=60,retention=12,bind='127.0.0.1')))
def start():
 global process,admin
 (root/'manager.json').unlink(missing_ok=True)
 process=subprocess.Popen([str(app/'runtime/python.exe'),'-I','-B','-X','utf8',str(app/'server.py'),'--center','--data',str(root)],creationflags=0x08000000)
 for _ in range(max(150,int(os.getenv('PULSE_QA_STARTUP_MS','15000'))//100)):
  if process.poll()!=None:raise Exception('server died')
  if (root/'manager.json').exists():break
  time.sleep(.1)
 admin=Bridge(root,'control');admin.current=json.loads((root/'manager.json').read_text())
 print('started',port,flush=True)
def manage(op='summary',**kw):return admin.call('/api/admin',dict(op=op,**kw))
def pair(n,role):
 code=manage('issue',person='QA'+str(n),role=role)['code'];folder=root/str(n);folder.mkdir()
 c=Bridge(folder,'standalone' if role=='viewer' else 'control')
 d=c.connect(dict(op='pair',host='127.0.0.1',port=port,terminal='演练'+str(n),code=code,pin=admin.current['pin'],remember=True))
 assert d['role']==role
 return Bridge(folder,c.kind)
def read(c):return c.call('/api/state')
def packet(s,op,**kw):return dict(request=unique(),op=op,run=s['run'],rev=s['rev'],sid=s['sid'],kind=s['kind'],**kw)
def change(c,s,op,**kw):return c.call('/api/change',packet(s,op,**kw))
def expect(fn):
 try:fn()
 except ValueError as e:print('rejected',str(e)[:60]);return
 raise AssertionError('expected refusal')
def test():
 start()
 a=pair(0,'lead');b=pair(1,'operator');v=pair(2,'viewer')
 s=change(a,read(a),'demo');ids=[t['id'] for t in s['plan']['tasks']];assert len(ids)==16
 visible=read(v)['plan']
 assert set(visible)=={'day','title','sample','stage','model','place','tasks','demoMinute'}
 assert visible['sample'] and visible['demoMinute']==750
 assert set(read(v)['plan']['tasks'][0])=={'id','group','team','minutes','start','status','actual','done','source','name','sequenceState','highlight','pinned','risk','warning','observedEnd'}
 expect(lambda:change(v,s,'status',id=ids[0],status=1))
 expect(lambda:change(b,s,'publish'))
 expect(lambda:v.call('/api/export?mode=backup'))
 expect(lambda:change(a,s,'batch',mode='shift',ids=[ids[9]],delta=1))
 x=packet(s,'batch',ids=ids[4:7],mode='status',status=4);y=a.call('/api/change',x)
 assert a.call('/api/change',x)['rev']==y['rev']
 z=change(b,s,'status',id=ids[8],status=3)
 expect(lambda:change(b,s,'batch',ids=[ids[5],ids[9]],mode='status',status=2))
 assert read(a)['rev']==z['rev']
 print('disjoint edits + overlap refusal + atomic retry PASS')
 draft=change(a,z,'new',copy=True,place='B',model='测试 B',day='2026-09-21',teamOptions='组甲、组乙、组甲')
 assert draft['teams']==['组甲','组乙'] and 'teams' not in read(v)
 assert read(v)['sid']==s['sid'] and not any(t['status'] for t in draft['plan']['tasks'])
 expect(lambda:manage('inspectPlan',sid=s['sid']))
 test=manage('inspectPlan',sid=draft['sid'])['inspection']
 selected=[r['id'] for r in test['rows'][:2]]
 for action in ('fileTask','restoreTask','delete','restoreTask'):
  test=manage('manageTask',sid=test['sid'],rev=test['rev'],action=action,ids=selected,request=unique())['inspection']
  assert len(test['rows'])==16 and all(r['kind']==dict(fileTask='archived',restoreTask='draft',delete='trash')[action] for r in test['rows'] if r['id'] in selected)
 draft=a.call('/api/state?sid='+draft['sid'])
 assert read(v)['prefs']=={'boardTheme':'system'} and 'removed' not in read(v) and 'log' not in read(v) and 'remark' not in read(v)['plan']['tasks'][0]
 print('admin task batch, recovery, viewer projection and system theme PASS')
 x=change(a,draft,'publish',liveRev=z['rev'],liveId=z['sid'])
 assert read(v)['sid']==draft['sid']
 assert set(ids).isdisjoint(t['id'] for t in draft['plan']['tasks'])
 ids=[t['id'] for t in draft['plan']['tasks']]
 assert a.call('/api/state?sid='+s['sid'])['kind']=='old'
 backup=manage('backup')['created']
 x=change(a,x,'status',id=ids[0],status=4)
 manage('restore',file=backup)
 assert read(a)['plan']['tasks'][0]['status']==0
 process.terminate();process.wait();start()
 assert read(a)['sid']==draft['sid']
 print('publish + backup + restore + restart PASS',flush=True)
 x=read(a)
 x=change(a,x,'screen',showPlace=False)
 assert read(v)['plan']['place']=='B' and read(a)['plan']['place']=='B'
 assert read(b)['teams']==['组甲','组乙'] and 'teamOptions' not in read(v)['plan'] and 'teams' not in read(v)
 print('independent location display and viewer task whitelist + private roster PASS')
 users=[a,b]+[pair(i,'operator') for i in range(3,6)]
 views=[v]+[pair(i,'viewer') for i in range(6,25)]
 def wait(c,s):
  data=c.call('/api/state?run='+s['run']+'&since='+str(s['rev']))
  return time.perf_counter(),data['rev']
 lat=[]
 with futures.ThreadPoolExecutor(28) as pool:
  for index in range(6):
   s=read(a)
   w=[pool.submit(wait,c,s) for c in views];time.sleep(.22)
   t=time.perf_counter()
   updates=[pool.submit(change,c,s,'status',id=ids[i],status=1+index%3) for i,c in enumerate(users)]
   revs=[r.result()['rev'] for r in updates];assert len(set(revs))==5
   for f in w:
    finish,rev=f.result();assert rev>s['rev'];lat.append((finish-t)*1000)
   assert all(r['rev']==max(revs) for r in pool.map(read,views))
 print('5 operators + 20 viewers, 30 concurrent updates /',len(lat),'preconnected notifications, loopback API p95 ms',round(sorted(lat)[113],1))
 ident=next(i['id'] for i in manage()['users'] if i['person']=='QA2');manage('revoke',id=ident);expect(lambda:read(v))
 print('PASS')
try:test()
finally:
 if 'process' in globals() and process.poll()==None:process.terminate();process.wait()
