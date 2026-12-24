param(
  [string]$Run='public',
  [string]$WorkRoot=(Join-Path $PSScriptRoot '.staging')
)
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$env:PULSE_BUILD="0.5.0-$Run"
& ./build.ps1 -RunTests
$stage=Join-Path $WorkRoot "$Run-session"
python -X utf8 stage.py $stage
if($LASTEXITCODE){throw 'staging'}
$env:CARGO_TARGET_DIR=(Resolve-Path host/target).Path
pwsh -NoProfile -File "$stage/build-user.ps1"
if($LASTEXITCODE){throw 'session build'}
$portable=Join-Path $WorkRoot "$Run-portable"
python -X utf8 qa/pack.py $portable $stage
if($LASTEXITCODE){throw 'portable staging'}
python -X utf8 package.py
if($LASTEXITCODE){throw 'setup build'}
Copy-Item -LiteralPath package.py,setup.nsi -Destination $stage
Push-Location $stage
try{
 $env:PULSE_USER_SETUP='1'
 python -X utf8 package.py manager
 if($LASTEXITCODE){throw 'user setup build'}
}finally{Pop-Location;Remove-Item Env:PULSE_USER_SETUP -ErrorAction SilentlyContinue}
Copy-Item -LiteralPath (Join-Path $stage 'dist/AIT-Pulse-Server-0.5.0-x64-Setup.exe') -Destination 'dist/AIT-Pulse-Server-User-0.5.0-x64-Setup.exe'
& ./install-verify.ps1 -Run $Run
