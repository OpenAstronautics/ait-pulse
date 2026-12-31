from pathlib import Path
import tempfile, threading
lock=threading.RLock()
import sys, re, uuid, sqlite3, copy, datetime as dt, json, ast, types
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'app'))
import paper,field,session_store as store
from paper import SECTIONS,STATES,team_options,fresh,txt
from plans import Plans
cfg=types.SimpleNamespace(demo=False)
tree=ast.parse((Path(__file__).resolve().parents[1]/'user/server.py').read_text('utf-8-sig'))
tree.body=[node for node in tree.body if isinstance(node,ast.Assign) and isinstance(node.targets[0],ast.Name) and node.targets[0].id=='MODES' or isinstance(node,ast.FunctionDef) and node.name in {'encode','now','defaults','newstate','normalize','verify','change','members','safe','timebar','clockval'}]
exec(compile(tree,'user/server.py','exec'))
temp=tempfile.TemporaryDirectory(); root=Path(temp.name);file=root/'catalog.sqlite';db=sqlite3.connect(file)
db.executescript('CREATE TABLE versions(rev INTEGER PRIMARY KEY,payload TEXT NOT NULL); CREATE TABLE archives(rev INTEGER PRIMARY KEY,day TEXT,updated TEXT,number INTEGER,payload TEXT);')
plans=Plans(db,newstate,verify,change)
def apply(s,op,**data):
 return plans.apply(dict(op=op,sid=s['sid'],kind=s['kind'],rev=s['rev'],run='qa',request=uuid.uuid4().hex,**data),'QA','lead','qa')
def draft(label):
 d=apply(plans.live,'new',day='2030-01-01',model=label,place='SYNTH')
 d=apply(d,'libraryAdd',items=[dict(id='x',name='Synthetic',team='A',note='',minutes=15)])
 return apply(d,'batch',mode='plan',ids=[d['plan']['tasks'][0]['id']],start=540)
def publish(d):return apply(d,'publish',liveId=plans.live['sid'],liveRev=plans.live['rev'])
def statusall(n):return apply(plans.live,'batch',mode='status',status=n,ids=[t['id'] for t in plans.live['plan']['tasks']])
def reject(fn):
 try:fn()
 except ValueError as e:return str(e)
 raise AssertionError('allowed')
a=draft('A')
assert not list((root/'sessions').glob('*.sqlite'))
original=store.append
def fail_start(*args):
 original(*args)
 raise ValueError('failed start')
store.append=fail_start
try:reject(lambda:publish(a))
finally:store.append=original
assert not list((root/'sessions').glob('*.sqlite')) and plans.live['lifecycle']['phase']=='idle'
publish(a)
path=root/'sessions'/(a['sid']+'.sqlite')
assert store.read_session(path)['snapshot']['lifecycle']['phase']=='running'
b=draft('B')
reject(lambda:publish(b))
oldrev=plans.live['rev']
orig=store.append
def fail(*args):
 orig(*args)
 raise ValueError('injected error')
store.append=fail
try:reject(lambda:statusall(1))
finally:store.append=orig
assert store.read_session(path)['snapshot']['rev']==oldrev==plans.live['rev']==db.execute('select max(rev) from versions').fetchone()[0]
statusall(1)
reject(lambda:apply(plans.live,'finish'))
apply(plans.live,'pause',reason='Hold')
reject(lambda:statusall(4))
db.close()
db=sqlite3.connect(file);plans=Plans(db,newstate,verify,change)
assert plans.live['lifecycle']['phase']=='paused'
apply(plans.live,'resume')
statusall(4)
apply(plans.live,'finish',reason='Nominal')
reject(lambda:statusall(0))
reject(lambda:apply(plans.live,'abort',reason='test'))
done=store.read_session(path,verify_all=True)
assert done['snapshot']['lifecycle']['phase']=='ended' and len(done['frames'])==6
assert store.read_session(path,1)['snapshot']['plan']['tasks'][0]['status']==1
publish(b)
apply(plans.live,'fileTask',ids=[plans.live['plan']['tasks'][0]['id']])
apply(plans.live,'finish',reason='Empty')
publish(draft('C'))
assert plans.get(b['sid'])['removed']
assert store.read_session(path.parent/(b['sid']+'.sqlite'))['snapshot']['removed']
reject(lambda:apply(plans.live,'abort',reason=' '))
statusall(1)
apply(plans.live,'abort',reason='Test cancellation')
db.close()
db=sqlite3.connect(file);plans=Plans(db,newstate,verify,change)
assert plans.live['lifecycle']['phase']=='aborted'
assert len(list(path.parent.glob('*.sqlite')))==3
db.close()
store.copy_session(path,root/'readonly.sqlite',verify)
assert store.read_session(root/'readonly.sqlite')['identity']==done['identity']
with sqlite3.connect(root/'readonly.sqlite') as edit:edit.execute("UPDATE frames SET actor='changed' WHERE idx=1")
edit.close()
reject(lambda:store.copy_session(root/'readonly.sqlite',root/'bad.sqlite',verify))
temp.cleanup()
print('PASS independent SQLite, atomic rollback, lifecycle, restart, replay, empty plan, tamper detection')
