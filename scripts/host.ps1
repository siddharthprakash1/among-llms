# Runs the production arena (npm run host) with its output in logs/.
# The "Among LLMs arena" task from install-autostart.ps1 runs this at login and whenever the arena
# is not running; it also works by hand.
# If node_modules or the build is missing (say, after a disk cleanup), it reinstalls and rebuilds first:
# without node_modules, npm falls back to any global next, which starts but serves only error pages.
$repo = Split-Path -Parent $PSScriptRoot
$logs = Join-Path $repo "logs"
New-Item -ItemType Directory -Force -Path $logs | Out-Null
$setupLog = Join-Path $logs "setup.log"

function Note([string]$msg) {
  "[{0}] {1}" -f (Get-Date -Format s), $msg | Add-Content -LiteralPath $setupLog
}

# The console this script runs in (the task's headless conhost). Stopping the task ends only that
# console: npm and the Next.js server would keep running without it and keep holding port 3000.
$console = Get-Process -Id (Get-CimInstance Win32_Process -Filter "ProcessId=$PID").ParentProcessId -ErrorAction SilentlyContinue
if ($console) { $null = $console.Handle }  # hold a handle, so a reused process id cannot fool HasExited

# Ends a process and everything it started, children first. A child must have started after its
# parent, so a reused process id never matches an unrelated program. (Not taskkill: once the
# console is gone, a console program cannot start reliably.)
function Stop-Tree([int]$id, [datetime]$since) {
  Get-CimInstance Win32_Process -Filter "ParentProcessId=$id" | Where-Object { $_.CreationDate -ge $since } |
    ForEach-Object { Stop-Tree $_.ProcessId $_.CreationDate }
  Stop-Process -Id $id -Force -ErrorAction SilentlyContinue
}

# Runs npm with output in logs/<name>.out.log and logs/<name>.err.log; returns its exit code.
# If the console goes away (the task was stopped), ends npm and everything it started, then exits.
function Invoke-Npm([string[]]$npmArgs, [string]$name) {
  $p = Start-Process -FilePath "npm.cmd" -ArgumentList $npmArgs -WorkingDirectory $repo -NoNewWindow -PassThru `
    -RedirectStandardOutput (Join-Path $logs "$name.out.log") `
    -RedirectStandardError (Join-Path $logs "$name.err.log")
  $null = $p.Handle  # without an open handle, ExitCode stays empty once the process ends
  while (-not $p.WaitForExit(5000)) {
    if ($console -and $console.HasExited) {
      Stop-Tree $p.Id $p.StartTime
      Note "the task was stopped: ended npm $($npmArgs -join ' ')"
      exit 0
    }
  }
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

# Each run logs to its own logs/host-<date>-<time>.*.log files, so a restart never erases what an
# earlier run printed; only the newest 20 runs are kept.
$run = "host-" + (Get-Date -Format "yyyyMMdd-HHmmss")
Get-ChildItem -LiteralPath $logs -Filter "host-*.log" | Sort-Object LastWriteTime -Descending |
  Select-Object -Skip 40 | Remove-Item -Force
Note "starting the arena (output in logs/$run.out.log and logs/$run.err.log)"
exit (Invoke-Npm @("run", "host") $run)
