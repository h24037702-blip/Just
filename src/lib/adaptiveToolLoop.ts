export type ToolLoopCost = {
  promptTokens: number
  toolSchemaTokens: number
  toolResultTokens: number
  round: number
  hasEnoughEvidence: boolean
  repeatedCall: boolean
  complexTask: boolean
}

const SIMPLE_TOOL_ROUNDS = 2
const COMPLEX_TOOL_ROUNDS = 5
const HIGH_CONTEXT_TOKENS = 48_000
const VERY_HIGH_CONTEXT_TOKENS = 96_000

export const resolveAdaptiveToolRoundLimit = (cost: ToolLoopCost) => {
  if (cost.repeatedCall || cost.hasEnoughEvidence) return Math.min(cost.round, 2)
  const total = cost.promptTokens + cost.toolSchemaTokens + cost.toolResultTokens
  // Repository audits and other multi-step tool work still need room to inspect,
  // compare and then edit. High context should reduce headroom, not collapse a
  // complex task to a single tool round.
  if (total >= VERY_HIGH_CONTEXT_TOKENS) return cost.complexTask ? 3 : 1
  if (total >= HIGH_CONTEXT_TOKENS) return cost.complexTask ? 4 : 1
  return cost.complexTask ? COMPLEX_TOOL_ROUNDS : SIMPLE_TOOL_ROUNDS
}

const stableValue = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(stableValue)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => [key, stableValue(item)]),
  )
}

const normalizeSearchQuery = (value: string) => value
  .trim()
  .toLowerCase()
  .replace(/[“”"'`]/gu, '')
  .replace(/\s+/gu, ' ')

export const normalizeToolArguments = (toolName: string, argumentsText: string) => {
  try {
    const parsed = JSON.parse(argumentsText || '{}') as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const record = { ...(parsed as Record<string, unknown>) }
      if (typeof record.query === 'string' && /(?:search|find|lookup|read)/iu.test(toolName)) {
        record.query = normalizeSearchQuery(record.query)
      }
      return JSON.stringify(stableValue(record))
    }
    return JSON.stringify(stableValue(parsed))
  } catch {
    return argumentsText.trim().replace(/\s+/gu, ' ')
  }
}

export const fingerprintToolCall = (toolName: string, argumentsText: string) =>
  `${toolName.trim().toLowerCase()}\n${normalizeToolArguments(toolName, argumentsText)}`

const MUTATION_NAME_PATTERN = /(?:^|_)(?:add|append|create|delete|edit|insert|move|publish|remove|rename|set|submit|update|upsert|vote|write)(?:_|$)/iu
const LIVE_READ_PATTERN = /(?:weather|price|latest|today|now|current|status|health|job_recovery)/iu

export const isReplaySafeToolRead = (toolName: string) =>
  !MUTATION_NAME_PATTERN.test(toolName) && !LIVE_READ_PATTERN.test(toolName)

export const estimateTextTokens = (value: string) => Math.max(0, Math.ceil(value.length / 3.2))

export const estimateToolSchemaTokens = (tools: unknown[]) => {
  try {
    return estimateTextTokens(JSON.stringify(tools))
  } catch {
    return 0
  }
}

export const isComplexToolIntent = (text: string, selectedToolCount: number) =>
  selectedToolCount > 2
  || /(?:深入|广泛|完整|全面|多步骤|对比|比较|研究|调研|交叉验证|逐项|所有|全部|系统地|审计|仓库|代码库|改代码|改前端|修前端|兼容|适配|GitHub|repo(?:sitory)?|deep research|comprehensive)/iu.test(text)
