
"""Build both editions from one clean product payload plus the session-only host."""
from pathlib import Path
import hashlib,shutil,sys,subprocess,os,json
from payload import roles,sha
dst=Path(sys.argv[1]).resolve();dst.mkdir(exist_ok=True,parents=True)
for sub in ['host','app']:
 shutil.copytree(sub,dst/sub,dirs_exist_ok=True,ignore=shutil.ignore_patterns('target','gen','*.exe' if sub=='host' else 'AIT-Pulse.exe','__pycache__'))
for file,target in {'bridge.py':'app','server.py':'app','native.rs':'host/src','manager.js':'app/web','manager.html':'app/web','build-user.ps1':'.'}.items():
 shutil.copy2(Path('user')/file,dst/target/file)
shutil.copy2('payload.py',dst)

