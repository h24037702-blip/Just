import { getRuntimeToolDiagnostics, recordMcpDiscovery, type McpServerDiagnostic } from './runtimeToolDiagnostics'
import { checkXhsRiskGate, isXhsAutoReadArmed, recordXhsCallStarted, recordXhsOutcome } from './xhsRiskGuard'
import { FREE_GATEWAY_SLUG, freeGatewayOriginalToolName, listConfiguredFreeGatewayTools } from './freeGateway'
import {
  applyBilibiliPreferencesToArguments,
  purifyBilibiliToolResult,
} from './bilibiliPurification'

// Veyr MCP 客户端：聚合主兼容工具箱、机器资料库与可选 Web Search 工具箱。
// 普通工具 schema 来自服务端 tools/list。Free Gate 是唯一固定-schema例外：它故意不参加通用远程探测，避免免费 Railway 实例被无关回合唤醒。

export type McpToolDefinition = {
  type: 'function'
  function: {
    name: string
    description?: string
    parameters: Record<string, unknown>
  }
}

export type McpAuth = {
  accessToken: string
  anonKey: string
}

type JsonRpcResponse = {
  jsonrpc: '2.0'
  id: number | string | null
  result?: Record<string, unknown>
  error?: { code: number; message: string }
}

type McpServerKey = 'main' | 'library' | 'knowledge' | 'lounge' | 'web' | 'weread'

type McpToolRoute =
  | { kind: 'internal'; serverKey: McpServerKey }
  | { kind: 'external'; serverId: string; slug: string; originalName: string }


export type SerializableMcpToolRoute =
  | { kind: 'internal'; functionName: string; toolName: string }
  | { kind: 'external'; serverId: string; slug: string; originalName: string; toolName: string }
  | { kind: 'external_slug'; slug: string; originalName: string; toolName: string }


type McpServerDefinition = {
  key: McpServerKey
  functionName: string
}

const MCP_SERVERS: readonly McpServerDefinition[] = [
  { key: 'main', functionName: 'hamster-mcp' },
  { key: 'library', functionName: 'veyr-library-mcp' },
  { key: 'knowledge', functionName: 'hamster-knowledge-mcp' },
  { key: 'lounge', functionName: 'hamster-lounge-mcp' },
  { key: 'web', functionName: 'veyr-web-search-mcp' },
  { key: 'weread', functionName: 'veyr-weread-mcp' },
] as const

const TOOLS_CACHE_TTL_MS = 5 * 60 * 1000
const PARTIAL_TOOLS_CACHE_TTL_MS = 30 * 1000
const REQUEST_TIMEOUT_MS = 30 * 1000
const EXTERNAL_TOOL_TIMEOUT_MS = 100 * 1000
const IMAGE_GENERATION_TIMEOUT_MS = 120 * 1000

// Travel is retired from the Veyr runtime. Keep dormant backend/data for
// historical compatibility, but never expose these tools to model surfaces.
const RETIRED_MCP_TOOL_NAMES = new Set([
  'list_trips',
  'read_trip',
  'add_trip',
  'update_trip',
  'write_trip_plan',
  'update_trip_stop',
  'delete_trip_stop',
  'add_travel_comment',
])

let cachedTools: McpToolDefinition[] | null = null
let cachedToolsExpiresAt = 0
const toolRouteByName = new Map<string, McpToolRoute>()
const externalMcpCooldownHints = new Map<string, { retryAt: number; error: string | null }>()

const activeExternalMcpCooldownHints = () => {
  const now = Date.now()
  const active: Array<{ server_id: string; retry_at: number }> = []
  for (const [serverId, hint] of externalMcpCooldownHints) {
    if (hint.retryAt <= now) {
      externalMcpCooldownHints.delete(serverId)
      continue
    }
    active.push({ server_id: serverId, retry_at: hint.retryAt })
  }
  return active
}

