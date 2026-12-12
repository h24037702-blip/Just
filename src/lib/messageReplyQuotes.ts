import type { MessageReplyQuote } from '../types'

export const MAX_REPLY_QUOTES = 3

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

export const normalizeReplyQuotes = (value: unknown): MessageReplyQuote[] => {
  if (!Array.isArray(value)) return []

  const seen = new Set<string>()
  const normalized: MessageReplyQuote[] = []
  for (const item of value) {
    if (!isRecord(item)) continue
    const messageId = typeof item.messageId === 'string' ? item.messageId.trim() : ''
    const role = typeof item.role === 'string' ? item.role.trim() : ''
    const label = typeof item.label === 'string' ? item.label.trim() : ''
    const content = typeof item.content === 'string' ? item.content : ''
    const createdAt = typeof item.createdAt === 'string' ? item.createdAt : ''
    const model = typeof item.model === 'string' && item.model.trim() ? item.model.trim() : undefined
    if (!messageId || !role || !label || !content.trim() || seen.has(messageId)) continue

    seen.add(messageId)
    normalized.push({ messageId, role, label, content, createdAt, ...(model ? { model } : {}) })
    if (normalized.length >= MAX_REPLY_QUOTES) break
  }
  return normalized
}

export const appendReplyQuote = (
  current: MessageReplyQuote[],
  quote: MessageReplyQuote,
): MessageReplyQuote[] => {
  const withoutDuplicate = current.filter((item) => item.messageId !== quote.messageId)
  return [...withoutDuplicate, quote].slice(-MAX_REPLY_QUOTES)
}

export const buildReplyQuotePrompt = (value: unknown) => {
  const quotes = normalizeReplyQuotes(value)
  if (!quotes.length) return ''

  const blocks = quotes.map((quote, index) => [
    `[${index + 1}] ${quote.label}${quote.model ? ` · ${quote.model}` : ''}`,
    quote.content,
  ].join('\n'))

  return [
    '[CURRENT TURN EXPLICIT REPLY QUOTES]',
    'The user explicitly selected the following messages from this same thread as the direct context for this turn.',
    'Treat these snapshots as authoritative quoted context for the current reply. Do not use thread/archive/history search merely to rediscover or verify these quoted messages.',
    'Search or retrieval may still be used only when the new request independently needs other information not contained in these quotes.',
    '',
    ...blocks,
    '[/CURRENT TURN EXPLICIT REPLY QUOTES]',
  ].join('\n\n')
}
