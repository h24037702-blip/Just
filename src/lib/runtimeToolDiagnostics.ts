export type McpServerDiagnostic = {
  key: string
  functionName: string
  status: 'ok' | 'empty' | 'error' | 'offline_degraded'
  toolNames: string[]
  error: string | null
  retryAt?: number | null
}

export type McpDiscoveryDiagnostic = {
  at: string
  cacheHit: boolean
  partial: boolean
  cacheExpiresAt: number | null
  toolNames: string[]
  servers: McpServerDiagnostic[]
}

export type ChatToolDiagnostic = {
  at: string
  model: string
  dailyToggle: boolean
  archiveToggle: boolean
  searchToggle: boolean
  searchMode: 'manual' | 'automatic' | 'off'
  searchReason: string | null
  searchRouterSources: string[]
  archiveRecallRequested: boolean
  dailyToolNames: string[]
  archiveToolNames: string[]
  searchToolNames: string[]
  intentGatedToolNames: string[]
  automaticToolNames: string[]
  fused: boolean
  discoveryError: string | null
  discoveredToolNames: string[]
  eligibleToolNames: string[]
  selectedToolNames: string[]
  sentToolNames: string[]
  round: number | null
  requestStatus: number | null
  fallbackWithoutTools: boolean
  fallbackSucceeded: boolean | null
  fallbackError: string | null
}

export type RetrievalDiagnostic = {
  at: string
  enabled: boolean
  detected: boolean
  injected: boolean
  detail: string
}

export type ToolFuseDiagnostic = {
  model: string
  at: string
  status: number
  error: string
}

export type RuntimeToolDiagnostics = {
  mcpDiscovery: McpDiscoveryDiagnostic | null
  chat: ChatToolDiagnostic | null
  timeline: RetrievalDiagnostic | null
  memo: RetrievalDiagnostic | null
  toolFuses: ToolFuseDiagnostic[]
}

const STORAGE_KEY = 'veyr.runtime-tool-diagnostics.v1'

type PersistedRuntimeToolDiagnostics = Omit<RuntimeToolDiagnostics, 'toolFuses'>

const emptyPersisted = (): PersistedRuntimeToolDiagnostics => ({
  mcpDiscovery: null,
  chat: null,
  timeline: null,
  memo: null,
})

const readPersisted = (): PersistedRuntimeToolDiagnostics => {
  if (typeof window === 'undefined') return emptyPersisted()
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return emptyPersisted()
    const parsed = JSON.parse(raw) as Partial<PersistedRuntimeToolDiagnostics>
    return {
      mcpDiscovery: parsed.mcpDiscovery ?? null,
      chat: parsed.chat ?? null,
      timeline: parsed.timeline ?? null,
      memo: parsed.memo ?? null,
    }
  } catch {
    return emptyPersisted()
  }
}

let persisted = readPersisted()
const toolFuses = new Map<string, ToolFuseDiagnostic>()

const writePersisted = () => {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(persisted))
  } catch {
    // Diagnostics must never interfere with chat.
  }
}

const now = () => new Date().toISOString()

export const getRuntimeToolDiagnostics = (): RuntimeToolDiagnostics => ({
  ...persisted,
  toolFuses: Array.from(toolFuses.values()),
})

export const clearRuntimeToolDiagnostics = () => {
  persisted = emptyPersisted()
  writePersisted()
}

export const recordMcpDiscovery = (value: Omit<McpDiscoveryDiagnostic, 'at'>) => {
  persisted = {
    ...persisted,
    mcpDiscovery: { ...value, at: now() },
  }
  writePersisted()
}

export const recordChatToolSelection = (
  value: Omit<ChatToolDiagnostic, 'at' | 'sentToolNames' | 'round' | 'requestStatus' | 'fallbackWithoutTools' | 'fallbackSucceeded' | 'fallbackError'>,
) => {
  persisted = {
    ...persisted,
    chat: {
      ...value,
      at: now(),
      sentToolNames: [],
      round: null,
      requestStatus: null,
      fallbackWithoutTools: false,
      fallbackSucceeded: null,
      fallbackError: null,
    },
  }
  writePersisted()
}

