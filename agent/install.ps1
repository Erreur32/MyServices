# MyServices agent installer for Windows (run in an elevated PowerShell).
#
#   Set-ExecutionPolicy Bypass -Scope Process -Force
#   $env:MSV_URL   = 'http://<myservices>:8090'
#   $env:MSV_CODE  = '<one-time code made by MyServices>'
#   iex (iwr "$env:MSV_URL/agent/install.ps1" -UseBasicParsing).Content
#
# The code works once, for 15 minutes: it is exchanged for the token of this PC, which is never shown ($env:MSV_TOKEN still gives a token directly).
# Plain http beyond the local network or a VPN is refused, the token would cross the internet unencrypted: $env:MSV_ALLOW_HTTP = '1' accepts it.
# A MyServices without a domain, on its HTTPS port for agents: $env:MSV_CERT = '<SHA-256 of its certificate>', the only one then accepted.
# New scripts offered by MyServices: $env:MSV_UPDATES = '1' accepts them, '0' refuses them (this command is then the only way to update).
# Not given: a new install refuses them, an agent already there keeps its choice (installed before this option: it accepts).
# Health of the physical disks (wear, errors, temperature, hours): $env:MSV_SMART = '1' reads it, '0' stops; not given, the choice already made is kept.
# Backup folders listed by the agent (names, sizes, dates, never the content): $env:MSV_BACKUP_DIRS = 'D:\Backups,E:\Save' (full folders, commas between);
# $env:MSV_BACKUPS = '0' stops; neither given, the folders already set are kept. MyServices can never ask for another folder.
# Uninstall: .\install.ps1 -Uninstall   (or set $env:MSV_UNINSTALL = '1' before the iex line)
# Re-running is safe: it downloads the agent again and renews the config and the scheduled task.
param(
  [string]$Url = $env:MSV_URL,
  [string]$Token = $env:MSV_TOKEN,
  [string]$Code = $env:MSV_CODE,
  [int]$Minutes = 5,
  [switch]$Uninstall
)
$ErrorActionPreference = 'Stop'
$Dir = Join-Path $env:ProgramData 'MyServices-Agent'
$TaskName = 'MyServices Agent'

function Die($msg) { Write-Host "x $msg" -ForegroundColor Red; exit 1 }
function Ok($msg) { Write-Host "+ $msg" -ForegroundColor Green }

#__PINNED__

$admin = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $admin.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Die 'Run this in an elevated PowerShell (right-click -> Run as administrator).'
}

if ($Uninstall -or $env:MSV_UNINSTALL -eq '1') {
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
  if (Test-Path $Dir) { Remove-Item $Dir -Recurse -Force }
  Ok 'MyServices agent removed (revoke its token in MyServices: Settings -> Agents).'
  exit 0
}

