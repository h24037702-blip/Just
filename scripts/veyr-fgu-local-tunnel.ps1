param(
  [Parameter(Mandatory = $true)]
  [string]$VpsHost,
  [string]$VpsUser = "root",
  [int]$RemotePort = 18062,
  [int]$LocalPort = 18062,
  [string]$IdentityFile = "$HOME\.ssh\veyr_pc_ed25519",
  [int]$ReconnectDelaySeconds = 5
)

$ErrorActionPreference = "Stop"

if (-not (Get-Command ssh -ErrorAction SilentlyContinue)) {
  throw "Windows OpenSSH 客户端不可用。"
}

if (-not (Test-Path $IdentityFile)) {
  Write-Host "没有找到电脑自动重连专用 SSH key："
  Write-Host $IdentityFile
  Write-Host "先运行 scripts\veyr-pc-ssh-key-setup.ps1 -VpsHost `"$VpsHost`""
  exit 2
}

$sshArgsBase = @(
  "-N","-T",
  "-o","ExitOnForwardFailure=yes",
  "-o","ServerAliveInterval=30",
  "-o","ServerAliveCountMax=3",
  "-o","TCPKeepAlive=yes",
  "-o","ConnectTimeout=15",
  "-o","ConnectionAttempts=3",
  "-o","BatchMode=yes",
  "-i",$IdentityFile,
  "-o","IdentitiesOnly=yes",
  "-R","127.0.0.1:$RemotePort`:127.0.0.1:$LocalPort"
)

Write-Host "Veyr Fantasy Grounds 隧道自动重连已启用。"
Write-Host "网络闪断后会每 $ReconnectDelaySeconds 秒自动尝试恢复；关闭这个窗口才会停止。"

while ($true) {
  Write-Host ("[{0}] 正在连接 VPS…" -f (Get-Date).ToString("HH:mm:ss"))
  & ssh @sshArgsBase "$VpsUser@$VpsHost"
  $exitCode = $LASTEXITCODE
  Write-Host ("[{0}] 隧道断开（ssh exit {1}）。{2} 秒后自动重连。" -f (Get-Date).ToString("HH:mm:ss"), $exitCode, $ReconnectDelaySeconds)
  Start-Sleep -Seconds $ReconnectDelaySeconds
}
