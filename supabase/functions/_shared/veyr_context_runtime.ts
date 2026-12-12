export type RuntimeMessage = {
  id: string
  role: string
  content: string
  parent_message_id?: string | null
  created_at?: string
  meta?: Record<string, unknown> | null
}

const TOKEN_OVERHEAD_PER_MESSAGE = 8
const tokenEstimateCache = new Map<string, number>()
const MAX_TOKEN_CACHE_ENTRIES = 4_096

const utf8 = new TextEncoder()

export const stableSerialize = (value: unknown): string => {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return `[${value.map(stableSerialize).join(',')}]`
  const record = value as Record<string, unknown>
  return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stableSerialize(record[key])}`).join(',')}}`
}

export const sha256Hex = async (value: string): Promise<string> => {
  const digest = await crypto.subtle.digest('SHA-256', utf8.encode(value))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export const estimateTextTokens = (content: string): number => {
  const trimmed = content.trim()
  if (!trimmed) return TOKEN_OVERHEAD_PER_MESSAGE
  const chineseChars = (trimmed.match(/[\u4e00-\u9fff]/g) ?? []).length
  const englishWords = (trimmed.match(/[A-Za-z0-9_]+/g) ?? []).length
  const otherChars = Math.max(trimmed.length - chineseChars, 0)
  return Math.ceil(chineseChars * 1.7 + englishWords * 1.1 + otherChars * 0.3 + TOKEN_OVERHEAD_PER_MESSAGE)
}

export const estimateTextTokensCached = async (content: string): Promise<{ tokens: number; cacheHit: boolean }> => {
  const hash = await sha256Hex(content)
  const cached = tokenEstimateCache.get(hash)
  if (cached !== undefined) {
    tokenEstimateCache.delete(hash)
    tokenEstimateCache.set(hash, cached)
    return { tokens: cached, cacheHit: true }
  }
  const tokens = estimateTextTokens(content)
  tokenEstimateCache.set(hash, tokens)
  while (tokenEstimateCache.size > MAX_TOKEN_CACHE_ENTRIES) {
    const oldest = tokenEstimateCache.keys().next().value
    if (typeof oldest !== 'string') break
    tokenEstimateCache.delete(oldest)
  }
  return { tokens, cacheHit: false }
}

export const estimateMessagesIncrementally = async (messages: RuntimeMessage[]) => {
  let tokens = 0
  let recomputed = 0
  for (const message of messages) {
    const estimate = await estimateTextTokensCached(message.content)
    tokens += estimate.tokens
    if (!estimate.cacheHit) recomputed += 1
  }
  return { tokens, recomputed }
}

export const estimateToolSchemaTokens = (tools: unknown[] | undefined): number => {
  if (!Array.isArray(tools) || tools.length === 0) return 0
  try {
    return estimateTextTokens(stableSerialize(tools))
  } catch {
    return 0
  }
}

export const payloadBytes = (value: unknown): number => utf8.encode(stableSerialize(value)).byteLength

export const isContextExcluded = (message: RuntimeMessage): boolean =>
  message.meta?.contextExcluded === true || message.meta?.context_excluded === true

export const buildRuntimeFingerprint = async (input: {
  sessionId: string
  branchTipMessageId: string
  contextRevision: number
  configFingerprint: string
  messageCount: number
  tokenEstimate: number
}) => sha256Hex(stableSerialize(input))

export const normalizeRuntimeMessages = (rows: Array<Record<string, unknown>>): RuntimeMessage[] => rows
  .map((row) => ({
    id: typeof row.id === 'string' ? row.id : '',
    role: typeof row.role === 'string' ? row.role : 'user',
    content: typeof row.content === 'string' ? row.content : '',
    parent_message_id: typeof row.parent_message_id === 'string' ? row.parent_message_id : null,
    created_at: typeof row.created_at === 'string' ? row.created_at : undefined,
    meta: row.meta && typeof row.meta === 'object' && !Array.isArray(row.meta)
      ? row.meta as Record<string, unknown>
      : null,
  }))
  .filter((message) => message.id && message.content && !isContextExcluded(message))
