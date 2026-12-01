# Runs the production arena (npm run host) with its output in logs/.
# The "Among LLMs arena" task from install-autostart.ps1 runs this at login; it also works by hand.
# If node_modules or the build is missing (say, after a disk cleanup), it reinstalls and rebuilds first:
# without node_modules, npm falls back to any global next, which starts but serves only error pages.
$repo = Split-Path -Parent $PSScriptRoot
$logs = Join-Path $repo "logs"
New-Item -ItemType Directory -Force -Path $logs | Out-Null
$setupLog = Join-Path $logs "setup.log"

function Note([string]$msg) {
  "[{0}] {1}" -f (Get-Date -Format s), $msg | Add-Content -LiteralPath $setupLog
}

# Runs npm with output in logs/<name>.out.log and logs/<name>.err.log; returns its exit code.
function Invoke-Npm([string[]]$npmArgs, [string]$name) {
  $p = Start-Process -FilePath "npm.cmd" -ArgumentList $npmArgs -WorkingDirectory $repo -NoNewWindow -Wait -PassThru `
    -RedirectStandardOutput (Join-Path $logs "$name.out.log") `
    -RedirectStandardError (Join-Path $logs "$name.err.log")
  return $p.ExitCode
}

$installed = { Test-Path (Join-Path $repo "node_modules\next\package.json") }
if (-not (& $installed)) {
  for ($try = 1; $try -le 5 -and -not (& $installed); $try++) {
    Note "node_modules is missing: npm ci (attempt $try of 5)"
    if ((Invoke-Npm @("ci") "npm-ci") -ne 0) { Start-Sleep -Seconds 30 }  # right after login the network may not be up yet
  }
  if (-not (& $installed)) { Note "npm ci failed (see logs/npm-ci.err.log); not starting"; exit 1 }
}
if (-not (Test-Path (Join-Path $repo ".next\BUILD_ID"))) {
  Note "the build is missing: npm run build"
  if ((Invoke-Npm @("run", "build") "build") -ne 0) { Note "build failed (see logs/build.err.log); not starting"; exit 1 }
}

Note "starting the arena"
exit (Invoke-Npm @("run", "host") "host")
