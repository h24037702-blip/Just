param(
  [int]$PollSeconds = 5,
  [int]$LocalPort = 18062,
  [string]$BridgeScript = "$PSScriptRoot\veyr-fgu-kraken-local-pc.ps1"
)

$ErrorActionPreference = "Stop"

$mutex = [System.Threading.Mutex]::new($false, "VeyrFguCompanionSupervisor")
if (-not $mutex.WaitOne(0)) {
  exit 0
}

function Test-LocalPort {
  param([int]$Port)

  $client = [System.Net.Sockets.TcpClient]::new()
  try {
    $iar = $client.BeginConnect("127.0.0.1", $Port, $null, $null)
    if (-not $iar.AsyncWaitHandle.WaitOne(350)) {
      return $false
    }
    $client.EndConnect($iar)
    return $true
  }
  catch {
    return $false
  }
  finally {
    $client.Dispose()
  }
}

function Start-BridgeIfNeeded {
  if (Test-LocalPort -Port $LocalPort) {
    return
  }

  if (-not (Test-Path $BridgeScript)) {
    throw "找不到 Fantasy Grounds bridge 脚本：$BridgeScript"
  }

  $quoted = '"' + $BridgeScript + '"'
  $arguments = '-NoProfile -ExecutionPolicy Bypass -File ' + $quoted
  Start-Process -FilePath "powershell.exe" -ArgumentList $arguments -WindowStyle Hidden | Out-Null
}

try {
  while ($true) {
    $fgu = Get-Process -Name "FantasyGrounds" -ErrorAction SilentlyContinue
    if ($fgu) {
      Start-BridgeIfNeeded
    }

    Start-Sleep -Seconds $PollSeconds
  }
}
finally {
  try { $mutex.ReleaseMutex() } catch {}
  $mutex.Dispose()
}
