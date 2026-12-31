"""Synthetic-only checks for portable session archive isolation and deletion guards."""
import base64, hashlib, json, sqlite3, sys, tempfile
from pathlib import Path

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'app'))
from session_archive import SessionArchive
from paper import sample

class Plans:
 def __init__(self,db):self.db=db
 def verify(self,plan):
  if not isinstance(plan.get('tasks'),list) or len(plan['tasks'])>500:raise ValueError('invalid plan')
  return plan

with tempfile.TemporaryDirectory(prefix='pulse-session-qa-') as name:
 folder=Path(name);db=sqlite3.connect(folder/'pulse.sqlite')
 db.execute('CREATE TABLE shelf(sid TEXT PRIMARY KEY,kind TEXT,payload TEXT)')
 db.execute('CREATE TABLE archives(rev INTEGER PRIMARY KEY,payload TEXT)')
 db.execute('CREATE TABLE versions(rev INTEGER PRIMARY KEY,payload TEXT)')
 db.execute('CREATE TABLE metadata(k TEXT PRIMARY KEY,v TEXT)')
 plan=sample();plan['title']='SYNTHETIC ONLY';plan['tasks']=plan['tasks'][:2];plan['manual']=[t['id'] for t in plan['tasks']]
 sid='a'*32;draft='b'*32;live='c'*32
 snap=dict(sid=sid,kind='archived',rev=5,updated='2026-12-01 00:00:00',plan=plan,clocks=dict(device=None,elapsed=None),
           prefs={'private_service_config':'must-not-export'},sourceRef={'workspace':'must-not-export'},log=[{'actor':'must-not-export'}])
 db.execute('INSERT INTO shelf VALUES(?,?,?)',(sid,'archived',json.dumps(snap)))
 db.execute('INSERT INTO shelf VALUES(?,?,?)',(draft,'draft',json.dumps(dict(snap,sid=draft,kind='draft'))))
 db.execute('INSERT INTO versions VALUES(?,?)',(1,json.dumps(dict(snap,sid=live,kind='live'))))
 db.execute('INSERT INTO archives VALUES(?,?)',(5,json.dumps(dict(snap,kind='old'))))
 db.commit();backups=folder/'backups';backups.mkdir();audits=[]
 def backup(prefix):
  path=backups/(prefix+'.sqlite');out=sqlite3.connect(path);db.backup(out);out.close();return path.name
 archive=SessionArchive(folder,Plans(db),backup,audits.append,backups)
 listed=archive.execute({'op':'session-list'})
 assert {x['id'] for x in listed['sources']}=={'shelf:'+sid,'revision:5'}
 assert listed['sessions']==[]
 direct=archive.execute({'op':'session-export','sourceId':'revision:5'})
 assert base64.b64decode(direct['base64']).startswith(b'SQLite format 3\x00')
 ident=archive.execute({'op':'session-save','sourceId':'shelf:'+sid})['id']
 opened=archive.execute({'op':'session-open','id':ident})
 assert opened['readonly'] and len(opened['snapshot']['plan']['tasks'])==2
 assert 'prefs' not in opened['snapshot'] and 'sourceRef' not in opened['snapshot'] and 'log' not in opened['snapshot']
 exported=archive.execute({'op':'session-export','id':ident});content=base64.b64decode(exported['base64'])
 assert hashlib.sha256(content).hexdigest()==exported['sha256']
 # Current centers deduplicate a reimport of an identical legacy snapshot.
 duplicate=archive.execute({'op':'session-import','base64':exported['base64']})
 assert duplicate['duplicate'] and duplicate['id']==ident and duplicate['readonly']
 # The independent revision export remains readable if the saved file is damaged.
 other=archive.execute({'op':'session-import','base64':direct['base64']})
 assert not other['duplicate']
 imported=other['id']
 assert imported!=ident and archive.execute({'op':'session-open','id':imported})['readonly']
 try:archive.execute({'op':'session-import','base64':base64.b64encode(b'not SQLite').decode()})
 except ValueError:pass
 else:raise AssertionError('non SQLite accepted')
 # A stale preview cannot delete a file whose bytes changed.
 preview=archive.execute({'op':'session-preview','action':'delete-session','ids':[ident]})
 with archive.path(ident).open('r+b') as stream:stream.write(b'X')
 try:archive.execute({'op':'session-delete','token':preview['token']})
 except ValueError:pass
 else:raise AssertionError('stale preview accepted')
 # Damaged files do not prevent healthy archives from being listed/exported.
 assert any(x['id']==imported for x in archive.execute({'op':'session-list'})['sessions'])
 assert any(x['id']==ident and x.get('invalid') for x in archive.execute({'op':'session-list'})['sessions'])
 archive.execute({'op':'session-export','id':imported})
 preview=archive.execute({'op':'session-preview','action':'delete-session','ids':[imported]})
 result=archive.execute({'op':'session-delete','token':preview['token']})
 assert result['deleted']==1 and (backups/result['backups'][0]).exists()
 preview=archive.execute({'op':'session-preview','action':'clear-sessions'})
 result=archive.execute({'op':'session-clear','token':preview['token']})
 assert result['deleted']==1 and (backups/result['backups'][0]).exists()
 # Clear historical sources only; live and draft are never selected.
 preview=archive.execute({'op':'session-preview','action':'delete-source','ids':['shelf:'+sid]})
 db.execute('UPDATE shelf SET payload=? WHERE sid=?',(json.dumps(dict(snap,updated='2026-12-02 00:00:00')),sid));db.commit()
 try:archive.execute({'op':'session-delete','token':preview['token']})
 except ValueError:pass
 else:raise AssertionError('stale source preview accepted')
 preview=archive.execute({'op':'session-preview','action':'clear-sources'})
 result=archive.execute({'op':'session-clear','token':preview['token']})
 assert result['deleted']==2 and (backups/result['backups'][0]).exists()
 assert db.execute('SELECT count(*) FROM shelf WHERE kind="draft"').fetchone()[0]==1
 assert db.execute('SELECT count(*) FROM versions').fetchone()[0]==1
 assert db.execute('SELECT count(*) FROM archives').fetchone()[0]==0
 db.close()
print('session archive 0.6.6: OK')
