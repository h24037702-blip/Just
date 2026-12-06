$ErrorActionPreference = "Stop"

$startupDir = [Environment]::GetFolderPath("Startup")
$launcherPath = Join-Path $startupDir "Veyr-FGU-Companion.vbs"

if (Test-Path $launcherPath) {
  Remove-Item -Force $launcherPath
}

Get-CimInstance Win32_Process |
  Where-Object {
    $_.Name -ieq "powershell.exe" -and
    $_.CommandLine -match "veyr-fgu-companion\.ps1|veyr-fgu-local-tunnel\.ps1|veyr-fgu-kraken-local-pc\.ps1"
  } |
  ForEach-Object {
    try {
      Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop
    }
    catch {
    }
  }

$statePath = Join-Path (Join-Path $HOME ".veyr") "fantasygrounds-companion.json"
if (Test-Path $statePath) {
  Remove-Item -Force $statePath
}

Write-Host "Veyr Fantasy Grounds 自动伴随服务已从 Windows 启动项移除。"
Write-Host "Fantasy Grounds、Kraken 扩展和本机 token 均保留，不删除用户数据。"
