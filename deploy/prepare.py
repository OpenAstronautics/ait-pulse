"""Build a narrow image context without any Windows runtime, TLS material or schedules."""
from pathlib import Path
import hashlib
import shutil
import sys
root=Path(__file__).resolve().parents[1]
dst=Path(sys.argv[1]).resolve()
dst.mkdir(parents=True,exist_ok=False)
for filename in ['requirements-linux.txt','Dockerfile','container.py','compose.yaml']:
    shutil.copy2(root/'deploy'/filename,dst)
for filename in ['NOTICE','LICENSE']:
    shutil.copy2(root/filename,dst)
entries=(root/'runtime-manager.sha').read_text('utf8').splitlines()
if not any(line.endswith(' access.py') for line in entries):raise SystemExit('Rebuild manager payload before staging')
for line in entries:
    digest,key=line.split(' ',1)
    if key.startswith(('runtime/','server-extra/')):continue
    target=dst/'app'/key
    target.parent.mkdir(parents=True,exist_ok=True)
    source=root/'app'/key
    if hashlib.sha256(source.read_bytes()).hexdigest()!=digest:raise SystemExit('Stale payload: '+key)
    shutil.copy2(source,target)
(dst/'wheels').mkdir()
