export type MemoryExtractionContextMessage = {
  id?: string
  role: 'user' | 'assistant' | 'system'
  content: string
  createdAt?: string
}

const TIME_ZONE_RE = /^[A-Za-z0-9._+/-]{1,80}$/u

export const normalizeMemoryReferenceTimeZone = (value: unknown) => {
  const candidate = typeof value === 'string' ? value.trim() : ''
  if (!candidate || !TIME_ZONE_RE.test(candidate)) return 'UTC'
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate }).format(new Date(0))
    return candidate
  } catch {
    return 'UTC'
  }
}

const validDate = (value: unknown): Date | null => {
  if (typeof value !== 'string' || !value.trim()) return null
  const parsed = new Date(value)
  return Number.isFinite(parsed.getTime()) ? parsed : null
}

const localTimestamp = (date: Date, timeZone: string) => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'long',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)

  const byType = new Map(parts.map((part) => [part.type, part.value]))
  return [
    `${byType.get('year') ?? '0000'}-${byType.get('month') ?? '00'}-${byType.get('day') ?? '00'}`,
    byType.get('weekday') ?? '',
    `${byType.get('hour') ?? '00'}:${byType.get('minute') ?? '00'}:${byType.get('second') ?? '00'}`,
  ].filter(Boolean).join(' ')
}

export const buildMemoryExtractionConversation = ({
  messages,
  referenceTimeZone,
  now = new Date(),
}: {
  messages: MemoryExtractionContextMessage[]
  referenceTimeZone?: unknown
  now?: Date
}) => {
  const timeZone = normalizeMemoryReferenceTimeZone(referenceTimeZone)
  const safeNow = Number.isFinite(now.getTime()) ? now : new Date()
  const extractionInstantUtc = safeNow.toISOString()
  const extractionLocal = localTimestamp(safeNow, timeZone)

  const conversation = messages
    .map((message) => {
      const sourceDate = validDate(message.createdAt)
      const sourceClock = sourceDate
        ? `source_time_utc=${sourceDate.toISOString()}; source_local=${localTimestamp(sourceDate, timeZone)}; timezone=${timeZone}`
        : 'source_time=unknown'
      const messageRef = message.id?.trim() ? ` [message_id=${message.id.trim()}]` : ''
      return `[${sourceClock}]${messageRef} ${message.role.toUpperCase()}: ${message.content}`
    })
    .join('\n')

  return {
    timeZone,
    extractionInstantUtc,
    extractionLocal,
    conversation,
    userPrompt: [
      'Extraction reference clock (use only when a source message has no usable source_time):',
      `extraction_instant_utc=${extractionInstantUtc}`,
      `extraction_local=${extractionLocal}`,
      `timezone=${timeZone}`,
      '',
      'Conversation:',
      conversation,
    ].join('\n'),
  }
}
