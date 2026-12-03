# Push SnapIt to the shared Dropbox folder that teammates load unpacked in Brave.
# Usage:  pwsh -File push.ps1
# If anything changed since the last push and the version wasn't bumped, the patch version is
# bumped automatically (1.3.0 -> 1.3.1). That version change is what tells installed copies to reload.

$ErrorActionPreference = 'Stop'
$src  = $PSScriptRoot
# Destination folder is read from push.config.txt (one line, git-ignored) so the path stays out of the public repo.
$cfg  = Join-Path $PSScriptRoot 'push.config.txt'
if (-not (Test-Path $cfg)) { throw "Create push.config.txt containing the shared folder path." }
$dest = (Get-Content $cfg -Raw).Trim()
$include = '*.js', '*.html', '*.png', '*.json', 'README.txt'

New-Item -ItemType Directory -Force $dest | Out-Null

function Get-AppFiles($dir) { Get-ChildItem -Path "$dir\*" -File -Include $include }
function Get-Version($file) {
  if (Test-Path $file) { [version]((Get-Content $file -Raw | ConvertFrom-Json).version) } else { $null }
}

# Has anything changed since the last push?
$changed = @(Get-AppFiles $src | Where-Object {
  $d = Join-Path $dest $_.Name
  -not (Test-Path $d) -or (Get-FileHash $_.FullName).Hash -ne (Get-FileHash $d).Hash
}).Count -gt 0
$removed = @(Get-AppFiles $dest | Where-Object { -not (Test-Path (Join-Path $src $_.Name)) })

$srcManifest = Join-Path $src 'manifest.json'
$local  = Get-Version $srcManifest
$shared = Get-Version (Join-Path $dest 'manifest.json')

if (-not $changed -and -not $removed.Count) { Write-Host "Nothing to push (shared copy is already $local)."; exit 0 }

if ($shared -and $local -le $shared) {
  $new = [version]::new($shared.Major, $shared.Minor, $shared.Build + 1)
  $text = (Get-Content $srcManifest -Raw) -replace '("version"\s*:\s*")[^"]+(")', "`${1}$new`${2}"
  [IO.File]::WriteAllText($srcManifest, $text)
  Write-Host "Bumped version $local -> $new"
  $local = $new
}

# Copy everything except manifest.json first, then the manifest last, so installed copies
# don't see the new version (and reload) before the rest of the files are in place.
Get-AppFiles $src | Where-Object Name -ne 'manifest.json' | Copy-Item -Destination $dest -Force
$removed | Remove-Item -Force
Copy-Item $srcManifest -Destination $dest -Force

Write-Host "Pushed SnapIt $local to $dest"
