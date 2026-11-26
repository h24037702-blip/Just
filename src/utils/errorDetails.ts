const redactSecrets = (value: string): string => {
  return value
    .replace(/(authorization\s*[:=]\s*bearer\s+)[^\s"']+/gi, '$1[REDACTED]')
    .replace(/(api[-_ ]?key\s*[:=]\s*)[^\s,"'}]+/gi, '$1[REDACTED]')
    .replace(/\b(sk|tvly|key)-[A-Za-z0-9._-]{8,}\b/g, (token) => {
      const prefix = token.slice(0, Math.min(7, token.length))
      const suffix = token.slice(-4)
      return `${prefix}••••${suffix}`
    })
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' ? value as Record<string, unknown> : null

const compactJson = (value: unknown): string => {
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

const payloadMessage = (payload: unknown): string | null => {
  const record = asRecord(payload)
  if (!record) return typeof payload === 'string' ? payload : null
  const parts: string[] = []
  for (const key of ['error', 'message', 'details', 'hint', 'code']) {
    const raw = record[key]
    if (typeof raw === 'string' && raw.trim() && !parts.includes(raw.trim())) parts.push(raw.trim())
    else if (raw && typeof raw === 'object') parts.push(compactJson(raw))
  }
  return parts.length ? parts.join(' · ') : compactJson(payload)
}

export const describeError = async (error: unknown, fallback = '请求失败'): Promise<string> => {
  const parts: string[] = []
  const record = asRecord(error)
  const response = error instanceof Response
    ? error
    : record?.context instanceof Response
      ? record.context
      : record?.response instanceof Response
        ? record.response
        : null

  if (response) {
    parts.push(`HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''}`)
    try {
      const text = await response.clone().text()
      if (text.trim()) {
        try {
          const message = payloadMessage(JSON.parse(text))
          if (message) parts.push(message)
        } catch {
          parts.push(text.trim().slice(0, 3000))
        }
      }
    } catch {
      // The response body may already be consumed. Keep the status and object fields.
    }
  }

  if (error instanceof Error && error.message.trim()) parts.push(error.message.trim())
  if (record) {
    for (const key of ['code', 'message', 'details', 'hint', 'status', 'statusCode']) {
      const raw = record[key]
      if ((typeof raw === 'string' || typeof raw === 'number') && String(raw).trim()) {
        parts.push(`${key}=${String(raw).trim()}`)
      }
    }
  }

  const unique = [...new Set(parts.map((part) => part.trim()).filter(Boolean))]
  return redactSecrets(unique.length ? `${fallback}：${unique.join(' · ')}` : fallback)
}
