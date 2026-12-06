param(
  [string]$InstallDir = "$HOME\Veyr\xiaohongshu-mcp",
  [int]$Port = 18061,
  [switch]$Update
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

Require-Command git
Require-Command node
Require-Command npm
Require-Command npx

$parent = Split-Path -Parent $InstallDir
New-Item -ItemType Directory -Force -Path $parent | Out-Null

$entry = Join-Path $InstallDir "dist\index.js"

if (-not (Test-Path (Join-Path $InstallDir ".git"))) {
  git clone https://github.com/luffy666code/xiaohongshu-mcp.git $InstallDir
  $Update = $true
} elseif ($Update) {
  git -C $InstallDir pull --ff-only
}

if ($Update -or -not (Test-Path $entry)) {
  Push-Location $InstallDir
  try {
    npm ci
    npm run build
  } finally {
    Pop-Location
  }
} else {
  Write-Host "使用已经安装好的小红书 MCP；本次启动不访问 GitHub。"
}

$secretDir = Join-Path $HOME ".veyr"
$tokenFile = Join-Path $secretDir "xhs-local-token.txt"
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

$stdio = 'node "' + $entry + '"'
$env:XHS_HEADLESS = "false"

Write-Host ""
Write-Host "Veyr 本机小红书桥准备完成。"
Write-Host "本地 MCP: http://127.0.0.1:$Port/mcp"
Write-Host "API Key 保存在: $tokenFile"
Write-Host "这个窗口保持打开；关闭窗口就会停止本机小红书桥。"
Write-Host ""

& npx -y supergateway `
  --stdio $stdio `
  --outputTransport streamableHttp `
  --stateful `
  --sessionTimeout 120000 `
  --host 127.0.0.1 `
  --port $Port `
  --apiKey $token `
  --healthEndpoint /healthz `
  --healthCheck gateway `
  --tools check_login_status `
  --tools get_login_qrcode `
  --tools list_feeds `
  --tools search_feeds `
  --tools get_feed_detail `
  --tools user_profile `
  --tools get_unread_count `
  --tools list_notifications