export const clearExternalMcpCircuitHint = (serverId: string) => {
  externalMcpCooldownHints.delete(serverId)
  invalidateMcpToolsCache()
}

export const invalidateMcpToolsCache = () => {
  cachedTools = null
  cachedToolsExpiresAt = 0
  toolRouteByName.clear()
}


export const snapshotMcpToolRoutes = (names: Iterable<string>): Record<string, SerializableMcpToolRoute> => {
  const snapshot: Record<string, SerializableMcpToolRoute> = {}
  for (const name of names) {
    const freeGatewayName = freeGatewayOriginalToolName(name)
    if (freeGatewayName) {
      snapshot[name] = {
        kind: 'external_slug',
        slug: FREE_GATEWAY_SLUG,
        originalName: freeGatewayName,
        toolName: name,
      }
      continue
    }
    const route = toolRouteByName.get(name)
    if (!route) continue
    if (route.kind === 'internal') {
      snapshot[name] = {
        kind: 'internal',
        functionName: serverDefinition(route.serverKey).functionName,
        toolName: name,
      }
      continue
    }
    snapshot[name] = {
      kind: 'external',
      serverId: route.serverId,
      slug: route.slug,
      originalName: route.originalName,
      toolName: name,
    }
  }
  return snapshot
}

const buildEndpoint = (server: McpServerDefinition) =>
  `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/${server.functionName}`

const serverDefinition = (key: McpServerKey) => {
  const server = MCP_SERVERS.find((candidate) => candidate.key === key)
  if (!server) throw new Error(`未知 MCP server: ${key}`)
  return server
}

const fallbackServerForTool = (name: string): McpServerKey => {
  if (name.startsWith('library_')) return 'library'
  if (name === 'web_search' || name === 'academic_search' || name.startsWith('ao3_') || name === 'rss_read' || name === 'podcast_transcript_read') return 'web'
  if (
    name.includes('diary') ||
    name.startsWith('lounge_') ||
    name.startsWith('council_') ||
    name.startsWith('mailbox_')
  ) return 'lounge'
  if (
    name.includes('wiki') ||
    name.includes('archive') ||
    name.startsWith('stash_')
  ) return 'knowledge'
  return 'main'
}

let requestSequence = 0

// AbortSignal.any 在较旧浏览器（如 Safari < 17.4）中不存在，缺失时手动桥接两个信号，
// 避免 fetch 前抛 TypeError 导致工具被静默禁用。
const combineSignals = (signal: AbortSignal, timeoutSignal: AbortSignal): AbortSignal => {
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([signal, timeoutSignal])
  }
  if (signal.aborted) {
    return signal
  }
  if (timeoutSignal.aborted) {
    return timeoutSignal
  }
  const controller = new AbortController()
  signal.addEventListener('abort', () => controller.abort(signal.reason), { once: true })
  timeoutSignal.addEventListener('abort', () => controller.abort(timeoutSignal.reason), { once: true })
  return controller.signal
}

const parseJsonRpcResponse = async (response: Response, requestId: number): Promise<JsonRpcResponse> => {
  const contentType = response.headers.get('content-type') ?? ''
  if (contentType.includes('text/event-stream')) {
    // 无状态 Streamable HTTP 也可能以 SSE 包裹单条 JSON-RPC 响应。
    const text = await response.text()
    const dataLines = text
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.replace(/^data:\s*/, ''))
    for (const line of dataLines) {
      try {
        const parsed = JSON.parse(line) as JsonRpcResponse
        if (parsed.id === requestId) {
          return parsed
        }
      } catch {
        // 跳过非 JSON 数据行
      }
    }
    throw new Error('MCP 响应中未找到匹配的 JSON-RPC 结果')
  }
  return (await response.json()) as JsonRpcResponse
}