if ($Url -notmatch '^https?://[^\s/]+$') { Die "Bad MyServices address: '$Url' (expected http://host:port, no trailing path)" }
# Same rule in install.sh
$LocalHost = '^(localhost|[^.\[]+|.*\.(lan|local|home|internal|ts\.net)|10\.[0-9.]+|127\.[0-9.]+|192\.168\.[0-9.]+|169\.254\.[0-9.]+|172\.(1[6-9]|2[0-9]|3[01])\.[0-9.]+|100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.[0-9.]+|\[(fc|fd|fe[89ab])[^]]*\]|\[::1\])$'
$Server = ([regex]'^https?://(\[[^]]+\]|[^:/]+)').Match($Url).Groups[1].Value
if ($Url -like 'http://*' -and $env:MSV_ALLOW_HTTP -ne '1' -and $Server -notmatch $LocalHost) {  # NOSONAR S5332: this line refuses it
  Die "Refused: plain http to $Server would send the agent token unencrypted across the internet. Use https or a VPN address, or set `$env:MSV_ALLOW_HTTP = '1'."
}
if ($Code -and $Code -notmatch '^msv_code_[A-Za-z0-9_-]+$') { Die 'Bad code: it must start with msv_code_' }
if (-not $Code -and $Token -notmatch '^msv_agent_[A-Za-z0-9_-]+$') { Die 'Bad token: it must start with msv_agent_' }
$Cert = [string]$env:MSV_CERT
if ($Cert -and ($Cert -notmatch '^[0-9a-f]{64}$' -or $Url -notlike 'https://*')) { Die 'MSV_CERT: 64 hexadecimal digits, with an https address' }
if ($env:MSV_UPDATES -and $env:MSV_UPDATES -notin '0', '1') { Die 'MSV_UPDATES must be 0 or 1' }
if ($env:MSV_SMART -and $env:MSV_SMART -notin '0', '1') { Die 'MSV_SMART must be 0 or 1' }
if ($env:MSV_BACKUPS -and $env:MSV_BACKUPS -ne '0') { Die "MSV_BACKUPS: only '0' (stop); the folders go in MSV_BACKUP_DIRS" }
$BackupDirs = @(([string]$env:MSV_BACKUP_DIRS) -split ',' | ForEach-Object { $_.Trim().TrimEnd('\') } | Where-Object { $_ })
foreach ($d in $BackupDirs) {   # same rule as WIN_PATH_RE in msv/backups/backups.py
  if ($d -notmatch '^[A-Za-z]:(\\[^\\/:*?"<>|]+)+$' -or ($d -split '\\') -contains '..') { Die "MSV_BACKUP_DIRS: '$d' is not a full folder (D:\Backups)" }
}
if ($Minutes -lt 1 -or $Minutes -gt 1440) { Die 'Minutes must be between 1 and 1440' }
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 -bor [Net.ServicePointManager]::SecurityProtocol

New-Item -ItemType Directory -Path $Dir -Force | Out-Null
$AgentPath = Join-Path $Dir 'agent.ps1'
try {
  $script = if ($Cert) { Pinned "$Url/agent/agent.ps1" } else { (Invoke-WebRequest -Uri "$Url/agent/agent.ps1" -UseBasicParsing -TimeoutSec 30).Content }
} catch { Die "Cannot download the agent from $Url : $($_.Exception.Message)" }
if ($script -is [byte[]]) { $script = [Text.Encoding]::UTF8.GetString($script) }
# A wrong address can answer with a web page: stop before touching a working agent (its script and its config)
$perr = $null; [void][Management.Automation.Language.Parser]::ParseInput($script, [ref]$null, [ref]$perr)
if ($script -notmatch 'MyServices agent for Windows' -or ($perr -and $perr.Count)) { Die "$Url did not send the agent: is it the address of MyServices?" }
# Windows PowerShell 5.1 reads a script without BOM as ANSI: write it with a BOM
[IO.File]::WriteAllText($AgentPath, $script, (New-Object Text.UTF8Encoding($true)))

$ConfigPath = Join-Path $Dir 'config.json'
# The one-time code of the command is exchanged here, once everything above went well, for the token of this PC
if ($Code) {
  $Token = ''
  $ask = ConvertTo-Json @{ code = $Code }
  try {
    $got = if ($Cert) { Pinned "$Url/api/v1/agent/enroll" $ask | ConvertFrom-Json } else { Invoke-RestMethod -Uri "$Url/api/v1/agent/enroll" -Method Post -MaximumRedirection 0 -ContentType 'application/json' -Body $ask -TimeoutSec 30 }
    $Token = [string]$got.token
  } catch { Write-Verbose "code refused: $_" }
  if (-not $Token -and (Test-Path $ConfigPath)) {   # the same command run again: the PC already has its token
    try { $old = Get-Content $ConfigPath -Raw | ConvertFrom-Json; if ($old.url -eq $Url) { $Token = [string]$old.token; Ok 'Code already used: the token of this PC is kept' } } catch { Write-Verbose "old config.json not read: $_" }
  }
  if ($Token -notmatch '^msv_agent_[A-Za-z0-9_-]+$') { Die 'The code of this command was refused (it works once, for 15 minutes): make a new command in MyServices, Settings -> Agents' }
}
$updates = $env:MSV_UPDATES -eq '1'
$smart = $env:MSV_SMART -eq '1'
if ((-not $env:MSV_UPDATES -or -not $env:MSV_SMART -or -not ($BackupDirs.Count -or $env:MSV_BACKUPS)) -and (Test-Path $ConfigPath)) {
  try {
    $old = Get-Content $ConfigPath -Raw | ConvertFrom-Json
    if (-not $env:MSV_UPDATES) { $updates = -not ($old.updates -eq $false) }   # installed before this option: it accepts
    if (-not $env:MSV_SMART) { $smart = $old.smart -eq $true }
    if (-not $BackupDirs.Count -and -not $env:MSV_BACKUPS) { $BackupDirs = @($old.backups | Where-Object { $_ -is [string] }) }
  } catch {
    if (-not $env:MSV_UPDATES) { $updates = $true }
    Write-Verbose "old config.json not read: $_"
  }
}
$conf = @{ url = $Url; token = $Token; interval = $Minutes * 60; updates = $updates; smart = $smart; backups = @($BackupDirs) }
if ($Cert) { $conf.cert = $Cert }
$conf | ConvertTo-Json | Set-Content $ConfigPath
# Only SYSTEM and Administrators may read the folder (the token is in it); SIDs, so any Windows language works
& icacls.exe $Dir /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null
if ($LASTEXITCODE -ne 0) { Die 'Cannot restrict the rights on the agent folder' }
Remove-Item (Join-Path $Dir 'state.json') -Force -ErrorAction SilentlyContinue   # the first report reads everything again, with the boxes of this command
Ok "Agent installed in $Dir"

$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$AgentPath`""
$startup = New-ScheduledTaskTrigger -AtStartup
$startup.Delay = 'PT30S'  # let the network come up before the first report after a boot
$triggers = @(
  $startup,
  (New-ScheduledTaskTrigger -AtLogOn),  # a session opening is a second chance when the startup run failed
  (New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes $Minutes))
)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 15) `
  -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 2)  # a failed run is retried by Windows
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $triggers -Settings $settings -Principal $principal -Force | Out-Null
Ok "Scheduled task '$TaskName' created (every $Minutes min, at startup and at logon)"

Write-Host '  First report (the Windows Update search can take a minute)...'
& powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File $AgentPath
if ($LASTEXITCODE -ne 0) { Die "First report failed: see $Dir\agent.log (wrong address or revoked token?)" }
Ok 'Done: the machine now reports to MyServices.'
