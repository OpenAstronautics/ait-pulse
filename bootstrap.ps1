param(
  [string]$VendorDir = '',
  [string]$SharedRoot = '',
  [switch]$Offline
)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$spec = Get-Content -LiteralPath libraries.json -Raw | ConvertFrom-Json
$folder = New-Item -ItemType Directory -Path vendor -Force

function Verify-Archive($path, $pkg) {
  if (!(Test-Path -LiteralPath $path)) { throw "Missing archive: $path" }
  $item = Get-Item -LiteralPath $path
  if ($item.Length -ne $pkg.bytes) { throw "Size mismatch for $($pkg.file): got $($item.Length), expected $($pkg.bytes)" }
  $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash.ToLowerInvariant()
  if ($hash -ne $pkg.sha256.ToLowerInvariant()) { throw "SHA-256 mismatch for $($pkg.file): got $hash, expected $($pkg.sha256)" }
}

foreach ($pair in $spec.packages.PSObject.Properties) {
  $repoName = $pair.Name
  $pkg = $pair.Value
  $dest = Join-Path $folder.FullName $pkg.file
  if ($VendorDir) {
    $src = Join-Path $VendorDir $pkg.file
    Verify-Archive $src $pkg
    Copy-Item -LiteralPath $src -Destination $dest -Force
  } elseif ($SharedRoot -or (!$Offline -and !$pkg.url)) {
    if ($SharedRoot) {
      $repoPath = Join-Path $SharedRoot $repoName
    } else {
      # Keep LF bytes even on Windows. Only build the revision pinned by libraries.json.
      $sources = New-Item -ItemType Directory -Force -Path (Join-Path $folder.FullName '.sources')
      $repoPath = Join-Path $sources.FullName "$repoName-$($pkg.commit)"
      if (!(Test-Path -LiteralPath $repoPath)) {
        git -c core.autocrlf=false clone --config core.autocrlf=false --depth 1 --single-branch --branch "v$($pkg.version)" -- $pkg.repository $repoPath
        if ($LASTEXITCODE) { throw "Cannot obtain $repoName v$($pkg.version)" }
      }
    }
    $head = git -C $repoPath rev-parse HEAD
    if ($LASTEXITCODE -or $head -ne $pkg.commit) { throw "Unexpected $repoName revision. Expected $($pkg.commit)" }
    $changes = git -C $repoPath status --porcelain
    if ($LASTEXITCODE -or $changes) { throw "Use a clean checkout of $repoName at $($pkg.commit)" }
    Push-Location $repoPath
    try {
      $install = @('ci','--ignore-scripts','--no-audit','--no-fund')
      if ($Offline) { $install += '--offline' }
      npm @install
      if ($LASTEXITCODE) { throw "npm ci failed in $repoName" }
      npm test
      if ($LASTEXITCODE) { throw "npm test failed in $repoName" }
      npm pack --pack-destination $folder.FullName
      if ($LASTEXITCODE) { throw "npm pack failed in $repoName" }
    } finally { Pop-Location }
    Verify-Archive $dest $pkg
  } else {
    if ($Offline -or !$pkg.url) {
      Verify-Archive $dest $pkg
    } else {
      Write-Output "Downloading $($pkg.file) from $($pkg.url)..."
      Invoke-WebRequest -Uri $pkg.url -OutFile $dest
      Verify-Archive $dest $pkg
    }
  }
}

$ciArgs = @('ci', '--no-audit', '--no-fund')
if ($Offline) { $ciArgs += '--offline' }
npm @ciArgs
if ($LASTEXITCODE) { throw 'npm ci failed for ait-pulse' }
New-Item -ItemType Directory -Force host/icons | Out-Null
Copy-Item -LiteralPath app/assets/brand/ait-pulse.ico -Destination host/icons/icon.ico -Force
Write-Output 'AIT Pulse shared frontend dependencies verified and ready.'
