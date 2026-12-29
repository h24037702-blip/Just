// Chat budget is a user-managed advisory threshold, not a provider rejection limit.
export const summaryWriteRange = (budget: number) => {
  const cap = Math.max(1, Math.floor(budget))
  const reserve = Math.min(Math.floor(cap * 0.2), Math.max(32, Math.ceil(cap * 0.05)))
  const upper = cap - reserve
  return { lower: Math.floor(upper * 0.9), upper, reserve }
}

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
const count = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null
const positive = (value: unknown) => {
  const n = count(value)
  return n !== null && n > 0 ? n : null
}

export const knownContextMaximum = (metadata: unknown): number | null => {
  const row = record(metadata)
  // Never infer the true maximum from the effective custom budget or a model-name heuristic.
  return positive(row.known_max_context_length) ?? positive(row.reported_context_length)
}

export type ChatContextUsage = {
  inputTokens: number
  budgetTokens: number
  knownMaxTokens: number | null
  estimated: boolean
  outputTokens: number | null
  previousInputTokens: number | null
}

export const readChatContextUsage = (
  trace: string | null | undefined,
  usage: unknown,
  previousInputTokens: number | null = null,
): ChatContextUsage | null => {
  try {
    const data = record(JSON.parse(trace ?? '{}'))
    const budget = positive(data.contextBudgetTokens)
    if (budget === null) return null
    const actual = record(usage)
    const reported = positive(actual.prompt_tokens) ?? positive(actual.input_tokens)
    const estimated = reported === null
    const inputTokens = reported ?? count(data.inputTokensEstimate)
    if (inputTokens === null) return null
    return { inputTokens, budgetTokens: budget, knownMaxTokens: positive(data.knownMaxContextTokens),
      estimated, outputTokens: count(actual.completion_tokens) ?? count(actual.output_tokens),
      previousInputTokens }
  } catch { return null }
}

export const mergeChatContextUsage = (previous: ChatContextUsage | null, next: ChatContextUsage | null) =>
  !next ? previous : !previous || previous.budgetTokens !== next.budgetTokens
    || next.inputTokens >= previous.inputTokens ? next : previous

export const readSummaryRefreshError = (trace: string | null | undefined): string | null => {
  try {
    const value = record(JSON.parse(trace ?? '{}')).summaryRefreshError
    return typeof value === 'string' && value ? decodeURIComponent(value) : null
  } catch { return null }
}

export const chatContextNotice = (value: ChatContextUsage | null | undefined): string | null => {
  if (!value) return null
  const { inputTokens, budgetTokens, knownMaxTokens, estimated, outputTokens, previousInputTokens } = value
  if (inputTokens > budgetTokens) {
    return `本轮输入${estimated ? '估算' : ''} ${inputTokens.toLocaleString()} tokens，已超过当前设置的 ${budgetTokens.toLocaleString()}。可使用「摘要到这里」或编辑上下文。`
  }
  // Forecast only when the separately stored known maximum equals the user's setting.
  // Use observed input growth and actual completion usage, never max_tokens.
  if (knownMaxTokens !== budgetTokens) return null
  const growth = Math.max(0, outputTokens ?? 0,
    previousInputTokens === null ? 0 : inputTokens - previousInputTokens)
  if (growth > 0 && inputTokens + 2 * growth >= budgetTokens) {
    return '按近期实际用量估算，再进行一两轮可能触及已知最大上下文容量，可提前整理上下文。'
  }
  return null
}
