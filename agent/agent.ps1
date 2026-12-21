# MyServices agent for Windows: reads the health of this PC and sends it to the MyServices server.
# Run by a SYSTEM scheduled task (see install.ps1). Read-only: it changes nothing on the machine.
# PowerShell 5.1 compatible. Config: %ProgramData%\MyServices-Agent\config.json ({url, token, interval}, and cert: see below).
$ErrorActionPreference = 'Stop'
$Version = '__VERSION__'
$SignKey = '__SIGN_KEY__'  # public key of the updates (RSA modulus, hexadecimal); empty: an image built without one
$Dir = $PSScriptRoot  # the folder this script lives in (installed: %ProgramData%\MyServices-Agent), so a copy elsewhere keeps its own config and stays there after a self-update
$LogPath = Join-Path $Dir 'agent.log'
$StatePath = Join-Path $Dir 'state.json'
$UpdateEvery = 3600  # s: the Windows Update search is slow, so it runs at most once per hour
$SlowEvery = 21600   # s: hardware, physical disks and running services change little: read every 6 h (the server keeps the last ones)

function Log($msg) {
  $line = '{0} {1}' -f (Get-Date -Format 's'), $msg
  Write-Host $line
  try {
    if ((Test-Path $LogPath) -and (Get-Item $LogPath).Length -gt 200KB) { Move-Item $LogPath "$LogPath.old" -Force }
    Add-Content -Path $LogPath -Value $line
  } catch { }
}

# True when the author's key signed this very script in this version (RSA, PKCS#1 v1.5, SHA-256, see msv/machines/agent_signing.py)
function Signed($version, $sha, $sig) {
  if (-not $sig) { return $false }
  $key = New-Object Security.Cryptography.RSAParameters
  $key.Modulus = [byte[]]@(for ($i = 0; $i -lt $SignKey.Length; $i += 2) { [Convert]::ToByte($SignKey.Substring($i, 2), 16) })
  $key.Exponent = [byte[]](1, 0, 1)
  $rsa = New-Object Security.Cryptography.RSACryptoServiceProvider
  try {
    $rsa.ImportParameters($key)
    return $rsa.VerifyData([Text.Encoding]::UTF8.GetBytes("myservices-agent`nagent.ps1`n$version`n$sha"), 'SHA256', [Convert]::FromBase64String([string]$sig))
  } finally { $rsa.Dispose() }
}

#__PINNED__

function Json($v) { ConvertTo-Json -InputObject $v -Compress }