const sendJsonRpc = async (
  auth: McpAuth,
  serverKey: McpServerKey,
  method: string,
  params?: Record<string, unknown>,
  signal?: AbortSignal,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<Record<string, unknown>> => {
  requestSequence += 1
  const requestId = requestSequence
  const timeoutSignal = AbortSignal.timeout(timeoutMs)
  const server = serverDefinition(serverKey)
  const response = await fetch(buildEndpoint(server), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${auth.accessToken}`,
      apikey: auth.anonKey,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: requestId,
      method,
      ...(params ? { params } : {}),
    }),
    signal: signal ? combineSignals(signal, timeoutSignal) : timeoutSignal,
  })
  if (!response.ok) {
    const errorText = await response.text()
    throw new Error(`${server.functionName} MCP 请求失败 (${response.status}): ${errorText.slice(0, 300)}`)
  }
  const payload = await parseJsonRpcResponse(response, requestId)
  if (payload.error) {
    throw new Error(`${server.functionName} MCP 错误 (${payload.error.code}): ${payload.error.message}`)
  }
  return payload.result ?? {}
}

const toOpenAiTool = (tool: Record<string, unknown>): McpToolDefinition | null => {
  const name = typeof tool.name === 'string' ? tool.name : ''
  if (!name) {
    return null
  }
  const description = typeof tool.description === 'string' ? tool.description : undefined
  const inputSchema =
    tool.inputSchema && typeof tool.inputSchema === 'object'
      ? (tool.inputSchema as Record<string, unknown>)
      : { type: 'object', properties: {} }
  return {
    type: 'function',
    function: {
      name,
      ...(description ? { description } : {}),
      parameters: inputSchema,
    },
  }
}

const listServerTools = async (
  auth: McpAuth,
  server: McpServerDefinition,
  signal?: AbortSignal,
) => {
  const result = await sendJsonRpc(auth, server.key, 'tools/list', undefined, signal)
  const rawTools = Array.isArray(result.tools) ? (result.tools as Array<Record<string, unknown>>) : []
  return rawTools
    .map(toOpenAiTool)
    .filter((tool): tool is McpToolDefinition =>
      tool !== null && !RETIRED_MCP_TOOL_NAMES.has(tool.function.name),
    )
}

type ExternalMcpServerResult = {
  id: string
  name: string
  slug: string
  status: 'ok' | 'error' | 'offline_degraded'
  tools?: Array<Record<string, unknown>>
  error: string | null
  retry_at?: number | null
}

const XHS_READ_ONLY_TOOLS = new Set([
  'check_login_status',
  'get_login_qrcode',
  'list_feeds',
  'search_feeds',
  'get_feed_detail',
  'user_profile',
  'get_unread_count',
  'list_notifications',
])

const MEDIA_READ_ONLY_TOOL_ALLOWLISTS: Record<string, ReadonlySet<string>> = {
  bilibili: new Set([
    'bili_resolve',
    'bili_video_info',
    'bili_danmaku',
    'bili_subtitles',
    'bili_chapters',
    'bili_comments',
    'bili_search',
    'bili_hot',
    'bili_user',
    'bili_live_room',
    'bili_account',
  ]),
  xiaohongshu: XHS_READ_ONLY_TOOLS,
  xiaohongshu_local: XHS_READ_ONLY_TOOLS,
}

const isXhsSlug = (slug: string) => slug === 'xiaohongshu' || slug === 'xiaohongshu_local'

const allowExternalTool = (slug: string, originalName: string) => {
  const allowlist = MEDIA_READ_ONLY_TOOL_ALLOWLISTS[slug]
  return allowlist ? allowlist.has(originalName) : true
}

export const externalMcpEndpoint = () => {
  if (typeof window !== 'undefined' && !['localhost', '127.0.0.1'].includes(window.location.hostname)) {
    return `${window.location.origin}/api/external-mcp-proxy`
  }
  return `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/veyr-external-mcp-proxy`
}

const externalToolName = (slug: string, originalName: string) => {
  const safeSlug = slug.toLowerCase().replace(/[^a-z0-9_]/gu, '_').slice(0, 24)
  const safeName = originalName.toLowerCase().replace(/[^a-z0-9_-]/gu, '_')
  return `ext_${safeSlug}__${safeName}`.slice(0, 64)
}

class ExternalMcpRequestError extends Error {
  readonly retryAt: number | null

  constructor(message: string, retryAt: number | null = null) {
    super(message)
    this.name = 'ExternalMcpRequestError'
    this.retryAt = retryAt
  }
}

const requestExternalMcp = async (
  auth: McpAuth,
  body: Record<string, unknown>,
  signal?: AbortSignal,
  timeoutMs = REQUEST_TIMEOUT_MS,
) => {
  const timeoutSignal = AbortSignal.timeout(timeoutMs)
  const response = await fetch(externalMcpEndpoint(), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${auth.accessToken}`,
      apikey: auth.anonKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: signal ? combineSignals(signal, timeoutSignal) : timeoutSignal,
  })
  const payload = await response.json().catch(() => null) as Record<string, unknown> | null
  if (!response.ok) {
    const message = typeof payload?.error === 'string' ? payload.error : `HTTP ${response.status}`
    const retryAt = payload?.status === 'offline_degraded' && typeof payload?.retry_at === 'number'
      ? payload.retry_at
      : null
    throw new ExternalMcpRequestError(`External MCP Registry 请求失败: ${message}`, retryAt)
  }
  return payload ?? {}
}

