"""Build a disposable 0.3.0 DB, migrate a copy and exercise 0.4 storage."""
import sqlite3,sys,tempfile,subprocess,shutil,time,json,os
from pathlib import Path
root=Path(__file__).resolve().parents[1]
if len(sys.argv)==2:
 with tempfile.TemporaryDirectory() as tmp:
  db=Path(tmp)/'old'
  subprocess.run([sys.executable,'-B','-X','utf8',__file__,sys.argv[1],str(db),'seed'],check=True)
  copy=Path(tmp)/'upgrade'
  shutil.copytree(db,copy)
  subprocess.run([sys.executable,'-B','-X','utf8',__file__,str(root/'app'),str(copy),'check'],check=True)
  subprocess.run([sys.executable,'-B','-X','utf8',__file__,sys.argv[1],str(db),'old'],check=True)
 sys.exit()
src,folder,mode=sys.argv[1:]
sys.path.insert(0,str(Path(src).resolve()))
sys.argv=['server.py','--data',folder,'--demo']
import server as s,plans
db=sqlite3.connect(Path(folder)/'pulse.sqlite')
db.executescript('CREATE TABLE IF NOT EXISTS versions(rev INTEGER PRIMARY KEY,payload TEXT NOT NULL);CREATE TABLE IF NOT EXISTS archives(rev INTEGER PRIMARY KEY,day TEXT,updated TEXT,number INTEGER,payload TEXT);')
lib=plans.Plans(db,s.newstate,s.verify,s.change)
def apply(x,op,**args):
 return lib.apply(dict(sid=x['sid'],kind=x['kind'],rev=x['rev'],op=op,request=plans.unique(),run='qa',**args),'QA','lead','qa')
if mode=='seed':
 t=apply(lib.live,'new',copy=True,day='2026-12-23',model='QA',place='A')
 # Older workspaces could reuse the very same task keys.
 t['plan']['tasks']=lib.live['plan']['tasks'];t['plan']['manual']=lib.live['plan']['manual']
 with db:lib.store(t)
 (Path(folder)/'ids').write_text(json.dumps([lib.live['sid'],t['sid']]))
elif mode=='old':
 assert len(lib.index())==2 and len(lib.live['plan']['tasks'])==17
 print('original 0.3.0 rollback copy PASS')
else:
 live,day=json.loads((Path(folder)/'ids').read_text())
 old=lib.get(day)
 assert lib.live['sid']==live and old['sid']!=live and lib.live['plan']['tasks'][0]['id']==old['plan']['tasks'][0]['id']
 namespace=lib.workspace
 assert namespace==plans.Plans(db,s.newstate,s.verify,s.change).workspace
 arc=apply(old,'filePlan')
 for i in range(62):
  x=apply(lib.live,'new',copy=True,day='2026-12-23',model='QA',place='A')
  assert x['plan']['sample'] and x['sourceRef']['workspace']==namespace
  apply(x,'publish',liveRev=lib.live['rev'],liveId=lib.live['sid'])
 assert db.execute('SELECT count(*) FROM archives').fetchone()[0]==60
 assert lib.get(day)['kind']=='archived'
 restored=apply(arc,'recoverPlan')
 assert restored['sid']==day and restored['kind']=='draft'
 print('migration / duplicate keys / sample flag / 62 publications and archive recovery PASS')
 for v in (0,86399,86400,3600000,4445767,36000000,99999999999):
  x=apply(lib.live,'clock',key='elapsed',value=v,running=False)
  assert s.tick(x['clocks']['elapsed'])==v
 for v in (-1,100000000000):
  try:apply(lib.live,'clock',key='elapsed',value=v,running=False)
  except ValueError:continue
  raise AssertionError('invalid clock')
 x=apply(lib.live,'clock',key='elapsed',value=86399,running=True)
 time.sleep(1.2);x=apply(lib.live,'clock',key='elapsed',running=False)
 assert s.tick(x['clocks']['elapsed'])>=86400
 print('clock boundaries, start and pause across midnight PASS')
db.close()
