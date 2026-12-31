@echo off
setlocal
powershell.exe -NoLogo -NoProfile -File "%~dp0Start-Parallel.ps1" -Role Board
if errorlevel 1 pause
