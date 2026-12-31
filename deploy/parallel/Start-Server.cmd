@echo off
setlocal
powershell.exe -NoLogo -NoProfile -File "%~dp0Start-Parallel.ps1" -Role Server
if errorlevel 1 pause
