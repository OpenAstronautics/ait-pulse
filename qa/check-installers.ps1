param([Parameter(Mandatory)][string]$Distribution,[Parameter(Mandatory)][string]$UserStage)
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot\..
# The NSIS verification path only extracts files to a new, empty destination.
$base=Join-Path $PWD ('.staging\extract-'+[guid]::NewGuid().ToString('N'))
[IO.Directory]::CreateDirectory($base)|Out-Null
foreach($role in @('control','standalone','manager','user')){
    $title=@{control='AIT-Pulse';standalone='AIT-Pulse-Board';manager='AIT-Pulse-Server';user='AIT-Pulse-Server-User'}[$role]
    $hostName=if($role -eq 'user'){'AIT-Pulse-Server'}else{$title}
    $pkg=Join-Path $Distribution "Installers\$title-0.6.6-x64-Setup.exe"
    $dir=Join-Path $base $role
    if((Test-Path -LiteralPath $dir) -or $dir.Contains(' ')){throw 'Use a new extraction destination without spaces'}
    $test=Start-Process -WindowStyle Hidden -FilePath $pkg -ArgumentList @('/S','/VERIFYONLY',"/D=$dir") -PassThru -Wait
    if($test.ExitCode -ne 0){throw "NSIS verification $role failed $($test.ExitCode)"}
    $manifest=if($role -eq 'user'){Join-Path $UserStage 'runtime-manager.sha'}else{"runtime-$role.sha"}
    $bin=if($role -eq 'user'){Join-Path $UserStage 'binaries'}else{'binaries'}
    $rows=Get-Content -Encoding utf8 -LiteralPath $manifest
    foreach($line in $rows){
        $hash,$rel=$line.Split(' ',2)
        if((Get-FileHash -LiteralPath (Join-Path $dir $rel)).Hash -ne $hash){throw "$role $rel mismatch"}
    }
    $hosts=@("$hostName.exe")
    if($role -eq 'manager'){$hosts+='AIT-Pulse-Worker.exe'}
    foreach($file in $hosts){
        if((Get-FileHash -LiteralPath (Join-Path $dir $file)).Hash -ne (Get-FileHash -LiteralPath (Join-Path $bin $file)).Hash){throw "$file mismatch"}
    }
    $count=(Get-ChildItem -LiteralPath $dir -File -Recurse).Count
    if($count -ne ($rows.Count+$hosts.Count+1)){throw "Unexpected file count $role $count"}
    Write-Output "$role NSIS VERIFYONLY passed $($rows.Count) files and $($hosts.Count) host(s)"
}