const listExternalMcpTools = async (auth: McpAuth, signal?: AbortSignal) => {
  const cooldowns = activeExternalMcpCooldownHints()
  const payload = await requestExternalMcp(auth, {
    action: 'list',
    ...(cooldowns.length > 0 ? { cooldowns } : {}),
  }, signal)
  const servers = Array.isArray(payload.servers)
    ? payload.servers.filter((item): item is ExternalMcpServerResult => Boolean(
        item
        && typeof item === 'object'
        && typeof (item as ExternalMcpServerResult).id === 'string'
        && typeof (item as ExternalMcpServerResult).slug === 'string',
      ))
    : []
  const tools: McpToolDefinition[] = []
  const routes = new Map<string, McpToolRoute>()
  const diagnostics: McpServerDiagnostic[] = []
  const gateway = payload.gateway as { id?: unknown; name?: unknown } | null | undefined
  if (gateway && typeof gateway.id === 'string' && !externalMcpCooldownHints.has(gateway.id)) {
    const fixed = listConfiguredFreeGatewayTools()
    for (const tool of fixed) {
      const name = tool.function.name
      routes.set(name, { kind: 'external', serverId: gateway.id, slug: FREE_GATEWAY_SLUG, originalName: freeGatewayOriginalToolName(name)! })
      tools.push(tool)
    }
    diagnostics.push({ key: 'external:veyr_gateway', functionName: typeof gateway.name === 'string' ? gateway.name : 'Veyr Source Gateway', status: 'ok', toolNames: fixed.map(tool => tool.function.name), error: null })
  }
  const localXhsReady = servers.some((server) =>
    server.slug === 'xiaohongshu_local' && server.status === 'ok',
  )

  for (const server of servers) {
    if (server.status === 'offline_degraded' && typeof server.retry_at === 'number') {
      externalMcpCooldownHints.set(server.id, { retryAt: server.retry_at, error: server.error })
    } else if (server.status === 'ok') {
      externalMcpCooldownHints.delete(server.id)
    }
    const serverToolNames: string[] = []
    const xhsLocked = isXhsSlug(server.slug) && !isXhsAutoReadArmed()
    const vpsXhsSuppressed = server.slug === 'xiaohongshu' && localXhsReady
    if (server.status === 'ok' && !xhsLocked && !vpsXhsSuppressed) {
      for (const rawTool of Array.isArray(server.tools) ? server.tools : []) {
        const converted = toOpenAiTool(rawTool)
        if (!converted) continue
        const originalName = converted.function.name
        if (!allowExternalTool(server.slug, originalName)) continue
        const namespacedName = externalToolName(server.slug, originalName)
        if (routes.has(namespacedName)) continue
        converted.function.name = namespacedName
        converted.function.description = `[External MCP: ${server.name}] ${converted.function.description ?? originalName}`
        routes.set(namespacedName, {
          kind: 'external',
          serverId: server.id,
          slug: server.slug,
          originalName,
        })
        serverToolNames.push(namespacedName)
        tools.push(converted)
      }
    }
    diagnostics.push({
      key: `external:${server.slug}`,
      functionName: server.name,
      status: server.status === 'offline_degraded'
        ? 'offline_degraded'
        : server.status === 'error'
          ? 'error'
          : serverToolNames.length > 0
            ? 'ok'
            : 'empty',
      toolNames: serverToolNames,
      error: xhsLocked
        ? '小红书自动读取当前锁定，未向聊天暴露工具。'
        : vpsXhsSuppressed
          ? '本机浏览器小红书已在线，VPS 版作为备用暂不暴露。'
          : server.error,
      retryAt: typeof server.retry_at === 'number' ? server.retry_at : null,
    })
  }
  return { tools, routes, diagnostics }
}