export const recordChatToolRequest = (value: {
  model: string
  sentToolNames: string[]
  round: number
  requestStatus?: number | null
}) => {
  const existing = persisted.chat
  persisted = {
    ...persisted,
    chat: {
      ...(existing ?? {
        at: now(),
        model: value.model,
        dailyToggle: false,
        archiveToggle: false,
        searchToggle: false,
        searchMode: 'off',
        searchReason: null,
        searchRouterSources: [],
        archiveRecallRequested: false,
        dailyToolNames: [],
        archiveToolNames: [],
        searchToolNames: [],
        intentGatedToolNames: [],
        automaticToolNames: [],
        fused: false,
        discoveryError: null,
        discoveredToolNames: [],
        eligibleToolNames: [],
        selectedToolNames: [],
        sentToolNames: [],
        round: null,
        requestStatus: null,
        fallbackWithoutTools: false,
        fallbackSucceeded: null,
        fallbackError: null,
      }),
      at: now(),
      model: value.model,
      sentToolNames: value.sentToolNames,
      round: value.round,
      requestStatus: value.requestStatus ?? null,
    },
  }
  writePersisted()
}

export const recordChatToolResponseStatus = (status: number) => {
  if (!persisted.chat) return
  persisted = {
    ...persisted,
    chat: { ...persisted.chat, at: now(), requestStatus: status },
  }
  writePersisted()
}

export const recordChatSearchRouterActivation = (value: {
  source: string
  toolNames: string[]
}) => {
  if (!persisted.chat) return
  persisted = {
    ...persisted,
    chat: {
      ...persisted.chat,
      at: now(),
      searchRouterSources: [...new Set([...(persisted.chat.searchRouterSources ?? []), value.source])],
      searchToolNames: [...new Set([...(persisted.chat.searchToolNames ?? []), ...value.toolNames])],
      selectedToolNames: [...new Set([...(persisted.chat.selectedToolNames ?? []), ...value.toolNames])],
    },
  }
  writePersisted()
}

export const recordChatToolFallback = (value: {
  status: number
  error: string
  succeeded: boolean
}) => {
  if (!persisted.chat) return
  persisted = {
    ...persisted,
    chat: {
      ...persisted.chat,
      at: now(),
      requestStatus: value.status,
      fallbackWithoutTools: true,
      fallbackSucceeded: value.succeeded,
      fallbackError: value.error.slice(0, 500),
    },
  }
  writePersisted()
}

export const recordTimelineDiagnostic = (value: Omit<RetrievalDiagnostic, 'at'>) => {
  persisted = {
    ...persisted,
    timeline: { ...value, at: now() },
  }
  writePersisted()
}

export const recordMemoDiagnostic = (value: Omit<RetrievalDiagnostic, 'at'>) => {
  persisted = {
    ...persisted,
    memo: { ...value, at: now() },
  }
  writePersisted()
}

export const isModelToolFused = (model: string) => toolFuses.has(model)

export const tripModelToolFuse = (model: string, status: number, error: string) => {
  toolFuses.set(model, {
    model,
    at: now(),
    status,
    error: error.slice(0, 500),
  })
}

export const clearModelToolFuses = () => {
  toolFuses.clear()
}

export const isExplicitToolCapabilityError = (raw: string): boolean => {
  let message = raw
  let param = ''
  let code = ''
  try {
    let value: unknown = JSON.parse(raw)
    for (let depth = 0; depth < 4; depth++) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) break
      const row = value as Record<string, unknown>
      if (typeof row.param === 'string') param = row.param
      if (typeof row.code === 'string') code = row.code
      if (typeof row.message === 'string') message = row.message
      if (typeof row.error === 'string') {
        message = row.error
        try { value = JSON.parse(row.error) } catch { break }
      } else if (row.error && typeof row.error === 'object') value = row.error
      else break
    }
  } catch { /* plain text */ }
  const target = /^(?:tools?(?:[.\[]|$)|tool_choice$|functions?(?:[.\[]|$)|function_call$)/iu
  if (param && !target.test(param)) return false
  const unsupported = /unsupported|not supported|does not support|do not support|not available|unknown parameter|unrecognized (?:field|parameter)|不支持/iu
  if (param && target.test(param) && unsupported.test(code + ' ' + message)) return true
  return /(?:does not support|do not support|unsupported|unknown parameter|unrecognized (?:field|parameter))\s*[:'"]?\s*(?:tools?|tool[_ ]choice|tool calling|function calling|functions?|function[_ ]call|function schema|tool schema)\b|(?:tools?|tool[_ ]choice|tool calling|function calling|functions?|function[_ ]call|function schema|tool schema)['"]?\s*(?:is |are |is currently |are currently )?(?:not supported|unsupported|not available)/iu.test(message)
}
