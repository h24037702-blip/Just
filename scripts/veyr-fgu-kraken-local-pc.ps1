param(
  [string]$FguData = "$env:APPDATA\SmiteWorks\Fantasy Grounds",
  [int]$Port = 18062,
  [switch]$Update,
  [switch]$InstallOnly
)

$ErrorActionPreference = "Stop"

$securityHelper = Join-Path $PSScriptRoot "veyr-mcp-local-security.ps1"
if (-not (Test-Path $securityHelper)) {
  throw "缺少本机 MCP 安全辅助脚本：$securityHelper"
}
. $securityHelper

function Require-Command([string]$Name) {
  if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
    throw "缺少 $Name。"
  }
}

Require-Command python
Require-Command node
Require-Command npx

$extensionsDir = Join-Path $FguData "extensions"
$targetDir = Join-Path $extensionsDir "KrakenAgentBridge"
$serverPy = Join-Path $targetDir "server\fgu_mcp.py"

if ($Update -or -not (Test-Path $serverPy)) {
  New-Item -ItemType Directory -Force -Path $extensionsDir | Out-Null
  $release = Invoke-RestMethod -Headers @{ "User-Agent" = "Veyr-Kraken-Installer" } -Uri "https://api.github.com/repos/krakenunbound/kraken-agent-bridge/releases/latest"

  $asset = $release.assets | Where-Object {
    $_.name -like "KrakenAgentBridge-v*.zip"
  } | Select-Object -First 1

  if (-not $asset) {
    throw "没有在最新 Kraken Agent Bridge release 找到 KrakenAgentBridge-v*.zip。"
  }

  $tempRoot = Join-Path $env:TEMP ("veyr-kraken-" + [guid]::NewGuid().ToString("N"))
  $zip = Join-Path $tempRoot $asset.name
  $unpack = Join-Path $tempRoot "unpacked"
  New-Item -ItemType Directory -Force -Path $unpack | Out-Null

  Invoke-WebRequest -UseBasicParsing -Uri $asset.browser_download_url -OutFile $zip
  Expand-Archive -Path $zip -DestinationPath $unpack -Force

  $sourceDir = Get-ChildItem -Path $unpack -Directory -Recurse |
    Where-Object { $_.Name -eq "KrakenAgentBridge" } |
    Select-Object -First 1

  if (-not $sourceDir) {
    throw "下载包里没有找到 KrakenAgentBridge 文件夹。"
  }

  if (Test-Path $targetDir) {
    $backup = "$targetDir.backup-" + (Get-Date -Format "yyyyMMdd-HHmmss")
    Move-Item -Path $targetDir -Destination $backup
    Write-Host "旧版已备份到: $backup"
  }

  Copy-Item -Recurse -Force -Path $sourceDir.FullName -Destination $targetDir
  Remove-Item -Recurse -Force $tempRoot
}

if (-not (Test-Path $serverPy)) {
  throw "安装后仍找不到 $serverPy"
}

$secretDir = Join-Path $HOME ".veyr"
$tokenFile = Join-Path $secretDir "fantasygrounds-local-token.txt"
New-Item -ItemType Directory -Force -Path $secretDir | Out-Null

if (-not (Test-Path $tokenFile) -or [string]::IsNullOrWhiteSpace((Get-Content $tokenFile -Raw))) {
  $bytes = New-Object byte[] 32
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $token = -join ($bytes | ForEach-Object { $_.ToString("x2") })
  Set-Content -NoNewline -Encoding ascii -Path $tokenFile -Value $token
} else {
  $token = (Get-Content $tokenFile -Raw).Trim()
}

Protect-VeyrSecretPath -SecretDir $secretDir -TokenFile $tokenFile

if ($InstallOnly) {
  Write-Host ""
  Write-Host "Kraken Agent Bridge、Veyr API Key 与本机目录已经预装完成。"
  Write-Host "下次打开 Fantasy Grounds 并启用 Kraken Agent Bridge 后，自动伴随服务会接管本机桥和 Cloudflare Relay。"
  return
}

$relayScript = Join-Path $PSScriptRoot "veyr-fgu-local-tunnel.ps1"
if (Test-Path $relayScript) {
  $relayArgs = '-NoProfile -ExecutionPolicy Bypass -File "' + $relayScript + '"'
  Start-Process -FilePath "powershell.exe" -ArgumentList $relayArgs -WindowStyle Hidden
  Write-Host "Cloudflare Relay 已自动启动；不再需要 reverse SSH。"
}

$pythonPath = (Get-Command python).Source
$stdio = '"' + $pythonPath + '" "' + $serverPy + '"'

Write-Host ""
Write-Host "Kraken Agent Bridge 已准备。"
Write-Host "扩展目录: $targetDir"
Write-Host "本地 MCP: http://127.0.0.1:$Port/mcp"
Write-Host "Veyr API Key: $tokenFile"
Write-Host ""
Write-Host "咪咪只需要在 FGU 做两件事："
Write-Host "1. campaign 启用 Kraken Agent Bridge"
Write-Host "2. FGU 出现 localhost:47111 的 Open URL 时点 Yes To All"
Write-Host ""
Write-Host "Cloudflare Relay 会自动在后台启动，不需要再开 reverse SSH 窗口。"
Write-Host "这个窗口保持打开。"
Write-Host ""

$args = @(
  "-y", "supergateway",
  "--stdio", $stdio,
  "--outputTransport", "streamableHttp",
  "--stateful",
  "--sessionTimeout", "120000",
  "--host", "127.0.0.1",
  "--port", "$Port",
  "--apiKey", $token,
  "--healthEndpoint", "/healthz",
  "--healthCheck", "gateway"
)

& npx @args
