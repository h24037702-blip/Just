$ErrorActionPreference = "Stop"

function Set-VeyrPrivateAcl {
  param(
    [Parameter(Mandatory = $true)]
    [string]$Path,
    [switch]$Directory
  )

  if (-not (Test-Path $Path)) {
    return
  }

  $acl = Get-Acl -Path $Path
  $acl.SetAccessRuleProtection($true, $false)

  foreach ($rule in @($acl.Access)) {
    [void]$acl.RemoveAccessRuleAll($rule)
  }

  $currentSid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
  $systemSid = New-Object System.Security.Principal.SecurityIdentifier("S-1-5-18")
  $adminsSid = New-Object System.Security.Principal.SecurityIdentifier("S-1-5-32-544")

  $inheritance = if ($Directory) {
    [System.Security.AccessControl.InheritanceFlags]"ContainerInherit, ObjectInherit"
  } else {
    [System.Security.AccessControl.InheritanceFlags]::None
  }

  foreach ($sid in @($currentSid, $systemSid, $adminsSid)) {
    $accessRule = New-Object System.Security.AccessControl.FileSystemAccessRule(
      $sid,
      [System.Security.AccessControl.FileSystemRights]::FullControl,
      $inheritance,
      [System.Security.AccessControl.PropagationFlags]::None,
      [System.Security.AccessControl.AccessControlType]::Allow
    )
    [void]$acl.AddAccessRule($accessRule)
  }

  Set-Acl -Path $Path -AclObject $acl
}

function Protect-VeyrSecretPath {
  param(
    [Parameter(Mandatory = $true)]
    [string]$SecretDir,
    [Parameter(Mandatory = $true)]
    [string]$TokenFile
  )

  if (-not (Test-Path $SecretDir)) {
    New-Item -ItemType Directory -Force -Path $SecretDir | Out-Null
  }

  Set-VeyrPrivateAcl -Path $SecretDir -Directory
  if (Test-Path $TokenFile) {
    Set-VeyrPrivateAcl -Path $TokenFile
  }
}

function Test-VeyrMcpListener {
  param(
    [Parameter(Mandatory = $true)]
    [int[]]$Ports
  )

  $listeners = Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
    Where-Object { $Ports -contains $_.LocalPort }

  if (-not $listeners) {
    Write-Host "当前没有检测到这些 MCP 端口的监听：$($Ports -join ', ')"
    return $true
  }

  $unsafe = @()
  foreach ($listener in $listeners) {
    $local = $listener.LocalAddress
    $safe = $local -eq "127.0.0.1" -or $local -eq "::1"
    $label = if ($safe) { "OK" } else { "WARNING" }
    Write-Host "$label MCP $($listener.LocalPort) -> $local"
    if (-not $safe) {
      $unsafe += $listener
    }
  }

  if ($unsafe.Count -gt 0) {
    Write-Warning "检测到 MCP 监听在非 loopback 地址。停止对应 MCP 后，把服务改回 127.0.0.1 再启动。"
    return $false
  }

  return $true
}
