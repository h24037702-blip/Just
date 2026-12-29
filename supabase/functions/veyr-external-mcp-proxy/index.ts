/// <reference types="npm:@supabase/functions-js@2.110.8/src/edge-runtime.d.ts" />
import { createClient } from 'npm:@supabase/supabase-js@2.110.8'
import { isAllowedBrowserOrigin } from '../_shared/cors.ts'
import { getOwnerUserId } from '../_shared/owner.ts'
import { parseSafeProviderBaseUrl } from '../_shared/provider-security.ts'
import { getSupabaseAdminKey, isApprovedSupabaseSecretKey } from '../_shared/supabase_secret.ts'

type ExternalServerRow = {
  id: string
  user_id: string
  name: string
  slug: string
  endpoint_url: string
  enabled: boolean
}

type CredentialRow = {
  server_id: string
  header_name: string
  header_value: string
}

type JsonRpcEnvelope = {
  jsonrpc?: unknown
  id?: unknown
  result?: Record<string, unknown>
  error?: { code?: unknown; message?: unknown }
}

type CachedRemoteSession = {
  endpoint: string
  credentialHeaderName: string | null
  credentialHeaderValue: string | null
  protocolVersion: string
  sessionId: string
  expiresAt: number
}

type RemoteCircuitState = {
  consecutiveFailures: number
  openedUntil: number
  lastError: string
}

class RemoteCircuitOpenError extends Error {
  readonly retryAt: number

  constructor(retryAt: number, lastError: string) {
    const seconds = Math.max(1, Math.ceil((retryAt - Date.now()) / 1000))
    super(`External MCP 暂时离线降级；约 ${seconds} 秒后可自动重试。最近错误：${lastError}`)
    this.name = 'RemoteCircuitOpenError'
    this.retryAt = retryAt
  }
}

const remoteSessionCache = new Map<string, CachedRemoteSession>()
const remoteCircuitByServer = new Map<string, RemoteCircuitState>()

const REQUEST_TIMEOUT_MS = 4_000
const TOOL_CALL_TIMEOUT_MS = 90_000
const SESSION_REUSE_TTL_MS = 60_000
const REMOTE_CIRCUIT_FAILURE_THRESHOLD = 2
const REMOTE_CIRCUIT_COOLDOWN_MS = 3 * 60_000
const REMOTE_CIRCUIT_SLOW_FAILURE_MS = 4_000
const MAX_ENABLED_SERVERS = 20
const MAX_TOOLS_PER_SERVER = 100
const ALLOWED_CREDENTIAL_HEADERS = new Set(['Authorization', 'X-API-Key', 'X-Auth-Token'])
const BRIGHT_DATA_SLUG = 'brightdata'
const BRIGHT_DATA_HOST = 'mcp.brightdata.com'

const corsHeadersForOrigin = (origin: string): Record<string, string> => ({
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-veyr-worker-generation-id, x-veyr-worker-claim-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin',
})

const jsonResponse = (
  payload: Record<string, unknown>,
  status: number,
  corsHeaders: Record<string, string>,
) => new Response(JSON.stringify(payload), {
  status,
  headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
})

const verifyUser = async (supabaseUrl: string, apiKey: string, authorization: string) => {
  const response = await fetch(new URL('/auth/v1/user', supabaseUrl), {
    headers: { apikey: apiKey, Authorization: authorization },
    redirect: 'error',
  })
  if (!response.ok) return ''
  const payload = await response.json().catch(() => null) as { id?: unknown } | null
  return typeof payload?.id === 'string' ? payload.id : ''
}

const safeEndpointLabel = (endpoint?: URL) => {
  if (!endpoint) return ''
  const safe = new URL(endpoint.href)
  for (const key of ['token', 'api_token', 'api_key', 'key']) {
    if (safe.searchParams.has(key)) safe.searchParams.set(key, '***')
  }
  return safe.href
}

