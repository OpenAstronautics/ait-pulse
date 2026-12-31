"""Cross-version complete bundle check using synthetic data and two local application payloads."""
from pathlib import Path
from contextlib import closing
import json, sqlite3, tempfile, sys
from importlib.util import spec_from_file_location, module_from_spec

def load(prefix, folder, module):
    spec=spec_from_file_location(prefix+module, folder/(module+'.py'))
    obj=module_from_spec(spec)
    spec.loader.exec_module(obj)
    return obj

def test(old, new):
    sys.path.insert(0,str(new))
    a=load('old',old,'session_backup')
    b=load('new',new,'session_backup')
    before=load('old',old,'session_store')
    after=load('new',new,'session_store')
    for name,src,target,reader in (('071_to_072',a,b,after),('072_to_071',b,a,before)):
        with tempfile.TemporaryDirectory(prefix='pulse-compat-backup-') as tmp:
            root=Path(tmp)
            live=dict(sid='2'*32,kind='live',rev=3,plan=dict(tasks=[dict(name='Synthetic task',status=1)]),lifecycle=dict(phase='running'))
            folder=root/'sessions'
            folder.mkdir()
            (root/'imported').mkdir()
            before.new_file(folder/(live['sid']+'.sqlite'),live)
            before.new_file(root/'imported'/('7'*32+'.sqlite'),dict(live,sid='6'*32))
            bundle=root/'bundle.sqlite'
            with closing(sqlite3.connect(root/'catalog.sqlite')) as db:
                db.executescript("CREATE TABLE versions(rev INTEGER PRIMARY KEY,payload TEXT);CREATE TABLE requests(actor TEXT,k TEXT,digest TEXT,answer TEXT,PRIMARY KEY(actor,k));")
                with db:
                    db.execute('INSERT INTO versions VALUES(?,?)',(3,json.dumps(live)))
                    db.execute('INSERT INTO requests VALUES(?,?,?,?)',('QA','test-request','demo',live['sid']))
                src.create_backup(db,root,bundle,**({'marker':lambda:(live['sid'],False,0)} if src is b else {}))
            dst=root/'restored'
            dst.mkdir()
            with closing(sqlite3.connect(dst/'catalog.sqlite')) as restored:
                s=target.restore_backup(restored,dst,bundle,lambda p:None)
                reader.Recorder(restored).hydrate(s)
                assert s==live
                assert restored.execute('SELECT answer FROM requests WHERE k=?',('test-request',)).fetchone()==(live['sid'],)
                assert reader.read_session(dst/'imported'/('7'*32+'.sqlite'),verify_all=True)['snapshot']['sid']=='6'*32
                assert restored.execute('PRAGMA integrity_check').fetchone()==('ok',)
            print('PASS',name,'catalog, live recording, imported recording, receipt and integrity')

if __name__=='__main__':test(Path(sys.argv[1]).resolve(),Path(sys.argv[2]).resolve())
