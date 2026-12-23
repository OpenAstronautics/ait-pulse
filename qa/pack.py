
from pathlib import Path as P
import sys,shutil,hashlib,subprocess
dst=P(sys.argv[1]);worker=P(sys.argv[2])
for role,name,dirname in [('control','AIT-Pulse','01-AIT-Pulse'),('manager','AIT-Pulse-Server','02-AIT-Pulse-Server-User'),('standalone','AIT-Pulse-Board','03-AIT-Pulse-Board')]:
 root=worker if role=='manager' else P('.')
 target=dst/dirname
 for line in (root/('runtime-'+role+'.sha')).read_text(encoding="utf8").splitlines():
  h,f=line.split(' ',1);src=root/'app'/f
  assert hashlib.sha256(src.read_bytes()).hexdigest()==h
  (target/f).parent.mkdir(exist_ok=True,parents=True)
  shutil.copy2(src,target/f)
 shutil.copy2(root/'binaries'/(name+'.exe'),target)
 print(name,'OK')

