import ctypes as c,sys,json
from ctypes import wintypes as w
u=c.windll.user32
items=[]
@c.WINFUNCTYPE(w.BOOL,w.HWND,w.LPARAM)
def f(hwnd,lparam):
 pid=w.DWORD()
 u.GetWindowThreadProcessId(w.HWND(hwnd),c.byref(pid))
 if pid.value==int(sys.argv[1]):
  title=c.create_unicode_buffer(200)
  u.GetWindowTextW(w.HWND(hwnd),title,200)
  if title.value.startswith('AIT Pulse Server'):
   items.append([int(hwnd),bool(u.IsWindowVisible(w.HWND(hwnd)))])
 return True
u.EnumWindows(f,0)
print(json.dumps(items))
