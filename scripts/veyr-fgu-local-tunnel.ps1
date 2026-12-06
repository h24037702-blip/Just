param(
  [string]$RelayUrl = "wss://just.h24037702.workers.dev/api/fgu-relay/agent",
  [string]$LocalMcpUrl = "http://127.0.0.1:18062/mcp",
  [string]$TokenFile = "$HOME\.veyr\fantasygrounds-local-token.txt",
  [int]$ReconnectDelaySeconds = 3
)

$ErrorActionPreference = "Stop"

$mutex = [System.Threading.Mutex]::new($false, "VeyrFguCloudflareRelay")
if (-not $mutex.WaitOne(0)) {
  exit 0
}

function Send-RelayJson {
  param(
    [Parameter(Mandatory = $true)]$Socket,
    [Parameter(Mandatory = $true)]$Value
  )

  $json = $Value | ConvertTo-Json -Compress -Depth 12
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
  $segment = [ArraySegment[byte]]::new($bytes)
  $Socket.SendAsync(
    $segment,
    [System.Net.WebSockets.WebSocketMessageType]::Text,
    $true,
    [System.Threading.CancellationToken]::None
  ).GetAwaiter().GetResult()
}

function Receive-RelayText {
  param([Parameter(Mandatory = $true)]$Socket)

  $stream = [System.IO.MemoryStream]::new()
  try {
    do {
      $buffer = [byte[]]::new(65536)
      $segment = [ArraySegment[byte]]::new($buffer)
      $result = $Socket.ReceiveAsync(
        $segment,
        [System.Threading.CancellationToken]::None
      ).GetAwaiter().GetResult()

      if ($result.MessageType -eq [System.Net.WebSockets.WebSocketMessageType]::Close) {
        return $null
      }

      if ($result.Count -gt 0) {
        $stream.Write($buffer, 0, $result.Count)
      }
    } while (-not $result.EndOfMessage)

    return [System.Text.Encoding]::UTF8.GetString($stream.ToArray())
  }
  finally {
    $stream.Dispose()
  }
}

function Copy-HeadersToHashtable {
  param([Parameter(Mandatory = $true)]$Response)

  $headers = @{}
  foreach ($header in $Response.Headers) {
    $headers[$header.Key] = ($header.Value -join ", ")
  }
  if ($Response.Content) {
    foreach ($header in $Response.Content.Headers) {
      $headers[$header.Key] = ($header.Value -join ", ")
    }
  }
  return $headers
}

function Invoke-LocalMcpRequest {
  param(
    [Parameter(Mandatory = $true)]$Socket,
    [Parameter(Mandatory = $true)]$Frame,
    [Parameter(Mandatory = $true)]$HttpClient
  )

  $request = $null
  $response = $null
  try {
    $method = [System.Net.Http.HttpMethod]::new([string]$Frame.method)
    $request = [System.Net.Http.HttpRequestMessage]::new($method, $LocalMcpUrl)

    $bodyBytes = [Convert]::FromBase64String([string]$Frame.bodyBase64)
    if ($Frame.method -notin @("GET", "HEAD")) {
      $request.Content = [System.Net.Http.ByteArrayContent]::new($bodyBytes)
    }

    if ($Frame.headers) {
      foreach ($property in $Frame.headers.PSObject.Properties) {
        $name = [string]$property.Name
        $value = [string]$property.Value
        if ([string]::IsNullOrWhiteSpace($value)) {
          continue
        }

        $added = $request.Headers.TryAddWithoutValidation($name, $value)
        if (-not $added -and $request.Content) {
          [void]$request.Content.Headers.TryAddWithoutValidation($name, $value)
        }
      }
    }

    $response = $HttpClient.SendAsync(
      $request,
      [System.Net.Http.HttpCompletionOption]::ResponseHeadersRead,
      [System.Threading.CancellationToken]::None
    ).GetAwaiter().GetResult()

    Send-RelayJson -Socket $Socket -Value @{
      type = "response_start"
      id = [string]$Frame.id
      status = [int]$response.StatusCode
      headers = Copy-HeadersToHashtable -Response $response
    }

    if ($response.Content) {
      $responseStream = $response.Content.ReadAsStreamAsync().GetAwaiter().GetResult()
      try {
        $chunk = [byte[]]::new(32768)
        while (($count = $responseStream.Read($chunk, 0, $chunk.Length)) -gt 0) {
          $slice = [byte[]]::new($count)
          [Array]::Copy($chunk, 0, $slice, 0, $count)
          Send-RelayJson -Socket $Socket -Value @{
            type = "response_chunk"
            id = [string]$Frame.id
            bodyBase64 = [Convert]::ToBase64String($slice)
          }
        }
      }
      finally {
        $responseStream.Dispose()
      }
    }

    Send-RelayJson -Socket $Socket -Value @{
      type = "response_end"
      id = [string]$Frame.id
    }
  }
  catch {
    try {
      Send-RelayJson -Socket $Socket -Value @{
        type = "response_error"
        id = [string]$Frame.id
        message = $_.Exception.Message
      }
    }
    catch {
      throw
    }
  }
  finally {
    if ($response) { $response.Dispose() }
    if ($request) { $request.Dispose() }
  }
}

