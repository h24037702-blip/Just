param(
  [Parameter(Mandatory = $true)]
  [string]$VpsHost,
  [string]$VpsUser = "root",
  [string]$IdentityFile = "$HOME\.ssh\veyr_pc_ed25519"
)

$ErrorActionPreference = "Stop"

foreach ($cmd in @("ssh","ssh-keygen")) {
  if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) {
    throw "Windows OpenSSH 缺少 $cmd。"
  }
}

$sshDir = Split-Path -Parent $IdentityFile
New-Item -ItemType Directory -Force -Path $sshDir | Out-Null

if (-not (Test-Path $IdentityFile)) {
  & ssh-keygen -t ed25519 -f $IdentityFile -N "" -C "veyr-pc-auto-reconnect"
  if ($LASTEXITCODE -ne 0) { throw "生成电脑 SSH key 失败。" }
}

$pubFile = "$IdentityFile.pub"
if (-not (Test-Path $pubFile)) { throw "找不到公钥：$pubFile" }

Write-Host ""
Write-Host "接下来只会问一次 VPS 密码，用来把这台电脑的公钥登记到 VPS。"
Write-Host "手机现有的 root 密码登录不会关闭。"
Write-Host ""

Get-Content $pubFile | & ssh "$VpsUser@$VpsHost" "umask 077; mkdir -p ~/.ssh; cat >> ~/.ssh/authorized_keys; chmod 700 ~/.ssh; chmod 600 ~/.ssh/authorized_keys"
if ($LASTEXITCODE -ne 0) { throw "公钥写入 VPS 失败。" }

$probe = & ssh -i $IdentityFile -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=10 "$VpsUser@$VpsHost" "printf VEYR_KEY_OK"
if ($LASTEXITCODE -ne 0 -or ($probe -join "") -notmatch "VEYR_KEY_OK") {
  throw "公钥已经尝试写入，但免密测试没有通过。"
}

Write-Host ""
Write-Host "Veyr 电脑 SSH key 已配置完成。"
Write-Host "以后小红书 / Fantasy Grounds reverse SSH 可以自动重连。"
Write-Host "手机密码登录保持原样。"
