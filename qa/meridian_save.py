"""Handle only the synthetic QA process's Save As dialog."""
import ctypes as c
import sys,time
from ctypes import wintypes as w
from pathlib import Path
pid=int(sys.argv[1])
dst=Path(sys.argv[2]).resolve()
assert dst.parent.parent==Path(__file__).resolve().parent and dst.parent.name.startswith('case')
assert dst.suffix in ('.aitseq','.aitprofile') and not dst.exists()
u=c.windll.user32
def cls(hwnd):
 b=c.create_unicode_buffer(80)
 u.GetClassNameW(w.HWND(hwnd),b,len(b))
 return b.value
def enum(parent):
 found=[]
 @c.WINFUNCTYPE(w.BOOL,w.HWND,w.LPARAM)
 def cb(hw,_):
  owner=w.DWORD()
  u.GetWindowThreadProcessId(w.HWND(hw),c.byref(owner))
  if owner.value==pid and u.IsWindowVisible(w.HWND(hw)):found.append(hw)
  return True
 if parent:u.EnumChildWindows(w.HWND(parent),cb,0)
 else:u.EnumWindows(cb,0)
 return found
for _ in range(220):
 for dlg in enum(None):
  if cls(dlg)!='#32770':continue
  children=enum(dlg)
  edits=[h for h in children if cls(h)=='Edit' and cls(u.GetParent(w.HWND(h))) in ('ComboBox','ComboBoxEx32')]
  button=[h for h in children if cls(h)=='Button' and u.GetDlgCtrlID(w.HWND(h))==1]
  if len(edits)!=1 or len(button)!=1:continue
  if not u.SendMessageW(w.HWND(edits[0]),12,0,c.c_wchar_p(str(dst))):continue
  time.sleep(.1)
  u.PostMessageW(w.HWND(button[0]),0xF5,0,0)
  sys.exit(0)
 time.sleep(.09)
raise SystemExit('No matching Save As dialog found')
