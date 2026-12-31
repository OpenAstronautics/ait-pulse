param([string[]]$Products=@('control','standalone','manager'),[switch]$RunTests,[switch]$CheckDesktop)
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$env:PULSE_BUILD=if($env:PULSE_BUILD){$env:PULSE_BUILD}else{'0.7.2-public'}
node bundle.mjs
if($LASTEXITCODE){throw 'shared frontend build failed'}
New-Item -Force -ItemType Directory -Path 'binaries','host/icons'|Out-Null
Get-ChildItem -LiteralPath app/web -Filter '*.js'|ForEach-Object {node --check $_.FullName;if($LASTEXITCODE){throw "syntax error: $_"}}
& "$env:WINDIR/Microsoft.NET/Framework64/v4.0.30319/csc.exe" /nologo /target:exe /platform:x64 /optimize+ /reference:System.ServiceProcess.dll /win32icon:app/assets/brand/server.ico /out:binaries/AIT-Pulse-Worker.exe PulseService.cs
if($LASTEXITCODE){throw 'Service host compile failed'}
if (Get-Command python -ErrorAction SilentlyContinue) { python -X utf8 payload.py } else { py -X utf8 payload.py }
if($LASTEXITCODE){throw 'manifest failed'}
$files=@{control='AIT-Pulse';standalone='AIT-Pulse-Board';manager='AIT-Pulse-Server'}
$icons=@{control='ait-pulse';standalone='board';manager='server'}
try{
foreach($product in $Products){
 $env:PULSE_PRODUCT=$product
 $icon=Join-Path 'app/assets/brand' ($icons[$product]+'.ico')
 Copy-Item -LiteralPath $icon -Destination 'host/icons/icon.ico' -Force
 $env:TAURI_CONFIG=(@{productName=$files[$product];identifier="org.openastronautics.ait-pulse.$product"}|ConvertTo-Json -Compress)
 $log="rust-$product.log"
 if($RunTests -and $product -eq 'control'){
  cargo test --locked --release --manifest-path host/Cargo.toml *> rust-test.log
  if($LASTEXITCODE){throw 'Rust test failed'}
 }
 cargo build --locked --release --manifest-path host/Cargo.toml *> $log
 if($LASTEXITCODE){Get-Content $log -Tail 14;throw "cargo $product failed"}
 $dest=Join-Path 'binaries' ($files[$product]+'.exe')
 Copy-Item -LiteralPath (Join-Path $(if($env:CARGO_TARGET_DIR){$env:CARGO_TARGET_DIR}else{'host/target'}) 'release/ait-pulse.exe') -Destination $dest -Force
 Write-Output "Built $dest"
 if($product -eq 'control'){
  Copy-Item -LiteralPath $dest -Destination app/AIT-Pulse.exe -Force
  if($CheckDesktop){node qa/desktop.cjs *> native.log;Get-Content native.log -Encoding utf8 | Select-String 'PASS|ERROR|Timeout|at C:|exit'}
 }
}
}finally{Copy-Item -LiteralPath 'app/assets/brand/ait-pulse.ico' -Destination 'host/icons/icon.ico' -Force;Remove-Item Env:PULSE_PRODUCT,Env:TAURI_CONFIG -ErrorAction SilentlyContinue}
