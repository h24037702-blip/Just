param(
  [int[]]$Ports = @(18061, 18062)
)

$ErrorActionPreference = "Stop"

$securityHelper = Join-Path $PSScriptRoot "veyr-mcp-local-security.ps1"
if (-not (Test-Path $securityHelper)) {
  throw "缺少本机 MCP 安全辅助脚本：$securityHelper"
}
. $securityHelper

Write-Host "== Veyr Windows MCP security audit =="
Write-Host "Ports: $($Ports -join ', ')"
Write-Host ""

$loopbackOk = Test-VeyrMcpListener -Ports $Ports

$secretDir = Join-Path $HOME ".veyr"
if (Test-Path $secretDir) {
  Write-Host ""
  Write-Host "-- Secret ACL --"
  Write-Host $secretDir
  (Get-Acl $secretDir).Access |
    Select-Object IdentityReference, FileSystemRights, AccessControlType, IsInherited |
    Format-Table -AutoSize

  Get-ChildItem -Path $secretDir -Filter "*-local-token.txt" -File -ErrorAction SilentlyContinue |
    ForEach-Object {
      Write-Host ""
      Write-Host $_.FullName
      (Get-Acl $_.FullName).Access |
        Select-Object IdentityReference, FileSystemRights, AccessControlType, IsInherited |
        Format-Table -AutoSize
    }
} else {
  Write-Host "Secret directory does not exist yet: $secretDir"
}

Write-Host ""
Write-Host "-- Reverse SSH invariant --"
Write-Host "Veyr tunnel scripts bind remote forwards to 127.0.0.1 only; public exposure should happen only through the authenticated HTTPS reverse proxy."
Write-Host "No Windows inbound firewall port is opened by the MCP launcher scripts."

if (-not $loopbackOk) {
  exit 2
}
