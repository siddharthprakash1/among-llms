# Runs the production arena (npm run host) with its output in logs/.
# The "Among LLMs arena" task from install-autostart.ps1 runs this at login; it also works by hand.
# Needs a build first (npm run build).
$repo = Split-Path -Parent $PSScriptRoot
$logs = Join-Path $repo "logs"
New-Item -ItemType Directory -Force -Path $logs | Out-Null
Start-Process -FilePath "npm.cmd" -ArgumentList "run", "host" -WorkingDirectory $repo `
  -RedirectStandardOutput (Join-Path $logs "host.out.log") `
  -RedirectStandardError (Join-Path $logs "host.err.log") `
  -NoNewWindow -Wait
