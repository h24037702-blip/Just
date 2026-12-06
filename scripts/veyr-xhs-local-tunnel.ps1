param(
  [Parameter(Mandatory = $true)]
  [string]$VpsHost,
  [string]$VpsUser = "root",
  [int]$RemotePort = 18061,
  [int]$LocalPort = 18061,
  [string]$IdentityFile = "$HOME\.ssh\veyr_pc_ed25519",
  [int]$ReconnectDelaySeconds = 5
)

$ErrorActionPreference = "Stop"

if (-not (Get-Command ssh -ErrorAction SilentlyContinue)) {
  throw "Windows OpenSSH 客户端不可用。请先在 Windows 可选功能中安装 OpenSSH Client。"
}

$sshArgsBase = @(
  "-N",
  "-T",
  "-o", "ExitOnForwardFailure=yes",
  "-o", "ServerAliveInterval=30",
  "-o", "ServerAliveCountMax=3",
  "-o", "TCPKeepAlive=yes",
  "-o", "ConnectTimeout=15",
  "-o", "ConnectionAttempts=3",
  "-o", "BatchMode=yes",
  "-R", "127.0.0.1:$RemotePort`:127.0.0.1:$LocalPort"
)

if (Test-Path $IdentityFile) {
  $sshArgsBase += @("-i", $IdentityFile, "-o", "IdentitiesOnly=yes")
} else {
  Write-Host "没有找到电脑自动重连专用 SSH key："
  Write-Host $IdentityFile
  Write-Host ""
  Write-Host "请先运行 scripts\veyr-pc-ssh-key-setup.ps1 -VpsHost `"$VpsHost`""
  Write-Host "这只给电脑配置 key，不会关闭手机现有的 VPS 密码登录。"
  exit 2
}

Write-Host "Veyr 小红书隧道自动重连已启用。"
Write-Host "电脑 127.0.0.1:$LocalPort -> VPS 127.0.0.1:$RemotePort"
Write-Host "网络闪断后会每 $ReconnectDelaySeconds 秒自动尝试恢复；关闭这个窗口才会停止。"
Write-Host ""

while ($true) {
  Write-Host ("[{0}] 正在连接 VPS…" -f (Get-Date).ToString("HH:mm:ss"))
  & ssh @sshArgsBase "$VpsUser@$VpsHost"
  $exitCode = $LASTEXITCODE
  Write-Host ("[{0}] 隧道断开（ssh exit {1}）。{2} 秒后自动重连。" -f (Get-Date).ToString("HH:mm:ss"), $exitCode, $ReconnectDelaySeconds)
  Start-Sleep -Seconds $ReconnectDelaySeconds
}
