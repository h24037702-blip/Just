param(
  [Parameter(Mandatory = $true)]
  [string]$VpsHost,
  [string]$VpsUser = "root",
  [int]$RemotePort = 18062,
  [int]$LocalPort = 18062
)

$ErrorActionPreference = "Stop"

if (-not (Get-Command ssh -ErrorAction SilentlyContinue)) {
  throw "Windows OpenSSH 客户端不可用。请先在 Windows 可选功能中安装 OpenSSH Client。"
}

Write-Host "正在把 VPS 的 127.0.0.1:$RemotePort 反向映射到本机 Fantasy Grounds MCP 127.0.0.1:$LocalPort"
Write-Host "这个窗口保持打开；关闭后，Fantasy Grounds MCP 会从 Veyr 侧自动离线。"

$sshArgs = @(
  "-N",
  "-T",
  "-o", "ExitOnForwardFailure=yes",
  "-o", "ServerAliveInterval=30",
  "-o", "ServerAliveCountMax=3",
  "-R", "127.0.0.1:$RemotePort`:127.0.0.1:$LocalPort",
  "$VpsUser@$VpsHost"
)
& ssh @sshArgs
