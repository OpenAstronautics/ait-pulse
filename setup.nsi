Unicode true
!include "MUI2.nsh"
!include "x64.nsh"
!include "FileFunc.nsh"
Name "AIT Pulse 0.5.6"
OutFile "AIT-Pulse-0.5.6-x64-Setup.exe"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\AIT Pulse"
SetCompressor /SOLID lzma
SetCompressorDictSize 24
VIProductVersion 0.5.6.0
VIAddVersionKey "ProductName" "AIT Pulse"
VIAddVersionKey "FileDescription" "AIT Pulse Desktop x64"
VIAddVersionKey "FileVersion" "0.5.6"
VIAddVersionKey "LegalCopyright" "AIT Software Collection"
!define MUI_ICON "host\icons\icon.ico"
!define MUI_UNICON "host\icons\icon.ico"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\AIT-Pulse.exe"
!define MUI_FINISHPAGE_RUN_TEXT "$(LaunchLabel)"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "SimpChinese"
LangString LaunchLabel ${LANG_ENGLISH} "Launch AIT Pulse"
LangString LaunchLabel ${LANG_SIMPCHINESE} "打开 AIT Pulse"
LangString IsRunning ${LANG_ENGLISH} "Close AIT Pulse before continuing."
LangString IsRunning ${LANG_SIMPCHINESE} "请先退出正在运行的 AIT Pulse，然后重试。"
LangString Need64 ${LANG_ENGLISH} "This build requires 64-bit Windows."
LangString Need64 ${LANG_SIMPCHINESE} "请在 64 位 Windows 系统上使用此版本。"
LangString NeedEdge ${LANG_ENGLISH} "Install Microsoft Edge WebView2 Runtime for x64 and try again. This installer works offline."
LangString NeedEdge ${LANG_SIMPCHINESE} "未检测到 Microsoft Edge WebView2 运行时。请安装 x64 离线运行时后重试。安装程序不会联网。"
LangString SetupFailed ${LANG_ENGLISH} "Installation failed. Check permissions and disk space. For a service installation, also check Windows services and service.log."
LangString SetupFailed ${LANG_SIMPCHINESE} "安装失败。请检查目录权限和剩余空间，服务版还需检查 Windows 服务和 service.log。"
!define WV "SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
!define UA "Software\Microsoft\Windows\CurrentVersion\Uninstall\AITPulse"
!macro CheckRunning
 System::Call 'kernel32::OpenMutexW(i 0x100000,i 0,w "Local\AITPulse.Collection.Desktop.02")p.r0'
 StrCmp $0 0 notbusy
 System::Call 'kernel32::CloseHandle(p r0)'
 MessageBox MB_ICONEXCLAMATION|MB_OK "$(IsRunning)" /SD IDOK
 SetErrorLevel 11
 Abort
 notbusy:
!macroend
Function .onInit
 IfSilent 0 checkbusy
 ${GetParameters} $0
 ClearErrors
 ${GetOptions} $0 "/VERIFYONLY" $1
 IfErrors checkbusy
 IfFileExists "$INSTDIR\AIT-Pulse.exe" checkbusy verifynew
 checkbusy:
 !insertmacro CheckRunning
 verifynew:
 ${IfNot} ${RunningX64}
  MessageBox MB_OK "$(Need64)" /SD IDOK
  SetErrorLevel 12
  Abort
 ${EndIf}
 SetRegView 32
 ReadRegStr $0 HKLM "${WV}" "pv"
 StrCmp $0 "" usercheck
 StrCmp $0 "0.0.0.0" usercheck ok
 usercheck:
 ReadRegStr $0 HKCU "${WV}" "pv"
 StrCmp $0 "" missing
 StrCmp $0 "0.0.0.0" missing ok
 missing:
 MessageBox MB_ICONEXCLAMATION|MB_OK "$(NeedEdge)" /SD IDOK
 SetErrorLevel 13
 Abort
 ok:
 SetRegView 64
FunctionEnd
Section "AIT Pulse"
 SetShellVarContext current
 SetOutPath "$INSTDIR"
 File /r "app\*.*"
 WriteUninstaller "$INSTDIR\卸载 AIT Pulse.exe"
 IfSilent 0 shortcuts
 ${GetParameters} $0
 ClearErrors
 ${GetOptions} $0 "/VERIFYONLY" $1
 IfErrors shortcuts
 Goto done
 shortcuts:
 CreateShortCut "$SMPROGRAMS\AIT Pulse.lnk" "$INSTDIR\AIT-Pulse.exe"
 CreateShortCut "$DESKTOP\AIT Pulse.lnk" "$INSTDIR\AIT-Pulse.exe"
 WriteRegStr HKCU "${UA}" "DisplayName" "AIT Pulse 测试指挥看板"
 WriteRegStr HKCU "${UA}" "DisplayVersion" "0.5.6"
 WriteRegStr HKCU "${UA}" "DisplayIcon" "$INSTDIR\AIT-Pulse.exe"
 WriteRegStr HKCU "${UA}" "InstallLocation" "$INSTDIR"
 WriteRegStr HKCU "${UA}" "UninstallString" '"$INSTDIR\卸载 AIT Pulse.exe"'
 done:
SectionEnd
Function un.onInit
 !insertmacro CheckRunning
FunctionEnd
Section "Uninstall"
 SetRegView 64
 SetShellVarContext current
 ReadRegStr $0 HKCU "${UA}" "InstallLocation"
 StrCmp $0 "$INSTDIR" 0 payload
 Delete "$DESKTOP\AIT Pulse.lnk"
 Delete "$SMPROGRAMS\AIT Pulse.lnk"
 DeleteRegKey HKCU "${UA}"
 payload:
 !include "unfiles.nsh"
 Delete "$INSTDIR\卸载 AIT Pulse.exe"
 RMDir "$INSTDIR"
SectionEnd
