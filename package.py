from pathlib import Path
from payload import roles,sha
import subprocess,sys,os
nsis=Path(os.environ['LOCALAPPDATA'])/'tauri/NSIS-3.13/makensis.exe'
dist=Path('dist');dist.mkdir(exist_ok=True)
user_setup=os.environ.get('PULSE_USER_SETUP')=='1'
titles={'control':'AIT Pulse','manager':'AIT Pulse Server','standalone':'AIT Pulse Board'}
icons={'control':'ait-pulse','manager':'server','standalone':'board'}
def package(role):
 exe=roles[role];name=titles[role];admin=role=='manager' and not user_setup
 if role=='manager' and user_setup:name='AIT Pulse Server (User)'
 mutex='Local\\AITPulse.Collection.Desktop.02'+('' if role=='control' else '.'+role)
 source=Path('setup.nsi').read_text('utf-8-sig')
 head=source[:source.index('Function .onInit')].replace('AIT Pulse 0.5.8',name+' 0.5.8').replace('AIT-Pulse-0.5.8-x64-Setup.exe',f'dist\\{exe}-0.5.8-x64-Setup.exe').replace('"ProductName" "AIT Pulse"','"ProductName" "'+name+'"').replace('"FileDescription" "AIT Pulse Desktop x64"','"FileDescription" "'+name+' Desktop x64"').replace('$LOCALAPPDATA\\Programs\\AIT Pulse',('$PROGRAMFILES64\\' if admin else '$LOCALAPPDATA\\Programs\\')+name).replace('host\\icons\\icon.ico','app\\assets\\brand\\'+icons[role]+'.ico').replace('Local\\AITPulse.Collection.Desktop.02',mutex).replace('AIT-Pulse.exe',exe+'.exe').replace('打开 AIT Pulse','打开 '+name).replace('Launch AIT Pulse','Launch '+name).replace('Close AIT Pulse','Close '+name).replace('退出正在运行的 AIT Pulse','退出正在运行的 '+name).replace('Uninstall\\AITPulse','Uninstall\\'+exe.replace('-','')+('User' if role=='manager' and user_setup else ''))
 head+=r'''
Var Verify
!define APP "@TITLE@"
!define BIN "@BIN@.exe"
!define UN "卸载 @TITLE@.exe"
!define SH "@TITLE@.lnk"
!define REG @REG@
!define CONTEXT @CTX@
@ADMINMACRO@
Function .onInit
 StrCpy $Verify "0"
 IfSilent 0 normal
 #{GetParameters} $0
 ClearErrors
 #{GetOptions} $0 "/VERIFYONLY" $1
 IfErrors normal
 IfFileExists "$INSTDIR\*.*" reject
 StrCpy $Verify "1"
 Goto checkarch
 reject:
 SetErrorLevel 17
 Abort
 normal:
 @ADMINCALL@
 !insertmacro CheckRunning
 checkarch:
'''
 head+=source[source.index(' \u0024{IfNot}'):source.index('Section "AIT Pulse"')]
 head+=r'''
Section "#{APP}"
 SetShellVarContext #{CONTEXT}
 @SERVICEPRE@
 SetOutPath "$INSTDIR"
 SetOverwrite on
 ClearErrors
 !include "payload-@ROLE@.nsh"
 IfErrors installerror
 WriteUninstaller "$INSTDIR\#{UN}"
 StrCmp $Verify "1" done
 @SERVICESTART@
 CreateShortCut "$SMPROGRAMS\#{SH}" "$INSTDIR\#{BIN}"
 CreateShortCut "$DESKTOP\#{SH}" "$INSTDIR\#{BIN}"
 WriteRegStr #{REG} "#{UA}" "DisplayName" "#{APP}"
 WriteRegStr #{REG} "#{UA}" "DisplayVersion" "0.5.8"
 WriteRegStr #{REG} "#{UA}" "DisplayIcon" "$INSTDIR\#{BIN}"
 WriteRegStr #{REG} "#{UA}" "InstallLocation" "$INSTDIR"
 WriteRegStr #{REG} "#{UA}" "UninstallString" '"$INSTDIR\#{UN}"'
 Goto done
 installerror:
 MessageBox MB_OK|MB_ICONSTOP "$(SetupFailed)" /SD IDOK
 SetErrorLevel 21
 Abort
 done:
SectionEnd
Function un.onInit
 SetRegView 64
 @UNADMIN@
 !insertmacro CheckRunning
FunctionEnd
Section "Uninstall"
 SetShellVarContext #{CONTEXT}
 ReadRegStr $0 #{REG} "#{UA}" "InstallLocation"
 StrCmp $0 "$INSTDIR" 0 payload
 @SERVICEDELETE@
 Delete "$DESKTOP\#{SH}"
 Delete "$SMPROGRAMS\#{SH}"
 DeleteRegKey #{REG} "#{UA}"
 @AUTORUN@
 payload:
 !include "remove-@ROLE@.nsh"
 Delete "$INSTDIR\#{UN}"
 RMDir "$INSTDIR"
SectionEnd
'''
 adminmacro=r'''
!macro Elevate PATH
 UserInfo::GetAccountType
 Pop $0
 StrCmp $0 "Admin" elevated
 ClearErrors
 ExecShellWait "runas" "#{PATH}" "" SW_SHOWNORMAL $1
 IfErrors denied
 SetErrorLevel $1
 Quit
 denied:
 SetErrorLevel 5
 Abort
 elevated:
!macroend
'''
 pre=r'''
 StrCmp $Verify "1" copyfiles
 nsExec::ExecToLog '"$SYSDIR\sc.exe" query AITPulseServer'
 Pop $0
 StrCmp $0 "0" 0 copyfiles
 nsExec::ExecToLog '"$SYSDIR\sc.exe" stop AITPulseServer'
 Pop $0
 Sleep 2600
 copyfiles:
'''
 start=r'''
 CreateDirectory "$APPDATA\AIT Pulse Server"
 nsExec::ExecToLog '"$SYSDIR\icacls.exe" "$APPDATA\AIT Pulse Server" /inheritance:r /grant:r "*S-1-5-18:(OI)(CI)F" "*S-1-5-32-544:(OI)(CI)F" "*S-1-5-19:(OI)(CI)M"'
 Pop $0
 StrCmp $0 "0" 0 installerror
 nsExec::ExecToLog '"$SYSDIR\sc.exe" query AITPulseServer'
 Pop $0
 StrCmp $0 "0" existing
 nsExec::ExecToLog '"$SYSDIR\sc.exe" create AITPulseServer binPath= "\$\"$INSTDIR\AIT-Pulse-Worker.exe\$\"" start= auto obj= "NT AUTHORITY\LocalService" DisplayName= "AIT Pulse Server"'
 Goto registered
 existing:
 nsExec::ExecToLog '"$SYSDIR\sc.exe" config AITPulseServer binPath= "\$\"$INSTDIR\AIT-Pulse-Worker.exe\$\"" start= auto obj= "NT AUTHORITY\LocalService"'
 registered:
 Pop $0
 StrCmp $0 "0" 0 installerror
 nsExec::ExecToLog '"$SYSDIR\sc.exe" description AITPulseServer "AIT Pulse 中心服务，提供受控的测试日同步、只读看板和备份。"'
 Pop $0
 nsExec::ExecToLog '"$SYSDIR\sc.exe" failure AITPulseServer reset= 86400 actions= restart/10000/restart/30000/restart/60000'
 Pop $0
 nsExec::ExecToLog '"$SYSDIR\sc.exe" start AITPulseServer'
 Pop $0
 StrCmp $0 "0" 0 installerror
'''
 delete=r'''
 nsExec::ExecToLog '"$SYSDIR\sc.exe" stop AITPulseServer'
 Pop $0
 Sleep 2100
 nsExec::ExecToLog '"$SYSDIR\sc.exe" delete AITPulseServer'
 Pop $0
'''
 for key,val in {'TITLE':name,'BIN':exe,'ROLE':role,'REG':'HKLM' if admin else 'HKCU','CTX':'all' if admin else 'current','ADMINMACRO':adminmacro if admin else '','ADMINCALL':'!insertmacro Elevate "$EXEPATH"' if admin else '','UNADMIN':'!insertmacro Elevate "$INSTDIR\\#{UN}"' if admin else '','SERVICEPRE':pre if admin else '','SERVICESTART':start if admin else '','SERVICEDELETE':delete if admin else '','AUTORUN':r'DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "AITPulseBoard"' if role=='standalone' else ''}.items():
  head=head.replace('@'+key+'@',val)
 head=head.replace('#{',chr(36)+'{')
 paths={}
 for line in Path('runtime-'+role+'.sha').read_text('utf8').splitlines():
  check,n=line.split(' ',1);f=Path('app')/n;assert sha(f)==check,n;paths[n]=f
 paths[exe+'.exe']=Path('binaries')/(exe+'.exe')
 if admin:paths['AIT-Pulse-Worker.exe']=Path('binaries/AIT-Pulse-Worker.exe')
 ins=[];un=[];dirs=set();prev=''
 for rel,path in sorted(paths.items(),key=lambda x:(str(x[1].parent),x[0])):
  r=Path(rel);dir=str(r.parent)
  if prev!=dir:ins.append('SetOutPath "$INSTDIR'+('' if dir=='.' else '\\'+dir)+'"');prev=dir
  ins.append('File "'+str(path)+'"');un.append('Delete "$INSTDIR\\'+str(r)+'"')
  dirs.update(str(p) for p in r.parents if str(p)!='.')
 ins.append('SetOutPath "$INSTDIR"')
 un+=['RMDir "$INSTDIR\\'+n+'"' for n in sorted(dirs,key=len,reverse=True)]
 for k,lines in [('payload',ins),('remove',un)]:Path(k+'-'+role+'.nsh').write_text('\n'.join(lines)+'\n','utf-8-sig')
 f=Path('setup-'+role+'.nsi');f.write_text(head,'utf-8-sig')
 with Path(role+'-nsis.log').open('wb') as log:subprocess.run([str(nsis),'/V2',str(f)],stdout=log,stderr=subprocess.STDOUT,check=True)
 print('NSIS',role,len(paths),flush=True)
if __name__=='__main__':
 for k in sys.argv[1:] or roles:package(k)

