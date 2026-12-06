param(
  [string]$ServerDir = "$HOME\Documents\FG-MCP-Server",
  [int]$Port = 18062
)

$ErrorActionPreference = "Stop"

$securityHelper = Join-Path $PSScriptRoot "veyr-mcp-local-security.ps1"
if (-not (Test-Path $securityHelper)) {
  throw "缺少本机 MCP 安全辅助脚本：$securityHelper"
}
. $securityHelper

function Require-Command([string]$Name) {
  if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
    throw "缺少 $Name。请先安装后重新运行。"
  }
}

Require-Command node
Require-Command npx

$serverPy = Join-Path $ServerDir "server.py"
$python = Join-Path $ServerDir ".venv\Scripts\python.exe"

if (-not (Test-Path $serverPy)) {
  throw "找不到 $serverPy。请先下载 Fantasy Grounds MCP Bridge 的官方 Python MCP Server，并把 ServerDir 指向解压目录。"
}

if (-not (Test-Path $python)) {
  throw "找不到官方 MCP Server 的 Python 虚拟环境。请先在官方包目录运行 Setup.ps1；作者当前要求 Python 3.12。"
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

$relayScript = Join-Path $PSScriptRoot "veyr-fgu-local-tunnel.ps1"
if (Test-Path $relayScript) {
  $relayArgs = '-NoProfile -ExecutionPolicy Bypass -File "' + $relayScript + '"'
  Start-Process -FilePath "powershell.exe" -ArgumentList $relayArgs -WindowStyle Hidden
  Write-Host "Cloudflare Relay 已自动启动；不再需要 reverse SSH。"
}

$stdio = '"' + $python + '" -B "' + $serverPy + '"'

Write-Host ""
Write-Host "Veyr Fantasy Grounds 本机桥准备完成。"
Write-Host "本地 MCP: http://127.0.0.1:$Port/mcp"
Write-Host "API Key 保存在: $tokenFile"
Write-Host ""
Write-Host "启动前请确认："
Write-Host "1. Fantasy Grounds campaign 已启用 Fantasy Grounds MCP Bridge 扩展"
Write-Host "2. FGU 聊天里已经输入 /fgmcp start"
Write-Host "3. 这个 PowerShell 窗口保持打开"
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
