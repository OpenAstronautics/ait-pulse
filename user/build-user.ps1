$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
if(!$env:CARGO_TARGET_DIR){$env:CARGO_TARGET_DIR=Join-Path $PSScriptRoot 'host/target'}
$env:PULSE_PRODUCT='manager'
$env:TAURI_CONFIG=(@{productName='AIT-Pulse-Server-User';identifier='org.openastronautics.ait-pulse.usercenter'}|ConvertTo-Json -Compress)
Copy-Item -LiteralPath 'app/assets/brand/server.ico' -Destination 'host/icons/icon.ico' -Force
try {
  node --check app/web/manager.js
  if($LASTEXITCODE){throw 'manager syntax'}
  if (Get-Command python -ErrorAction SilentlyContinue) { python -B -X utf8 payload.py } else { py -B -X utf8 payload.py }
  if($LASTEXITCODE){throw 'manifest'}
  cargo test --locked --release --manifest-path host/Cargo.toml *> user-rust-test.log
  if($LASTEXITCODE){throw 'Rust tests'}
  cargo build --locked --release --manifest-path host/Cargo.toml *> user-build.log
  if($LASTEXITCODE){throw 'Build'}
  New-Item -ItemType Directory -Path binaries -Force|Out-Null
  Copy-Item -LiteralPath (Join-Path $env:CARGO_TARGET_DIR "release/ait-pulse.exe") -Destination 'binaries/AIT-Pulse-Server.exe' -Force
  Get-FileHash -LiteralPath 'binaries/AIT-Pulse-Server.exe'
} finally {
 Remove-Item Env:PULSE_PRODUCT,Env:TAURI_CONFIG -ErrorAction SilentlyContinue
}

