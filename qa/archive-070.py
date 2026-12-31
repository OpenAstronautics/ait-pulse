"""Synthetic tests for 0.7 per-run storage and the read-only archive API."""
import base64
import copy
import contextlib
import hashlib
import json
import sqlite3
import sys
import tempfile
from pathlib import Path

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'app'))
import paper
import session_store
from session_archive import SessionArchive


class Plans:
 def __init__(self,db,snapshot):self.db=db;self.live=snapshot
 def verify(self,plan):
  assert isinstance(plan.get('tasks'),list) and len(plan['tasks'])<=500
  return plan


with tempfile.TemporaryDirectory(prefix='pulse-archive-070-') as name:
 root=Path(name);db=sqlite3.connect(':memory:')
 db.execute('CREATE TABLE shelf(sid TEXT PRIMARY KEY,kind TEXT,payload TEXT)')
 db.execute('CREATE TABLE archives(rev INTEGER PRIMARY KEY,payload TEXT)')
 plan=paper.sample();plan['title']='SYNTHETIC';plan['tasks']=plan['tasks'][:2]
 plan['manual']=[t['id'] for t in plan['tasks']]
 sid='a'*32
 snapshot=dict(sid=sid,kind='live',updated='2031-01-01 09:00:00',rev=1,plan=plan,removed=[],
               clocks=dict(device=None,elapsed=None),lifecycle=dict(phase='running',startedAt='2031-01-01T01:00:00Z'))
 plans=Plans(db,snapshot);audit=[];backups=root/'backups';backups.mkdir()
 def backup(label):return label+'.sqlite'
 archive=SessionArchive(root,plans,backup,audit.append,backups)
 # A canonical ID retains leading zeroes. Neither lookup accepts a filename
 # or a case-folded alias in place of the exact ID issued by the center.
 zero='0'*31+'a'
 assert archive.path(zero)==archive.imported/(zero+'.sqlite')
 for invalid in (None,0,'',zero.upper(),zero+'\n',zero+'.sqlite',zero[1:]):
  for lookup in (archive.path,lambda key:archive.recover({'id':key})):
   try:lookup(invalid)
   except ValueError:pass
   else:raise AssertionError('Noncanonical archive ID accepted')
 active=archive.folder/(sid+'.sqlite')
 session_store.new_file(active,snapshot)
 assert archive.execute(dict(op='session-list'))['sessions']==[]
 try:archive.execute(dict(op='session-open',id='live'))
 except ValueError:pass
 else:raise AssertionError('active run reviewed')
 export=archive.execute(dict(op='session-export',id='live'))
 content=base64.b64decode(export['base64'],validate=True)
 assert content.startswith(b'SQLite format 3\0') and hashlib.sha256(content).hexdigest()==export['sha256']
 print('active export consistent')

 ended=copy.deepcopy(snapshot);ended['rev']=2;ended['lifecycle']=dict(phase='ended',startedAt=snapshot['lifecycle']['startedAt'],endedAt='2031-01-01T02:00:00Z',reason='done')
 with contextlib.closing(sqlite3.connect(active)) as live_db, live_db:
  session_store.append(live_db,'',ended,'QA','finish',session_store.now())
 plans.live=ended
 index=archive.execute(dict(op='session-list'))
 assert len(index['sessions'])==1 and index['sessions'][0]['protected'] and index['sessions'][0]['phase']=='ended'
 review=archive.execute(dict(op='session-open',id='live'))
 assert review['readonly'] and len(review['frames'])==2 and review['snapshot']['lifecycle']['phase']=='ended'
 assert archive.execute(dict(op='session-frame',id=sid,index=0))['snapshot']['lifecycle']['phase']=='running'
 try:archive.execute(dict(op='session-preview',action='delete-session',ids=[sid]))
 except ValueError:pass
 else:raise AssertionError('displayed run can be deleted')
 assert archive.execute(dict(op='session-import',base64=export['base64']))['duplicate'] is False
 print('ended view protected and frame access valid')

 # Import of an identical ended file is deduplicated by its verified content.
 finished=archive.execute(dict(op='session-export',id=sid))
 duplicate=archive.execute(dict(op='session-import',base64=finished['base64']))
 assert duplicate['duplicate'] and duplicate['id']==sid

 other=copy.deepcopy(ended);other['sid']='b'*32
 otherpath=root/'other.sqlite';session_store.new_file(otherpath,other,action='finish')
 external=base64.b64encode(otherpath.read_bytes()).decode('ascii')
 imported=archive.execute(dict(op='session-import',base64=external))
 imported_id=imported['id']
 assert imported['duplicate'] is False and archive.path(imported_id).parent==archive.imported
 assert archive.execute(dict(op='session-import',base64=external))['id']==imported_id
 assert archive.execute(dict(op='session-open',id=imported_id))['frames'][0]['action']=='finish'
 assert archive.execute(dict(op='session-frame',id=imported_id,index=0))['snapshot']['sid']==other['sid']
 print('v2 imported rebuilt, deduplicated and reviewable')

 legacy=copy.deepcopy(ended);legacy['sid']='c'*32;legacy['kind']='old'
 removed_task=legacy['plan']['tasks'].pop(0)
 legacy['plan']['manual']=[x['id'] for x in legacy['plan']['tasks']]
 legacy['removed']=[dict(task=removed_task,index=0,position=0,kind='archived')]
 legacy_id=archive.create(legacy,'legacy')
 legacy_data=archive.execute(dict(op='session-export',id=legacy_id))['base64']
 legacy_copy=archive.execute(dict(op='session-import',base64=legacy_data))
 assert legacy_copy['duplicate'] and legacy_copy['id']==legacy_id
 reviewed=archive.execute(dict(op='session-open',id=legacy_id))['snapshot']
 assert reviewed['plan']['tasks'][0]['name']==legacy['plan']['tasks'][0]['name']
 assert reviewed['removed'][0]['task']['id']==removed_task['id']
 print('v1 archive read-only compatibility')

 preview=archive.execute(dict(op='session-preview',action='clear-sessions'))
 assert preview['count']==3 and all(x['id']!=sid for x in preview['items'])
 archive.execute(dict(op='session-clear',token=preview['token']))
 assert archive.path(sid).exists() and not archive.path(imported_id).exists()
 trash=archive.execute(dict(op='session-list'))['trash']
 assert len(trash)==3
 recovered=archive.execute(dict(op='session-recover',id=next(x['id'] for x in trash if x['originalId']==imported_id)))
 assert recovered['id']==imported_id and archive.path(imported_id).parent==archive.imported
 assert archive.execute(dict(op='session-open',id=imported_id))['readonly']
 print('clear excludes displayed run, recovery valid')

 # Corrupt or unsupported files cannot prevent a valid session being listed.
 damaged=archive.imported/('f'*32+'.sqlite');damaged.write_bytes(b'not SQLite')
 entries=archive.execute(dict(op='session-list'))['sessions']
 assert any(x['id']==sid for x in entries) and any(x['id']=='f'*32 and x.get('invalid') for x in entries)
 db.close()
print('archive-070 PASS')
