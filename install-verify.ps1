param([Parameter(Mandatory=$true)][ValidatePattern("^[a-z0-9-]+$")][string]$Run)
$ErrorActionPreference="Stop"
Set-Location $PSScriptRoot
$folder=Join-Path "$PSScriptRoot\qa" $Run
if(Test-Path -LiteralPath $folder){throw 'Fresh verification directory required'}
New-Item -ItemType Directory -Path $folder |Out-Null
$files=@{control="AIT-Pulse";manager="AIT-Pulse-Server";standalone="AIT-Pulse-Board"}
foreach($k in 'control','manager','standalone'){
 $f=Get-Item -LiteralPath ("dist/"+$files[$k]+"-0.5.4-x64-Setup.exe")
 $dst=Join-Path $folder $k
 $proc=Start-Process -FilePath $f.FullName -ArgumentList "/S /VERIFYONLY /D=$dst" -WindowStyle Hidden -Wait -PassThru
 if($proc.ExitCode -ne 0){throw "Install $k exit $($proc.ExitCode)"}
 $manifest=Get-Content -LiteralPath "runtime-$k.sha" -Encoding utf8
 foreach($line in $manifest){
  $expected,$name=$line -split ' ',2
  if((Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $dst $name)).Hash -ne $expected){throw "Hash mismatch $name"}
 }
 $apps=@($files[$k]+'.exe')
 if($k -eq 'manager'){$apps+='AIT-Pulse-Worker.exe'}
 foreach($bin in $apps){
  if((Get-FileHash -LiteralPath (Join-Path $dst $bin)).Hash -ne (Get-FileHash -LiteralPath (Join-Path 'binaries' $bin)).Hash){throw "App mismatch $bin"}
 }
 $c=(Get-ChildItem -LiteralPath $dst -Recurse -File).Count
 if($c -ne ($manifest.Count + $apps.Count + 1)){throw "Unexpected file count $c"}
 Write-Output "$k PASS $c files including uninstaller"
}

