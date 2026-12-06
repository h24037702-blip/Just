param(
  [switch]$SkipDependencyInstall
)

$ErrorActionPreference = "Stop"

$sourceDir = $PSScriptRoot
$repoRoot = Split-Path -Parent $sourceDir
$installRoot = Join-Path $env:LOCALAPPDATA "Veyr\FantasyGrounds"

function Refresh-Path {
  $machine = [Environment]::GetEnvironmentVariable("Path", "Machine")
  $user = [Environment]::GetEnvironmentVariable("Path", "User")
  $env:Path = (($machine, $user) -join ";")
}

function Ensure-Command {
  param(
    [Parameter(Mandatory = $true)][string]$Command,
    [Parameter(Mandatory = $true)][string]$WingetId
  )

  if (Get-Command $Command -ErrorAction SilentlyContinue) {
    return
  }

  if ($SkipDependencyInstall) {
    throw "缺少 $Command。"
  }

  $winget = Get-Command winget -ErrorAction SilentlyContinue
  if (-not $winget) {
    throw "缺少 $Command，而且这台 Windows 没有 winget，无法自动安装依赖。"
  }

  Write-Host "正在自动安装 $Command ..."
  & winget install --id $WingetId --exact --accept-package-agreements --accept-source-agreements --silent
  if ($LASTEXITCODE -ne 0) {
    throw "winget 安装 $WingetId 失败，退出码 $LASTEXITCODE。"
  }

  Refresh-Path

  if (-not (Get-Command $Command -ErrorAction SilentlyContinue)) {
    throw "$Command 已安装，但当前 Windows 会话还没有刷新 PATH。重新登录 Windows 后再次运行本文件即可。"
  }
}

if (Get-Command git -ErrorAction SilentlyContinue) {
  if (Test-Path (Join-Path $repoRoot ".git")) {
    & git -C $repoRoot config core.longpaths true
    & git -C $repoRoot pull --ff-only
    if ($LASTEXITCODE -ne 0) {
      Write-Host "仓库自动更新未完成，继续使用当前已经下载到电脑的稳定脚本。"
    }
  }
}

$requiredScripts = @(
  "veyr-fgu-companion.ps1",
  "veyr-fgu-kraken-local-pc.ps1",
  "veyr-fgu-local-tunnel.ps1",
  "veyr-mcp-local-security.ps1"
)

New-Item -ItemType Directory -Force -Path $installRoot | Out-Null
foreach ($name in $requiredScripts) {
  $source = Join-Path $sourceDir $name
  if (-not (Test-Path $source)) {
    throw "一键包缺少 $name。"
  }
  Copy-Item -Force -Path $source -Destination (Join-Path $installRoot $name)
}

$companionScript = Join-Path $installRoot "veyr-fgu-companion.ps1"
$krakenScript = Join-Path $installRoot "veyr-fgu-kraken-local-pc.ps1"

Ensure-Command -Command "python" -WingetId "Python.Python.3.12"
Ensure-Command -Command "node" -WingetId "OpenJS.NodeJS.LTS"
Ensure-Command -Command "npx" -WingetId "OpenJS.NodeJS.LTS"

Write-Host "正在预装 Kraken Agent Bridge 与 Veyr 本机密钥 ..."
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $krakenScript -InstallOnly
if ($LASTEXITCODE -ne 0) {
  throw "Kraken Agent Bridge 预装失败，退出码 $LASTEXITCODE。"
}

$startupDir = [Environment]::GetFolderPath("Startup")
if ([string]::IsNullOrWhiteSpace($startupDir)) {
  throw "无法定位当前 Windows 用户的启动文件夹。"
}

$launcherPath = Join-Path $startupDir "Veyr-FGU-Companion.vbs"
$escapedCompanion = $companionScript.Replace('"', '""')
$launcher = @"
Set shell = CreateObject("WScript.Shell")
shell.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""$escapedCompanion""", 0, False
"@
Set-Content -Path $launcherPath -Value $launcher -Encoding Unicode

$stateDir = Join-Path $HOME ".veyr"
New-Item -ItemType Directory -Force -Path $stateDir | Out-Null
$statePath = Join-Path $stateDir "fantasygrounds-companion.json"
$state = [ordered]@{
  installedAt = (Get-Date).ToString("o")
  installRoot = $installRoot
  startupLauncher = $launcherPath
  companionScript = $companionScript
  bridgeScript = $krakenScript
  endpoint = "https://just.h24037702.workers.dev/api/fgu-relay/mcp"
  localMcp = "http://127.0.0.1:18062/mcp"
}
$state | ConvertTo-Json -Depth 4 | Set-Content -Path $statePath -Encoding utf8

$companionArgs = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $companionScript + '"'
Start-Process -FilePath "powershell.exe" -ArgumentList $companionArgs -WindowStyle Hidden | Out-Null

Write-Host ""
Write-Host "Veyr × Fantasy Grounds 已完成本机安装。"
Write-Host "固定文件已放到: $installRoot"
Write-Host "以后登录 Windows 后会自动启动监督器。"
Write-Host "打开 FantasyGrounds.exe 时，Kraken 本机桥和 Cloudflare Relay 会自动拉起。"
Write-Host "固定 Veyr Endpoint: https://just.h24037702.workers.dev/api/fgu-relay/mcp"
Write-Host "不需要 reverse SSH，不需要手动开两个 PowerShell 窗口。"
