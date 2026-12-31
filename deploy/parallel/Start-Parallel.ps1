param([Parameter(Mandatory)][ValidateSet('Server','Control','Board')][string]$Role)
$ErrorActionPreference='Stop'
# Apply overrides only to this child process and its descendants.
$roles=@{
    Server=@('02-AIT-Pulse-Server-User','AIT-Pulse-Server.exe')
    Control=@('01-AIT-Pulse','AIT-Pulse.exe')
    Board=@('03-AIT-Pulse-Board','AIT-Pulse-Board.exe')
}
$base=Join-Path $env:LOCALAPPDATA 'OpenAstronautics\AIT-Pulse-Parallel\0.7.2'
$private=Join-Path $base $Role
$bin=Join-Path (Join-Path $PSScriptRoot 'Portable') $roles[$Role][0]
$exe=Join-Path $bin $roles[$Role][1]
if(!(Test-Path -LiteralPath $exe -PathType Leaf)){throw "Missing portable application: $exe"}
if(!(Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion')){throw 'Windows required'}
$env:LOCALAPPDATA=$private
$env:APPDATA=Join-Path $private 'Roaming'
$env:WEBVIEW2_USER_DATA_FOLDER=Join-Path $private 'WebView2'
foreach($dir in @($private,$env:APPDATA,$env:WEBVIEW2_USER_DATA_FOLDER)){
    [IO.Directory]::CreateDirectory($dir)|Out-Null
}
if($Role -eq 'Server'){
    $data=Join-Path $private 'AIT-Pulse\UserServer'
    [IO.Directory]::CreateDirectory($data)|Out-Null
    $settings=Join-Path $data 'service.json'
    if(!(Test-Path -LiteralPath $settings)){
        $listener=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0)
        try {
            $listener.Start()
            $port=$listener.LocalEndpoint.Port
        } finally { $listener.Stop() }
        $config=@{bind='127.0.0.1';mode='mdns';label='pulse-01';domain='';port=$port;interval=60;retention=48}
        $content=[Text.Encoding]::UTF8.GetBytes(($config | ConvertTo-Json -Compress))
        $file=[IO.File]::Open($settings,[IO.FileMode]::CreateNew)
        try { $file.Write($content,0,$content.Length) } finally { $file.Close() }
    }
}
$process=Start-Process -FilePath $exe -WorkingDirectory $bin -PassThru
Write-Output "AIT Pulse 0.7.2 parallel $Role PID $($process.Id)"
