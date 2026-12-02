$ErrorActionPreference = "Stop"
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$Worker = Join-Path $Here "worker.py"
$EnvFile = Join-Path $Here "worker.env"
$Example = Join-Path $Here "worker.env.example"

if (-not (Test-Path $EnvFile)) {
  if (Test-Path $Example) {
    Copy-Item $Example $EnvFile
    Write-Host ""
    Write-Host "第一次运行：已经创建 worker.env。" -ForegroundColor Yellow
    Write-Host "先按 VPS/本地运行手册填写它，再双击 start-worker.ps1。" -ForegroundColor Yellow
    Start-Process notepad.exe $EnvFile
    exit 2
  }
  throw "找不到 worker.env.example"
}

$Python = Get-Command py -ErrorAction SilentlyContinue
if ($Python) {
  & py -3 $Worker
  exit $LASTEXITCODE
}

$Python = Get-Command python -ErrorAction SilentlyContinue
if ($Python) {
  & python $Worker
  exit $LASTEXITCODE
}

Write-Host ""
Write-Host "这台电脑还没有可用的 Python。" -ForegroundColor Yellow
Write-Host "请照 docs/VEYR_MEDIA_COMPANION.md 的「Windows 网易云 Worker」章节安装 Python 3.11+。" -ForegroundColor Yellow
exit 3