const parseJsonRpcResponse = async (
  response: Response,
  requestId: string,
  endpoint?: URL,
) => {
  const contentType = response.headers.get('content-type') ?? ''
  if (contentType.includes('text/event-stream')) {
    const text = await response.text()
    for (const line of text.split('\n')) {
      if (!line.trim().startsWith('data:')) continue
      const raw = line.trim().replace(/^data:\s*/u, '')
      if (!raw || raw === '[DONE]') continue
      try {
        const parsed = JSON.parse(raw) as JsonRpcEnvelope
        if (parsed.id === requestId) return parsed
      } catch {
        // Ignore keepalive or non-JSON SSE frames.
      }
    }
    throw new Error('远程 MCP 的 SSE 响应缺少匹配结果')
  }

  const raw = await response.text()
  if (!raw.trim()) {
    throw new Error(`远程 MCP 返回空响应${endpoint ? `：${safeEndpointLabel(endpoint)}` : ''}`)
  }
  try {
    return JSON.parse(raw) as JsonRpcEnvelope
  } catch {
    const preview = raw.replace(/\s+/gu, ' ').trim().slice(0, 240)
    throw new Error(
      `远程 MCP 返回非 JSON 响应（${contentType || 'content-type 未提供'}）${endpoint ? `：${safeEndpointLabel(endpoint)}` : ''}；正文开头：${preview || '空'}`,
    )
  }
}

const describeRemoteHttpFailure = async (
  phase: string,
  endpoint: URL,
  response: Response,
) => {
  const body = await response.text().catch(() => '')
  const preview = body.replace(/\s+/gu, ' ').trim().slice(0, 240)
  const hostname = endpoint.hostname.toLowerCase().replace(/\.$/u, '')
  if (hostname === BRIGHT_DATA_HOST && (response.status === 401 || response.status === 403)) {
    return `Bright Data MCP ${phase} HTTP ${response.status}：API Token 缺失、无效或无权访问当前工具组。`
  }
  if (response.status === 404 && /Application not found/iu.test(body)) {
    return `远程 MCP ${phase} HTTP 404：${endpoint.origin} 当前没有绑定可用的 Railway Application。这个公开域名已经失效、被删除，或没有绑定到当前 service；请在 Railway 当前 service 的 Networking / Domain 复制现用域名，再继续使用 endpoint 路径 ${endpoint.pathname || '/mcp'}。`
  }
  return `远程 MCP ${phase} HTTP ${response.status}: ${preview || response.statusText || '空响应'}`
}

const MCP_LEGACY_PROTOCOL_VERSION = '2025-11-25'
const MCP_CLIENT_INFO = { name: 'Veyr External MCP Proxy', version: '1.0.0' }

const buildRemoteHeaders = (
  credential: CredentialRow | null,
  protocolVersion?: string,
  sessionId?: string | null,
): Record<string, string> => {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  }
  if (credential) {
    if (!ALLOWED_CREDENTIAL_HEADERS.has(credential.header_name)) {
      throw new Error('远程 MCP 凭据 header 不在允许范围内')
    }
    headers[credential.header_name] = credential.header_value
  }
  if (protocolVersion) headers['MCP-Protocol-Version'] = protocolVersion
  if (sessionId) headers['Mcp-Session-Id'] = sessionId
  return headers
}

const resolveRemoteTarget = (
  server: ExternalServerRow,
  endpoint: URL,
  credential: CredentialRow | null,
): { endpoint: URL; credential: CredentialRow | null } => {
  if (server.slug !== BRIGHT_DATA_SLUG) return { endpoint, credential }

  const hostname = endpoint.hostname.toLowerCase().replace(/\.$/u, '')
  if (hostname !== BRIGHT_DATA_HOST || endpoint.pathname !== '/mcp') {
    throw new Error('Bright Data MCP 只允许官方 https://mcp.brightdata.com/mcp endpoint')
  }
  if (endpoint.searchParams.has('token')) {
    throw new Error('Bright Data token 不能保存在公开 endpoint；请使用 private credential。')
  }
  const token = credential?.header_value?.trim() ?? ''
  if (!token) {
    throw new Error('Bright Data MCP 尚未配置 private API Token')
  }

  const resolved = new URL(endpoint.href)
  resolved.searchParams.set('token', token)
  return { endpoint: resolved, credential: null }
}

