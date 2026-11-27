import { recordMcpDiscovery } from './runtimeToolDiagnostics'

// Veyr MCP 客户端：聚合主兼容工具箱、机器资料库与可选 Web Search 工具箱。
// 工具 schema 一律来自服务端 tools/list，前端不硬编码参数结构。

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

type McpServerKey = 'main' | 'library' | 'knowledge' | 'web'

type McpServerDefinition = {
  key: McpServerKey
  functionName: string
}

const MCP_SERVERS: readonly McpServerDefinition[] = [
  { key: 'main', functionName: 'hamster-mcp' },
  { key: 'library', functionName: 'veyr-library-mcp' },
  { key: 'knowledge', functionName: 'hamster-knowledge-mcp' },
  { key: 'web', functionName: 'veyr-web-search-mcp' },
] as const

const TOOLS_CACHE_TTL_MS = 5 * 60 * 1000
const PARTIAL_TOOLS_CACHE_TTL_MS = 30 * 1000
const REQUEST_TIMEOUT_MS = 30 * 1000
const IMAGE_GENERATION_TIMEOUT_MS = 120 * 1000

let cachedTools: McpToolDefinition[] | null = null
let cachedToolsExpiresAt = 0
const toolServerByName = new Map<string, McpServerKey>()


export const invalidateMcpToolsCache = () => {
  cachedTools = null
  cachedToolsExpiresAt = 0
  toolServerByName.clear()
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
  if (name === 'web_search') return 'web'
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
    .filter((tool): tool is McpToolDefinition => tool !== null)
}

/**
 * 动态聚合主 MCP 与 Library MCP 工具列表（OpenAI function calling 格式），带 5 分钟缓存。
 * 任一 server 暂时不可用时保留其余 server，避免 Library 故障拖垮普通工具箱。
 */
export const listMcpTools = async (auth: McpAuth, signal?: AbortSignal): Promise<McpToolDefinition[]> => {
  if (cachedTools && Date.now() < cachedToolsExpiresAt) {
    recordMcpDiscovery({
      cacheHit: true,
      partial: false,
      cacheExpiresAt: cachedToolsExpiresAt,
      toolNames: cachedTools.map((tool) => tool.function.name),
      servers: [],
    })
    return cachedTools
  }

  const settled = await Promise.allSettled(
    MCP_SERVERS.map(async (server) => ({ server, tools: await listServerTools(auth, server, signal) })),
  )

  const tools: McpToolDefinition[] = []
  const nextRoutes = new Map<string, McpServerKey>()
  const failures: string[] = []
  const serverDiagnostics = settled.map((result, index) => {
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
      nextRoutes.set(name, server.key)
      tools.push(tool)
    }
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

  toolServerByName.clear()
  for (const [name, key] of nextRoutes) toolServerByName.set(name, key)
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
  try {
    const timeoutMs = name === 'generate_image' ? IMAGE_GENERATION_TIMEOUT_MS : REQUEST_TIMEOUT_MS
    const serverKey = toolServerByName.get(name) ?? fallbackServerForTool(name)
    const result = await sendJsonRpc(
      auth,
      serverKey,
      'tools/call',
      {
        name,
        arguments: parsedArguments,
      },
      signal,
      timeoutMs,
    )
    const text = flattenToolResultContent(result.content)
    if (result.isError) {
      return { ok: false, text: `工具执行报错: ${text || '未知错误'}` }
    }
    return { ok: true, text: text || '(工具执行完成，无输出)' }
  } catch (error) {
    if (signal?.aborted) {
      throw error
    }
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      return { ok: false, text: `工具调用超时（${name === 'generate_image' ? IMAGE_GENERATION_TIMEOUT_MS / 1000 : REQUEST_TIMEOUT_MS / 1000} 秒无响应）` }
    }
    return {
      ok: false,
      text: `工具调用失败: ${error instanceof Error ? error.message : String(error)}`,
    }
  }
}
