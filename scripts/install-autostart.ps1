# Registers a Windows scheduled task that keeps the arena (scripts/host.ps1) running while you are logged in.
# Run once:  powershell -ExecutionPolicy Bypass -File scripts\install-autostart.ps1
# Remove:    Unregister-ScheduledTask -TaskName "Among LLMs arena" -Confirm:$false
$name = "Among LLMs arena"
$script = Join-Path $PSScriptRoot "host.ps1"
$user = "$env:USERDOMAIN\$env:USERNAME"
$sys32 = Join-Path $env:SystemRoot "System32"

# conhost --headless runs PowerShell with no window at all. Started directly, Windows 11 hands the
# console to Windows Terminal, where -WindowStyle Hidden does not reliably hide it, and closing that
# window stops the arena.
$action = New-ScheduledTaskAction -Execute (Join-Path $sys32 "conhost.exe") `
  -Argument "--headless `"$(Join-Path $sys32 'WindowsPowerShell\v1.0\powershell.exe')`" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$script`""
$atLogon = New-ScheduledTaskTrigger -AtLogOn -User $user
$atLogon.Delay = "PT30S"
# Watchdog: every 5 minutes, start the arena again if it is not running (it crashed, or the start at
# login failed). While it runs, MultipleInstances IgnoreNew skips these.
$watchdog = New-ScheduledTaskTrigger -Once -At (Get-Date).Date -RepetitionInterval (New-TimeSpan -Minutes 5)
# No time limit: the default 72 hours would stop the server after three days.
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
  -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $name -Action $action -Trigger $atLogon, $watchdog -Settings $settings -Principal $principal -Force | Out-Null
"Registered '$name': starts the arena 30 seconds after $user logs in, and every 5 minutes starts it again if it is not running."