const postRemoteJsonRpc = async ({
  endpoint,
  credential,
  envelope,
  protocolVersion,
  sessionId,
  timeoutMs,
}: {
  endpoint: URL
  credential: CredentialRow | null
  envelope: Record<string, unknown>
  protocolVersion?: string
  sessionId?: string | null
  timeoutMs?: number
}) => {
  return await fetch(endpoint, {
    method: 'POST',
    headers: buildRemoteHeaders(credential, protocolVersion, sessionId),
    body: JSON.stringify(envelope),
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs ?? REQUEST_TIMEOUT_MS),
  })
}

const initializeRemoteMcp = async (
  endpoint: URL,
  credential: CredentialRow | null,
): Promise<{ protocolVersion: string; sessionId: string | null }> => {
  const requestId = crypto.randomUUID()
  const response = await postRemoteJsonRpc({
    endpoint,
    credential,
    envelope: {
      jsonrpc: '2.0',
      id: requestId,
      method: 'initialize',
      params: {
        protocolVersion: MCP_LEGACY_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: MCP_CLIENT_INFO,
      },
    },
  })
  if (!response.ok) {
    throw new Error(await describeRemoteHttpFailure('initialize', endpoint, response))
  }
  const sessionId = response.headers.get('mcp-session-id')
  const envelope = await parseJsonRpcResponse(response, requestId, endpoint)
  if (envelope.error) {
    throw new Error(`远程 MCP initialize 错误 ${String(envelope.error.code ?? '')}: ${String(envelope.error.message ?? '未知错误')}`)
  }
  const negotiated = typeof envelope.result?.protocolVersion === 'string'
    ? envelope.result.protocolVersion
    : MCP_LEGACY_PROTOCOL_VERSION

  const initialized = await postRemoteJsonRpc({
    endpoint,
    credential,
    protocolVersion: negotiated,
    sessionId,
    envelope: { jsonrpc: '2.0', method: 'notifications/initialized' },
  })
  if (!initialized.ok) {
    throw new Error(await describeRemoteHttpFailure('initialized', endpoint, initialized))
  }

  return { protocolVersion: negotiated, sessionId }
}

const closeRemoteMcpSession = async (
  endpoint: URL,
  credential: CredentialRow | null,
  protocolVersion: string,
  sessionId: string | null,
) => {
  if (!sessionId) return
  try {
    const response = await fetch(endpoint, {
      method: 'DELETE',
      headers: buildRemoteHeaders(credential, protocolVersion, sessionId),
      redirect: 'error',
      signal: AbortSignal.timeout(5_000),
    })
    if (!response.ok && response.status !== 404 && response.status !== 405) {
      console.warn('[external-mcp] remote session cleanup failed', response.status)
    }
  } catch (error) {
    console.warn('[external-mcp] remote session cleanup failed', error)
  }
}

const cachedSessionMatches = (
  cached: CachedRemoteSession,
  endpoint: URL,
  credential: CredentialRow | null,
) =>
  cached.endpoint === endpoint.href
  && cached.credentialHeaderName === (credential?.header_name ?? null)
  && cached.credentialHeaderValue === (credential?.header_value ?? null)
  && cached.expiresAt > Date.now()

const activeRemoteCircuit = (serverId: string, now = Date.now()) => {
  const state = remoteCircuitByServer.get(serverId)
  if (!state || state.openedUntil <= 0) return null
  if (state.openedUntil <= now) {
    remoteCircuitByServer.delete(serverId)
    return null
  }
  return state
}