try {
  $cfg = Get-Content (Join-Path $Dir 'config.json') -Raw | ConvertFrom-Json
  if ($cfg.url -notmatch '^https?://' -or $cfg.token -notmatch '^msv_agent_[A-Za-z0-9_-]+$') { throw 'config.json: bad url or token' }
  if ($cfg.cert) {  # reached on the agents' HTTPS port of MyServices: its own certificate is the only one accepted
    if ($cfg.cert -notmatch '^[0-9a-f]{64}$' -or $cfg.url -notmatch '^https://') { throw 'config.json: bad cert, or url not in https' }
    $env:MSV_CERT = $cfg.cert
  }
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 -bor [Net.ServicePointManager]::SecurityProtocol

  # Windows Update titles: reuse the last search while it is recent
  $state = $null
  if (Test-Path $StatePath) { try { $state = Get-Content $StatePath -Raw | ConvertFrom-Json } catch { } }
  $updAt = $null; $titles = $null
  if ($state -and $state.upd_at -and $null -ne $state.upd) {
    # Windows PowerShell 5.1 turns an array read back from a JSON file into {"value":[...],"Count":n}: unwrap it and force strings
    $u = $state.upd; if ($u -and $u.value) { $u = $u.value }
    $titles = [string[]]@($u | ForEach-Object { "$_" }); $updAt = [string]$state.upd_at
  }
  $env:MSV_UPD = ''
  if ($updAt -and ((Get-Date) - [datetime]$updAt).TotalSeconds -lt $UpdateEvery) { $env:MSV_UPD = ConvertTo-Json -InputObject $titles -Compress }
  $env:MSV_SMART = if ($cfg.smart -eq $true) { '1' } else { '0' }   # the "disks" box of the install: reliability counters of the physical disks
  $env:MSV_BK = ''   # the "backups" box: the only folders listed (names, sizes, dates), set by the install on this PC, never by the server
  $dirs = @($cfg.backups | Where-Object { $_ -is [string] -and $_ -match '^[A-Za-z]:\\' })
  if ($dirs.Count) { $env:MSV_BK = ConvertTo-Json -InputObject $dirs -Compress }
  $env:MSV_SKIP = ''
  if ($state -and $state.slow_at -and ((Get-Date) - [datetime]$state.slow_at).TotalSeconds -lt $SlowEvery) { $env:MSV_SKIP = '1' }

  $collect = {
#__COLLECT__
  }
  $data = & $collect | Out-String
  $data = $data.Trim()
  if (-not $data.StartsWith('{')) { throw 'collection returned no data' }

  $o = $null; try { $o = $data | ConvertFrom-Json } catch { Write-Verbose "report not parsed: $_" }   # read once: the state below, the system name and the boot time come from it
  # Keep for the next runs: the Windows Update titles of a fresh search, and when the slow blocks were last read
  if (-not $env:MSV_UPD -and $o -and $null -ne $o.upd) { $updAt = (Get-Date).ToString('o'); $titles = [string[]]@($o.upd | ForEach-Object { "$_" }) }
  $slowAt = if ($env:MSV_SKIP) { [string]$state.slow_at } else { (Get-Date).ToString('o') }
  try { ConvertTo-Json -InputObject @{ upd_at = $updAt; upd = $titles; slow_at = $slowAt } -Depth 3 | Set-Content $StatePath } catch { Write-Verbose "state not saved: $_" }
  $env:MSV_UPD = ''; $env:MSV_SKIP = ''; $env:MSV_SMART = ''; $env:MSV_BK = ''

  $w = if (-not ($o -and $o.os.n -and $o.boot)) { Get-CimInstance Win32_OperatingSystem }   # only when the report lacks them
  $os = if ($w) { $w.Caption } else { [string]$o.os.n }
  $boot = if ($w) { $w.LastBootUpTime } else { [datetime]$o.boot }
  # "updates": false in config.json (the default of a new install): this PC takes no script from the server, whatever it answers
  $accepts = -not ($cfg.updates -eq $false)
  $body = '{{"version":{0},"os":{1},"host":{2},"interval":{3},"updates":{5},"data":{4}}}' -f (Json $Version), (Json $os), (Json ([Environment]::MachineName)), [int]$cfg.interval, $data, (Json $accepts)
  # Right after a boot the network (DNS, DHCP) is often not ready yet: retry instead of waiting for the next scheduled run
  $uptime = ((Get-Date) - $boot).TotalMinutes
  $tries = if ($uptime -lt 15) { 24 } else { 3 }  # just booted: up to ~6 min (24 x 15 s); otherwise 3 tries
  $sent = $false
  for ($i = 1; $i -le $tries -and -not $sent; $i++) {
    try {
      $report = $cfg.url.TrimEnd('/') + '/myservices/api/v1/agent/report'
      $auth = @{ Authorization = "Bearer $($cfg.token)" }
      $r = if ($cfg.cert) { Pinned $report $body $auth | ConvertFrom-Json } else { Invoke-RestMethod -Uri $report -Method Post -MaximumRedirection 0 `
        -Headers $auth -ContentType 'application/json; charset=utf-8' `
        -Body ([Text.Encoding]::UTF8.GetBytes($body)) -TimeoutSec 30 }
      if (-not $r.ok) { throw 'server answered without ok' }
      $sent = $true
    } catch {
      if ($i -ge $tries) { throw }
      Log "try $i/$tries failed ($($_.Exception.Message)), new try in 15 s"
      Start-Sleep -Seconds 15
    }
  }
  Log "report sent to $($cfg.url) (agent $Version)"
  # Self-update, only when the server asks for it (automatic update on, or "update now" clicked in MyServices): download the script from the
  # server that already receives the reports, check its SHA-256, its signature and its syntax, then replace this very file. The next run uses it.
  if ($r.update -and -not $accepts) { Log 'update refused: this PC takes no script from the server (updates: false in config.json)' }
  if ($accepts -and $r.update -and $r.update.sha256 -and $r.update.path -like '/myservices/agent/*') {
    try {
      $from = $cfg.url.TrimEnd('/') + $r.update.path
      $new = if ($cfg.cert) { Pinned $from } else { (Invoke-WebRequest -Uri $from -UseBasicParsing -TimeoutSec 30).Content }
      if ($new -is [byte[]]) { $new = [Text.Encoding]::UTF8.GetString($new) }
      $sha = -join ((New-Object Security.Cryptography.SHA256Managed).ComputeHash([Text.Encoding]::UTF8.GetBytes($new)) | ForEach-Object { $_.ToString('x2') })
      if ($sha -ne [string]$r.update.sha256) { throw 'downloaded script does not match the announced SHA-256' }
      if ($SignKey -and -not (Signed $r.update.version $sha $r.update.sig)) { throw 'the script is not signed by the author of MyServices: refused' }
      if ($SignKey -and [int]$r.update.version -le [int]$Version) { throw "version $($r.update.version) is not newer than this one: refused" }
      $tmp = "$PSCommandPath.new"
      [IO.File]::WriteAllText($tmp, $new, (New-Object Text.UTF8Encoding($true)))
      $perr = $null; [void][Management.Automation.Language.Parser]::ParseFile($tmp, [ref]$null, [ref]$perr)
      if ($perr -and $perr.Count) { Remove-Item $tmp -Force; throw 'downloaded script has syntax errors' }
      Move-Item $tmp $PSCommandPath -Force
      Log "agent updated to version $($r.update.version)"
    } catch { Log "UPDATE FAILED: $($_.Exception.Message)" }
  }
} catch {
  Log "FAILED: $($_.Exception.Message)"
  exit 1
}