/**
 * 动态聚合主 MCP 与 Library MCP 工具列表（OpenAI function calling 格式），带 5 分钟缓存。
 * 任一 server 暂时不可用时保留其余 server，避免 Library 故障拖垮普通工具箱。
 */
export const listMcpTools = async (auth: McpAuth, signal?: AbortSignal): Promise<McpToolDefinition[]> => {
  if (cachedTools && Date.now() < cachedToolsExpiresAt) {
    const previousDiscovery = getRuntimeToolDiagnostics().mcpDiscovery
    recordMcpDiscovery({
      cacheHit: true,
      partial: previousDiscovery?.partial ?? false,
      cacheExpiresAt: cachedToolsExpiresAt,
      toolNames: cachedTools.map((tool) => tool.function.name),
      servers: previousDiscovery?.servers ?? [],
    })
    return cachedTools
  }

  const settled = await Promise.allSettled(
    MCP_SERVERS.map(async (server) => ({ server, tools: await listServerTools(auth, server, signal) })),
  )

  const tools: McpToolDefinition[] = []
  const nextRoutes = new Map<string, McpToolRoute>()
  const failures: string[] = []
  const serverDiagnostics: McpServerDiagnostic[] = settled.map((result, index) => {
    const server = MCP_SERVERS[index]
    if (result.status === 'rejected') {
      const error = result.reason instanceof Error ? result.reason.message : String(result.reason)
      failures.push(error)
      return {
        key: server.key,
        functionName: server.functionName,
        status: 'error' as const,
        toolNames: [] as string[],
        error,
      }
    }

    const { tools: serverTools } = result.value
    return {
      key: server.key,
      functionName: server.functionName,
      status: serverTools.length > 0 ? 'ok' as const : 'empty' as const,
      toolNames: serverTools.map((tool) => tool.function.name),
      error: null,
    }
  })

  for (const result of settled) {
    if (result.status === 'rejected') continue
    const { server, tools: serverTools } = result.value
    for (const tool of serverTools) {
      const name = tool.function.name
      if (nextRoutes.has(name)) {
        console.warn(`[Veyr MCP] duplicate tool name ignored: ${name} from ${server.functionName}`)
        continue
      }
      nextRoutes.set(name, { kind: 'internal', serverKey: server.key })
      tools.push(tool)
    }
  }

  try {
    const external = await listExternalMcpTools(auth, signal)
    serverDiagnostics.push(...external.diagnostics)
    for (const tool of external.tools) {
      const name = tool.function.name
      const route = external.routes.get(name)
      if (!route || nextRoutes.has(name)) {
        console.warn(`[Veyr MCP] duplicate external tool name ignored: ${name}`)
        continue
      }
      nextRoutes.set(name, route)
      tools.push(tool)
    }
    for (const diagnostic of external.diagnostics) {
      if ((diagnostic.status === 'error' || diagnostic.status === 'offline_degraded') && diagnostic.error) {
        failures.push(diagnostic.error)
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    failures.push(message)
    serverDiagnostics.push({
      key: 'external:registry',
      functionName: 'External MCP Registry',
      status: 'error',
      toolNames: [],
      error: message,
    })
  }

  const nextExpiry = Date.now() + (failures.length > 0 ? PARTIAL_TOOLS_CACHE_TTL_MS : TOOLS_CACHE_TTL_MS)
  recordMcpDiscovery({
    cacheHit: false,
    partial: failures.length > 0,
    cacheExpiresAt: nextExpiry,
    toolNames: tools.map((tool) => tool.function.name),
    servers: serverDiagnostics,
  })

  if (tools.length === 0 && failures.length > 0) {
    throw new Error(`MCP 工具列表全部不可用: ${failures.join(' | ')}`)
  }
  if (failures.length > 0) {
    console.warn(`[Veyr MCP] 部分工具服务暂不可用: ${failures.join(' | ')}`)
  }

  toolRouteByName.clear()
  for (const [name, route] of nextRoutes) toolRouteByName.set(name, route)
  cachedTools = tools
  cachedToolsExpiresAt = nextExpiry
  return tools
}

const flattenToolResultContent = (content: unknown): string => {
  if (!Array.isArray(content)) {
    return typeof content === 'string' ? content : JSON.stringify(content ?? null)
  }
  return content
    .map((part) => {
      if (!part || typeof part !== 'object') {
        return ''
      }
      const candidate = part as Record<string, unknown>
      if (typeof candidate.text === 'string') {
        return candidate.text
      }
      return JSON.stringify(candidate)
    })
    .filter(Boolean)
    .join('\n')
}

export type McpToolCallResult = {
  ok: boolean
  text: string
}

const withBilibiliFailSoftNote = (text: string, enabled: boolean) =>
  enabled
    ? `${text}\n\n[Bilibili fail-soft] 保留本轮已经拿到的其他结果；同一个失败工具本轮不要连续自动重试。可以用已有的少量评论/字幕/弹幕继续回答，并明确说明缺口。`
    : text

/**
 * 执行单个工具调用。任何错误（参数解析失败、网络失败、超时、工具自身 isError）
 * 都以文本形式返回给模型，不抛出，保证工具循环不中断。
 * 唯一例外：调用方通过 signal 主动中止（用户点停止）时原样抛出，让循环立即终止。
 */
export const callMcpTool = async (
  auth: McpAuth,
  name: string,
  argumentsText: string,
  signal?: AbortSignal,
): Promise<McpToolCallResult> => {
  if (RETIRED_MCP_TOOL_NAMES.has(name)) {
    return { ok: false, text: '该旧版 Travel 工具已从 Veyr 运行时退休。' }
  }

  let parsedArguments: Record<string, unknown> = {}
  if (argumentsText.trim()) {
    try {
      parsedArguments = JSON.parse(argumentsText) as Record<string, unknown>
    } catch (error) {
      return {
        ok: false,
        text: `工具参数 JSON 解析失败: ${error instanceof Error ? error.message : String(error)}`,
      }
    }
  }
  const route = toolRouteByName.get(name)
  const freeGatewayOriginalName = freeGatewayOriginalToolName(name)
  if (freeGatewayOriginalName && (!route || route.kind !== 'external' || (externalMcpCooldownHints.get(route.serverId)?.retryAt ?? 0) > Date.now())) {
    return { ok: false, text: 'Free Gate 暂不可用；请改用当前可用的网络搜索工具。' }
  }
  const isXhsExternal = route?.kind === 'external' && isXhsSlug(route.slug)
  const isBilibiliExternal = route?.kind === 'external' && route.slug === 'bilibili'
  const effectiveArguments = isBilibiliExternal
    ? applyBilibiliPreferencesToArguments(route.originalName, parsedArguments)
    : parsedArguments
  if (isXhsExternal) {
    const gate = checkXhsRiskGate(route.originalName)
    if (!gate.allowed) {
      return { ok: false, text: gate.message ?? '小红书账号保护暂时阻止了这次读取。' }
    }
    recordXhsCallStarted(route.originalName)
  }

  try {
    const timeoutMs = name === 'generate_image' ? IMAGE_GENERATION_TIMEOUT_MS : REQUEST_TIMEOUT_MS
    const result = freeGatewayOriginalName
      ? ((await requestExternalMcp(auth, {
          action: 'call_slug',
          server_slug: FREE_GATEWAY_SLUG,
          tool_name: freeGatewayOriginalName,
          arguments: effectiveArguments,
        }, signal, EXTERNAL_TOOL_TIMEOUT_MS)).result as Record<string, unknown> ?? {})
      : route?.kind === 'external'
        ? ((await requestExternalMcp(auth, {
            action: 'call',
            server_id: route.serverId,
            tool_name: route.originalName,
            arguments: effectiveArguments,
          }, signal, EXTERNAL_TOOL_TIMEOUT_MS)).result as Record<string, unknown> ?? {})
        : await sendJsonRpc(
          auth,
          route?.kind === 'internal' ? route.serverKey : fallbackServerForTool(name),
          'tools/call',
          {
            name,
            arguments: parsedArguments,
          },
          signal,
          timeoutMs,
        )
    const text = flattenToolResultContent(result.content)
    const biliPurified = isBilibiliExternal && !result.isError
      ? purifyBilibiliToolResult(route.originalName, text)
      : { text, changed: false, warning: null }
    const effectiveText = biliPurified.warning
      ? `${biliPurified.text}\n\n[Bilibili purification note] ${biliPurified.warning}`
      : biliPurified.text
    if (isXhsExternal) {
      const guard = recordXhsOutcome(text, Boolean(result.isError))
      if (!guard.allowed) {
        return { ok: false, text: guard.message ?? `工具执行报错: ${text || '未知错误'}` }
      }
    }
    if (result.isError) {
      return {
        ok: false,
        text: withBilibiliFailSoftNote(`工具执行报错: ${text || '未知错误'}`, isBilibiliExternal),
      }
    }
    return { ok: true, text: effectiveText || '(工具执行完成，无输出)' }
  } catch (error) {
    if (signal?.aborted) {
      throw error
    }
    const errorText = error instanceof Error ? error.message : String(error)
    if (freeGatewayOriginalName && route?.kind === 'external') {
      externalMcpCooldownHints.set(route.serverId, { retryAt: Date.now() + 5 * 60_000, error: errorText })
      invalidateMcpToolsCache()
    }
    if (
      route?.kind === 'external'
      && error instanceof ExternalMcpRequestError
      && typeof error.retryAt === 'number'
      && error.retryAt > Date.now()
    ) {
      externalMcpCooldownHints.set(route.serverId, { retryAt: error.retryAt, error: errorText })
      invalidateMcpToolsCache()
    }
    if (isXhsExternal) {
      const guard = recordXhsOutcome(errorText, true)
      if (!guard.allowed) {
        return { ok: false, text: guard.message ?? `工具调用失败: ${errorText}` }
      }
    }
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      return {
        ok: false,
        text: withBilibiliFailSoftNote(
          `工具调用超时（${name === 'generate_image' ? IMAGE_GENERATION_TIMEOUT_MS / 1000 : REQUEST_TIMEOUT_MS / 1000} 秒无响应）`,
          isBilibiliExternal,
        ),
      }
    }
    return {
      ok: false,
      text: withBilibiliFailSoftNote(`工具调用失败: ${errorText}`, isBilibiliExternal),
    }
  }
}