const resetRemoteCircuit = (serverId: string) => {
  remoteCircuitByServer.delete(serverId)
}

const recordRemoteFailure = (
  serverId: string,
  error: unknown,
  elapsedMs: number,
): RemoteCircuitState => {
  const now = Date.now()
  const previous = remoteCircuitByServer.get(serverId)
  const consecutiveFailures = previous && previous.openedUntil > now
    ? previous.consecutiveFailures + 1
    : previous && previous.openedUntil <= 0
      ? previous.consecutiveFailures + 1
      : 1
  const lastError = error instanceof Error ? error.message : String(error)
  const shouldOpen = consecutiveFailures >= REMOTE_CIRCUIT_FAILURE_THRESHOLD
    || elapsedMs >= REMOTE_CIRCUIT_SLOW_FAILURE_MS
  const state: RemoteCircuitState = {
    consecutiveFailures,
    openedUntil: shouldOpen ? now + REMOTE_CIRCUIT_COOLDOWN_MS : 0,
    lastError,
  }
  remoteCircuitByServer.set(serverId, state)
  return state
}

const acquireRemoteMcpSession = async (
  server: ExternalServerRow,
  endpoint: URL,
  credential: CredentialRow | null,
  forceFresh = false,
) => {
  const cached = remoteSessionCache.get(server.id)
  if (!forceFresh && cached && cachedSessionMatches(cached, endpoint, credential)) {
    return {
      protocolVersion: cached.protocolVersion,
      sessionId: cached.sessionId,
      reused: true,
    }
  }

  if (cached) remoteSessionCache.delete(server.id)
  const initialized = await initializeRemoteMcp(endpoint, credential)
  if (initialized.sessionId) {
    remoteSessionCache.set(server.id, {
      endpoint: endpoint.href,
      credentialHeaderName: credential?.header_name ?? null,
      credentialHeaderValue: credential?.header_value ?? null,
      protocolVersion: initialized.protocolVersion,
      sessionId: initialized.sessionId,
      expiresAt: Date.now() + SESSION_REUSE_TTL_MS,
    })
  }
  return { ...initialized, reused: false }
}

const sendRemoteRequest = async ({
  server,
  credential,
  method,
  params,
  bypassCircuit = false,
}: {
  server: ExternalServerRow
  credential: CredentialRow | null
  method: 'tools/list' | 'tools/call'
  params?: Record<string, unknown>
  bypassCircuit?: boolean
}) => {
  if (!bypassCircuit) {
    const circuit = activeRemoteCircuit(server.id)
    if (circuit) throw new RemoteCircuitOpenError(circuit.openedUntil, circuit.lastError)
  }

  const baseEndpoint = parseSafeProviderBaseUrl(server.endpoint_url)
  if (!baseEndpoint) throw new Error('远程 MCP endpoint 不是安全的公开 HTTPS 地址')
  const target = resolveRemoteTarget(server, baseEndpoint, credential)
  const endpoint = target.endpoint
  const requestCredential = target.credential
  const timeoutMs = method === 'tools/call' ? TOOL_CALL_TIMEOUT_MS : REQUEST_TIMEOUT_MS

  const execute = async (forceFresh = false): Promise<Record<string, unknown>> => {
    const session = await acquireRemoteMcpSession(server, endpoint, requestCredential, forceFresh)
    const requestId = crypto.randomUUID()
    try {
      const response = await postRemoteJsonRpc({
        endpoint,
        credential: requestCredential,
        protocolVersion: session.protocolVersion,
        sessionId: session.sessionId,
        timeoutMs,
        envelope: { jsonrpc: '2.0', id: requestId, method, ...(params ? { params } : {}) },
      })
      if (!response.ok) {
        throw new Error(await describeRemoteHttpFailure(method, endpoint, response))
      }
      const envelope = await parseJsonRpcResponse(response, requestId, endpoint)
      if (envelope.error) {
        throw new Error(`远程 MCP JSON-RPC 错误 ${String(envelope.error.code ?? '')}: ${String(envelope.error.message ?? '未知错误')}`)
      }
      if (session.sessionId) {
        const cached = remoteSessionCache.get(server.id)
        if (cached) cached.expiresAt = Date.now() + SESSION_REUSE_TTL_MS
      }
      return envelope.result ?? {}
    } catch (error) {
      if (session.sessionId) remoteSessionCache.delete(server.id)
      if (session.reused) {
        await closeRemoteMcpSession(endpoint, requestCredential, session.protocolVersion, session.sessionId)
        return await execute(true)
      }
      throw error
    }
  }

  const startedAt = Date.now()
  try {
    const result = await execute(false)
    resetRemoteCircuit(server.id)
    return result
  } catch (error) {
    if (error instanceof RemoteCircuitOpenError) throw error
    const circuit = recordRemoteFailure(server.id, error, Date.now() - startedAt)
    if (circuit.openedUntil > Date.now()) {
      throw new RemoteCircuitOpenError(circuit.openedUntil, circuit.lastError)
    }
    throw error
  }
}

