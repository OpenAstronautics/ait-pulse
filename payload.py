from pathlib import Path
import hashlib
base=Path('app')
roles={'control':'AIT-Pulse','manager':'AIT-Pulse-Server','standalone':'AIT-Pulse-Board'}
common={'boot.js','time.js','time.css','about.html','shared.js','shared.css','desktop.css','style.css','shell.css','next.css','platform.js','i18n.js','field.css','replay.js','replay.css'}
pages={'manager':common|{'manager.js','admin.css','manager.html','intranet.css','intranet.js','session-archive.js','session-archive.css','center-art.svg'},'standalone':common|{'board.js','app.js','field-view.js','board.html','connection.js','lifecycle.js','lifecycle.css'},'control':common|{'entry-time.js','app.js','field-view.js','board.js','board.html','connection.js','settings.js','workspace.js','library.js','tools.js','field-tools.js','control.html','control.js','files.js','lifecycle.js','lifecycle.css'}}
# Only reviewed application assets can accompany the runtime.
product={'clockrun.py','siteclock.py','THIRD-PARTY.txt','access.py','bridge.py','center.py','session_archive.py','session_store.py','session_backup.py','paper.py','plans.py','field.py','mcp.py','server.py',
         'samples/demo.aitprofile','samples/demo.json','templates/AIT-Pulse-工作内容空表.xlsx'}
product.update(f'assets/brand/{brand}.{ext}' for brand in ('ait-pulse','board','server') for ext in ('ico','svg'))
product.update(f'assets/brand/png/ait-pulse-{size}.png' for size in (16,20,24,32,40,48,64,128,256))
def files(role):
 required=product|{'web/'+name for name in pages[role]}
 if role=='manager':required.update('web/'+n for n in pages['control']);required.update('web/'+n for n in ('app.js','field-view.js','board.js','board.html','login.html','login.js'))
 for n in sorted(required):
  if not (base/n).is_file():raise FileNotFoundError(n)
  yield n
 for folder in (['runtime','server-extra'] if role=='manager' else ['runtime']):
  for f in sorted((base/folder).rglob('*')):
   if not f.is_file() or '__pycache__' in f.parts or 'bin' in f.parts:continue
   if f.suffix.lower() in {'.pyc','.exe','.log','.lock','.ndjson','.sqlite','.sqlite3','.db','.pem','.key','.pfx','.zip','.aitprofile','.aitseq','.xlsx'}:continue
   if f.name.lower() in ('.lock','direct_url.json','.env','manager.json','service.json','desktop.json'):continue
   yield f.relative_to(base).as_posix()
 yield 'runtime/python.exe'
def sha(f):
 with f.open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()
if __name__=='__main__':
 for role in roles:
  names=sorted(set(files(role)));Path('runtime-'+role+'.sha').write_text(''.join(sha(base/n)+' '+n+'\n' for n in names),'utf8');print(role,len(names))
