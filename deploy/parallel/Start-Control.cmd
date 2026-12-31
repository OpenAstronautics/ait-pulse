@echo off
setlocal
powershell.exe -NoLogo -NoProfile -File "%~dp0Start-Parallel.ps1" -Role Control
if errorlevel 1 pause