Deno.serve(async (request) => {
  const origin = request.headers.get('origin') ?? ''
  const corsHeaders = corsHeadersForOrigin(origin)
  try {
  if (origin && !isAllowedBrowserOrigin(origin)) {
    return jsonResponse({ error: '来源不允许' }, 403, corsHeaders)
  }
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
  if (request.method !== 'POST') return jsonResponse({ error: '只支持 POST' }, 405, corsHeaders)

  const authorization = request.headers.get('authorization') ?? ''
  const apiKey = request.headers.get('apikey') ?? ''
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
  if (!authorization || !apiKey || !supabaseUrl) {
    return jsonResponse({ error: '缺少身份或服务配置' }, 401, corsHeaders)
  }

  let admin
  try {
    admin = createClient(supabaseUrl, getSupabaseAdminKey(), {
      auth: { autoRefreshToken: false, persistSession: false },
    })
  } catch (error) {
    console.error('[external-mcp] admin client unavailable', error)
    return jsonResponse({ error: '服务凭据不可用' }, 500, corsHeaders)
  }

  const workerGenerationId = request.headers.get('x-veyr-worker-generation-id')?.trim() ?? ''
  const workerClaimToken = request.headers.get('x-veyr-worker-claim-token')?.trim() ?? ''
  const internalWorker = isApprovedSupabaseSecretKey(apiKey) && Boolean(workerGenerationId && workerClaimToken)

  let userId = ''
  if (internalWorker) {
    const { data: generation, error: generationError } = await admin
      .from('veyr_chat_generations')
      .select('user_id')
      .eq('id', workerGenerationId)
      .eq('worker_claim_token', workerClaimToken)
      .eq('worker_state', 'running')
      .eq('background_mode', 'detached')
      .maybeSingle()
    if (generationError || !generation) {
      return jsonResponse({ error: '后台任务 claim 无效或已过期' }, 403, corsHeaders)
    }
    userId = generation.user_id
  } else {
    try {
      userId = await verifyUser(supabaseUrl, apiKey, authorization)
    } catch {
      return jsonResponse({ error: '身份令牌无效' }, 401, corsHeaders)
    }
    if (!userId) return jsonResponse({ error: '身份令牌无效' }, 401, corsHeaders)
  }

  let ownerId = ''
  try {
    ownerId = getOwnerUserId()
  } catch (ownerError) {
    const ownerMessage = ownerError instanceof Error ? ownerError.message : String(ownerError)
    try {
      const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 2 })
      if (error) throw error
      const users = data?.users ?? []
      if (users.length === 1 && users[0]?.id) {
        ownerId = users[0].id
        console.warn('[external-mcp] owner UUID secret invalid; recovered the unique Auth user')
      } else {
        return jsonResponse({
          error: `External MCP 服务配置异常：${ownerMessage}; 自动恢复要求恰好一个 Auth 用户（当前 ${users.length} 个）`,
        }, 500, corsHeaders)
      }
    } catch (fallbackError) {
      return jsonResponse({
        error: `External MCP 服务配置异常：${ownerMessage}; 自动恢复失败：${fallbackError instanceof Error ? fallbackError.message : String(fallbackError)}`,
      }, 500, corsHeaders)
    }
  }
  if (userId !== ownerId) return jsonResponse({ error: '无权访问' }, 403, corsHeaders)

  const body = await request.json().catch(() => null) as {
    action?: unknown
    server_id?: unknown
    server_slug?: unknown
    tool_name?: unknown
    arguments?: unknown
    cooldowns?: unknown
  } | null
  const action = body?.action
  if (action !== 'list' && action !== 'probe' && action !== 'call' && action !== 'call_slug') {
    return jsonResponse({ error: '未知 action' }, 400, corsHeaders)
  }

  const clientCooldownByServer = new Map<string, number>()
  const cooldownCandidates = action === 'list' && Array.isArray(body?.cooldowns)
    ? body.cooldowns
    : []
  if (cooldownCandidates.length > 0) {
    const now = Date.now()
    for (const candidate of cooldownCandidates.slice(0, MAX_ENABLED_SERVERS)) {
      if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) continue
      const item = candidate as { server_id?: unknown; retry_at?: unknown }
      if (typeof item.server_id !== 'string' || typeof item.retry_at !== 'number' || !Number.isFinite(item.retry_at)) continue
      const retryAt = Math.min(item.retry_at, now + REMOTE_CIRCUIT_COOLDOWN_MS)
      if (retryAt > now) clientCooldownByServer.set(item.server_id, retryAt)
    }
  }

  let serverQuery = admin
    .from('veyr_external_mcp_servers')
    .select('id,user_id,name,slug,endpoint_url,enabled')
    .eq('user_id', userId)
  if (action === 'list') {
    // The Veyr Source Gateway lives on a small free Railway instance and has a
    // stable four-tool contract. Generic discovery must not wake it just to ask
    // tools/list; the client exposes its fixed schemas locally and calls by slug.
    serverQuery = serverQuery
      .eq('enabled', true)
      .order('created_at', { ascending: true })
      .limit(MAX_ENABLED_SERVERS + 1)
  } else if (action === 'call_slug') {
    const serverSlug = typeof body?.server_slug === 'string' ? body.server_slug.trim().toLowerCase() : ''
    if (serverSlug !== 'veyr_gateway') return jsonResponse({ error: 'call_slug 仅用于 Veyr Source Gateway' }, 400, corsHeaders)
    serverQuery = serverQuery.eq('slug', serverSlug).limit(1)
  } else {
    const serverId = typeof body?.server_id === 'string' ? body.server_id : ''
    if (!serverId) return jsonResponse({ error: '缺少 server_id' }, 400, corsHeaders)
    serverQuery = serverQuery.eq('id', serverId).limit(1)
  }

  const { data: serverData, error: serverError } = await serverQuery
  if (serverError) {
    console.error('[external-mcp] server query failed', serverError.code)
    return jsonResponse({ error: '读取 External MCP Registry 失败' }, 500, corsHeaders)
  }
  const registered = (serverData ?? []) as ExternalServerRow[]
  const gateway = action === 'list' ? registered.find(server => server.slug === 'veyr_gateway') : undefined
  const servers = action === 'list'
    ? registered.filter(server => server.slug !== 'veyr_gateway').slice(0, MAX_ENABLED_SERVERS)
    : registered
  if (action !== 'list' && servers.length === 0) {
    return jsonResponse({ error: 'External MCP server 不存在' }, 404, corsHeaders)
  }

  const credentialServerIds = servers
    .filter((server) => action !== 'list' || !clientCooldownByServer.has(server.id))
    .map((server) => server.id)
  const { data: credentialData, error: credentialError } = credentialServerIds.length > 0
    ? await admin.rpc('veyr_external_mcp_credentials_for_edge', {
        p_user_id: userId,
        p_server_ids: credentialServerIds,
      })
    : { data: [] as CredentialRow[], error: null }
  if (credentialError) {
    console.error('[external-mcp] credential RPC failed', credentialError.code)
    return jsonResponse({
      error: `读取 External MCP 凭据失败${credentialError.code ? ` (${credentialError.code})` : ''}`,
    }, 500, corsHeaders)
  }
  const credentialByServer = new Map(
    ((credentialData ?? []) as CredentialRow[]).map((row) => [row.server_id, row]),
  )

  if (action === 'call' || action === 'call_slug') {
    const server = servers[0]
    if (!server.enabled) return jsonResponse({ error: '这个 External MCP 当前已停用' }, 409, corsHeaders)
    const toolName = typeof body?.tool_name === 'string' ? body.tool_name.trim() : ''
    if (!toolName || toolName.length > 128) return jsonResponse({ error: '无效 tool_name' }, 400, corsHeaders)
    const args = body?.arguments && typeof body.arguments === 'object' && !Array.isArray(body.arguments)
      ? body.arguments as Record<string, unknown>
      : {}
    try {
      const result = await sendRemoteRequest({
        server,
        credential: credentialByServer.get(server.id) ?? null,
        method: 'tools/call',
        params: { name: toolName, arguments: args },
      })
      return jsonResponse({ result }, 200, corsHeaders)
    } catch (error) {
      if (error instanceof RemoteCircuitOpenError) {
        return jsonResponse({
          error: error.message,
          status: 'offline_degraded',
          retry_at: error.retryAt,
        }, 503, corsHeaders)
      }
      return jsonResponse({ error: error instanceof Error ? error.message : String(error) }, 502, corsHeaders)
    }
  }

  const targets = action === 'probe' ? servers.slice(0, 1) : servers
  const results = await Promise.all(targets.map(async (server) => {
    const hintedRetryAt = action === 'list' ? clientCooldownByServer.get(server.id) : undefined
    if (hintedRetryAt && hintedRetryAt > Date.now()) {
      return {
        id: server.id,
        name: server.name,
        slug: server.slug,
        status: 'offline_degraded',
        tools: [],
        error: 'External MCP 仍在 3 分钟静默熔断期；普通聊天本轮未重新连接。',
        retry_at: hintedRetryAt,
      }
    }
    try {
      const result = await sendRemoteRequest({
        server,
        credential: credentialByServer.get(server.id) ?? null,
        method: 'tools/list',
        bypassCircuit: action === 'probe',
      })
      const tools = Array.isArray(result.tools)
        ? result.tools.slice(0, MAX_TOOLS_PER_SERVER)
        : []
      return { id: server.id, name: server.name, slug: server.slug, status: 'ok', tools, error: null, retry_at: null }
    } catch (error) {
      if (error instanceof RemoteCircuitOpenError) {
        return {
          id: server.id,
          name: server.name,
          slug: server.slug,
          status: 'offline_degraded',
          tools: [],
          error: error.message,
          retry_at: error.retryAt,
        }
      }
      return {
        id: server.id,
        name: server.name,
        slug: server.slug,
        status: 'error',
        tools: [],
        error: error instanceof Error ? error.message : String(error),
        retry_at: null,
      }
    }
  }))
  return jsonResponse({ servers: results, gateway: gateway ? { id: gateway.id, name: gateway.name } : null }, 200, corsHeaders)
  } catch (error) {
    console.error('[external-mcp] unhandled request failure', error)
    return jsonResponse({
      error: `External MCP 未捕获异常：${error instanceof Error ? error.message : String(error)}`,
    }, 500, corsHeaders)
  }
})
