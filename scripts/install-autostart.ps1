# Registers a Windows scheduled task that starts the arena (scripts/host.ps1) when you log in.
# Run once:  powershell -ExecutionPolicy Bypass -File scripts\install-autostart.ps1
# Remove:    Unregister-ScheduledTask -TaskName "Among LLMs arena" -Confirm:$false
$name = "Among LLMs arena"
$script = Join-Path $PSScriptRoot "host.ps1"
$user = "$env:USERDOMAIN\$env:USERNAME"

$action = New-ScheduledTaskAction -Execute "powershell.exe" `
  -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$script`""
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
$trigger.Delay = "PT30S"
# The default 72-hour limit would stop the server after three days; restart it if it crashes.
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
  -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
"Registered '$name': starts the arena 30 seconds after $user logs in."