$httpClient = $null
try {
  if (-not (Test-Path $TokenFile)) {
    throw "找不到 Fantasy Grounds 本地 API Key：$TokenFile。先运行 veyr-fgu-kraken-local-pc.ps1 或 veyr-fgu-local-pc.ps1。"
  }

  $token = (Get-Content $TokenFile -Raw).Trim()
  if ($token -notmatch '^[0-9a-fA-F]{64}$') {
    throw "Fantasy Grounds 本地 API Key 格式异常。"
  }

  Add-Type -AssemblyName System.Net.Http

  $httpClient = [System.Net.Http.HttpClient]::new()
  $httpClient.Timeout = [System.Threading.Timeout]::InfiniteTimeSpan

  Write-Host "Veyr Fantasy Grounds Cloudflare Relay 已启用。"
  Write-Host "固定入口: https://just.h24037702.workers.dev/api/fgu-relay/mcp"
  Write-Host "本机 MCP: $LocalMcpUrl"
  Write-Host "不再使用 reverse SSH；网络闪断后会自动重连。"

  while ($true) {
    $socket = [System.Net.WebSockets.ClientWebSocket]::new()
    try {
      $socket.Options.KeepAliveInterval = [TimeSpan]::FromSeconds(20)
      $socket.Options.SetRequestHeader("X-API-Key", $token)
      $socket.Options.SetRequestHeader("User-Agent", "Veyr-FGU-Relay/1")

      Write-Host ("[{0}] 正在连接 Cloudflare Relay…" -f (Get-Date).ToString("HH:mm:ss"))
      $socket.ConnectAsync(
        [Uri]$RelayUrl,
        [System.Threading.CancellationToken]::None
      ).GetAwaiter().GetResult()

      Write-Host ("[{0}] Fantasy Grounds Relay 在线。" -f (Get-Date).ToString("HH:mm:ss"))
      Send-RelayJson -Socket $socket -Value @{
        type = "ready"
        localMcp = $LocalMcpUrl
      }

      while ($socket.State -eq [System.Net.WebSockets.WebSocketState]::Open) {
        $text = Receive-RelayText -Socket $socket
        if ($null -eq $text) {
          break
        }
        if ($text -eq "pong") {
          continue
        }

        $frame = $text | ConvertFrom-Json
        if ($frame.type -eq "request") {
          Invoke-LocalMcpRequest -Socket $socket -Frame $frame -HttpClient $httpClient
        }
      }
    }
    catch {
      Write-Host ("[{0}] Relay 暂时断开：{1}" -f (Get-Date).ToString("HH:mm:ss"), $_.Exception.Message)
    }
    finally {
      try { $socket.Dispose() } catch {}
    }

    Start-Sleep -Seconds $ReconnectDelaySeconds
  }
}
finally {
  if ($httpClient) {
    try { $httpClient.Dispose() } catch {}
  }
  try { $mutex.ReleaseMutex() } catch {}
  $mutex.Dispose()
}
