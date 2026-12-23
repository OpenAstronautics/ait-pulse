$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$number = 0
foreach ($line in Get-Content -LiteralPath (Join-Path $root 'SHA256SUMS.txt') -Encoding UTF8) {
 if ($line -notmatch '^([0-9a-f]{64})  (.+)$') {throw 'Invalid checksum list'}
 $expected = $Matches[1]
 $name = $Matches[2]
 $p = [IO.Path]::GetFullPath((Join-Path $root $name))
 if (!$p.StartsWith($root + '\',[StringComparison]::OrdinalIgnoreCase)) {throw 'Invalid path'}
 if ((Get-FileHash -Algorithm SHA256 -LiteralPath $p).Hash -ne $expected) {throw "Mismatch: $name"}
 $number++
}
if ($number -lt 10) {throw 'Incomplete file list'}
Write-Output "PASS $number files. OS: $([Environment]::OSVersion.Version) x64: $([Environment]::Is64BitOperatingSystem)"
if ([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port -contains 8443) {Write-Output 'TCP port 8443 already in use. Check active center before starting a second process.'}
