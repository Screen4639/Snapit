# Watch the GitHub repo for approved updates and publish them to the shared Dropbox folder.
# Run once:            pwsh -File watch-github.ps1
# Install as a task:   pwsh -File watch-github.ps1 -Install     (checks every 10 minutes while you're logged in)
# Remove the task:     pwsh -File watch-github.ps1 -Uninstall
#
# Safety rules: only fast-forwards the local 'main' to origin/main (never merges or rewrites), refuses if
# you have uncommitted local changes, and only follows the branch you approved changes into.
# Because origin/main only changes when YOU merge a pull request, nothing reaches the teammate unapproved.
param([switch]$Install, [switch]$Uninstall, [int]$EveryMinutes = 10)

$ErrorActionPreference = 'Stop'
$repo = $PSScriptRoot
$task = 'SnapIt GitHub Watcher'
$log  = Join-Path $repo 'watch-github.log'
function Log($m) { "$(Get-Date -Format s)  $m" | Tee-Object -FilePath $log -Append | Write-Host }

if ($Uninstall) { Unregister-ScheduledTask -TaskName $task -Confirm:$false; Write-Host "Removed '$task'."; exit 0 }
if ($Install) {
  $pwsh = (Get-Command pwsh).Source
  $action  = New-ScheduledTaskAction -Execute $pwsh -Argument "-NoProfile -WindowStyle Hidden -File `"$PSCommandPath`""
  $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes $EveryMinutes)
  Register-ScheduledTask -TaskName $task -Action $action -Trigger $trigger -Force | Out-Null
  Write-Host "Installed '$task': checks GitHub every $EveryMinutes minutes."; exit 0
}

try {
  Set-Location $repo
  $branch = 'main'
  if ((git rev-parse --abbrev-ref HEAD) -ne $branch) { Log "Not on $branch; skipping."; exit 0 }
  # push.ps1 bumps the version in manifest.json after each publish; that is the only edit the watcher
  # makes itself, so discard it (the Dropbox copy keeps the higher number). Anything else = your work.
  $dirty = @(git status --porcelain | Where-Object { $_ -notmatch 'manifest\.json$' })
  if ($dirty.Count) { Log 'Local uncommitted changes; skipping so nothing is overwritten.'; exit 0 }
  git checkout -- manifest.json

  git fetch origin $branch --quiet
  if ($LASTEXITCODE) { Log 'Fetch failed (offline or auth); will retry.'; exit 0 }

  $local = git rev-parse HEAD
  $remote = git rev-parse "origin/$branch"
  if ($local -eq $remote) { exit 0 }                                   # nothing new
  git merge-base --is-ancestor $local $remote
  if ($LASTEXITCODE) { Log 'Local main has commits GitHub does not (or history was rewritten); not touching it.'; exit 0 }

  $summary = git log --oneline "$local..$remote"
  git merge --ff-only $remote --quiet
  Log "Updated to $($remote.Substring(0,7)):`n$summary"
  & (Join-Path $repo 'push.ps1') | ForEach-Object { Log $_ }
} catch { Log "Error: $_" }
