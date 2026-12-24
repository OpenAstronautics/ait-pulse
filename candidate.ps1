param(
  [string]$Run='public',
  [string]$WorkRoot=(Join-Path $PSScriptRoot '.staging')
)
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$env:PULSE_BUILD="0.4.3-$Run"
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
& ./install-verify.ps1 -Run $Run
