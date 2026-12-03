# One-time: create the PUBLIC GitHub repo, push this project, and lock down 'main'.
# Usage:  pwsh -File setup-github.ps1 -Repo SnapIt
# Needs the GitHub CLI signed in as YOU (gh auth status). Re-run safe.
param([string]$Repo = 'SnapIt', [ValidateSet('public','private')][string]$Visibility = 'public')
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

$owner = gh api user --jq .login
Write-Host "Signed in to GitHub as: $owner"
if ((Read-Host "Create $Visibility repo $owner/$Repo as this account? (y/n)") -ne 'y') { exit 1 }

(Get-Content .github/CODEOWNERS -Raw) -replace '@OWNER', "@$owner" | Set-Content .github/CODEOWNERS -NoNewline
if (git status --porcelain) { git add -A; git commit -m "Set code owner" | Out-Null }

# Replace any personal email in local history with GitHub's noreply address before publishing.
$id = gh api user --jq .id
git config user.name $owner
git config user.email "$id+$owner@users.noreply.github.com"
git rebase -r --root --exec "git commit --amend --reset-author --no-edit" | Out-Null

gh repo create "$owner/$Repo" --$Visibility --source . --remote origin --push

# Protect main: changes only through a pull request, no force-push, no deleting the branch.
# Anyone can fork and open a PR, but only people with write access can merge; with no collaborators that is only you.
$rules = @{
  required_status_checks = $null
  enforce_admins = $true
  required_pull_request_reviews = @{ require_code_owner_reviews = $false; required_approving_review_count = 0 }
  restrictions = $null
  allow_force_pushes = $false
  allow_deletions = $false
} | ConvertTo-Json -Depth 5
$rules | gh api -X PUT "repos/$owner/$Repo/branches/main/protection" --input - | Out-Null
if ($LASTEXITCODE) { Write-Warning "Branch protection was refused - check Settings > Branches on GitHub." }
Write-Host "Done: https://github.com/$owner/$Repo"
