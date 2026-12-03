# SnapIt on GitHub

## Who can change it
- The repo is **public**: anyone can read it, fork it and open a pull request.
- Only people with **write access** can push or merge. Keep the collaborator list empty and that is only the owner.
- `main` is protected: changes go through a pull request, with no force-push or deletion.
  Reading the diff and clicking Merge is the approval step.
- Settings > Actions > General: keep "Require approval for first-time contributors" on.
- Never add collaborators or deploy keys with write access unless you mean to.
- Review every PR carefully, including changes to `manifest.json` permissions and `watch-github.ps1`/`push.ps1`,
  because whatever is merged is auto-published to the teammate.
- No license file means all rights reserved; add one (e.g. MIT) if you want others to reuse the code.

## How updates reach the teammate
`GitHub main  ->  watch-github.ps1 (this PC)  ->  push.ps1  ->  Dropbox  ->  extension self-reloads`

`watch-github.ps1` fast-forwards only, skips if there are local uncommitted edits, and logs to
`watch-github.log`. Install it with `pwsh -File watch-github.ps1 -Install`.

## Setup (once)
1. `gh auth status` should show your own account (`gh auth login` otherwise).
2. Create `push.config.txt` with the shared folder path (git-ignored, stays off GitHub).
3. `pwsh -File setup-github.ps1 -Repo SnapIt`   (add `-Visibility private` for a private repo)
4. `pwsh -File watch-github.ps1 -Install`
