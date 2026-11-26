export type WebSearchProvider = 'brave' | 'tavily'

export type WebSearchNormalizedResult = {
  title: string
  url: string
  snippet: string
  publishedAt: string | null
  score: number | null
}

export type WebSearchOptions = {
  count: number
  apiKey?: string
  freshness?: 'day' | 'week' | 'month' | 'year'
  searchLang?: string
}

const PROVIDER_SECRETS: Record<WebSearchProvider, string> = {
  brave: 'BRAVE_SEARCH_API_KEY',
  tavily: 'TAVILY_API_KEY',
}

const PROVIDER_ENDPOINTS: Record<WebSearchProvider, string> = {
  brave: 'https://api.search.brave.com/res/v1/web/search',
  tavily: 'https://api.tavily.com/search',
}

const timeoutSignal = (timeoutMs = 15_000) => AbortSignal.timeout(timeoutMs)

const clampCount = (value: number) => Math.min(Math.max(Math.trunc(value || 5), 1), 10)

const cleanText = (value: unknown, max = 3_000) => {
  if (typeof value !== 'string') return ''
  const withoutControls = Array.from(value, (char) => {
    const code = char.charCodeAt(0)
    return code < 32 || code === 127 ? ' ' : char
  }).join('')
  return withoutControls.replace(/\s+/g, ' ').trim().slice(0, max)
}

const safeHttpUrl = (value: unknown): string | null => {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null
  } catch {
    return null
  }
}

const braveFreshness = (freshness?: WebSearchOptions['freshness']) => {
  if (freshness === 'day') return 'pd'
  if (freshness === 'week') return 'pw'
  if (freshness === 'month') return 'pm'
  if (freshness === 'year') return 'py'
  return null
}

const requireSecret = (provider: WebSearchProvider, visibleApiKey?: string) => {
  const direct = visibleApiKey?.trim() ?? ''
  if (direct) return direct
  const name = PROVIDER_SECRETS[provider]
  const value = Deno.env.get(name)?.trim() ?? ''
  if (!value) throw new Error(`${name} 未配置`)
  return value
}

const searchBrave = async (
  query: string,
  options: WebSearchOptions,
): Promise<WebSearchNormalizedResult[]> => {
  const endpoint = new URL(PROVIDER_ENDPOINTS.brave)
  endpoint.searchParams.set('q', query)
  endpoint.searchParams.set('count', String(clampCount(options.count)))
  if (options.searchLang?.trim()) endpoint.searchParams.set('search_lang', options.searchLang.trim())
  const freshness = braveFreshness(options.freshness)
  if (freshness) endpoint.searchParams.set('freshness', freshness)

  const response = await fetch(endpoint, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      'X-Subscription-Token': requireSecret('brave', options.apiKey),
    },
    redirect: 'error',
    signal: timeoutSignal(),
  })
  if (!response.ok) {
    const body = await response.text()
    throw new Error(`Brave Search HTTP ${response.status}: ${body.slice(0, 240)}`)
  }
  const payload = await response.json() as {
    web?: { results?: Array<Record<string, unknown>> }
  }
  const rows = payload.web?.results ?? []
  return rows.flatMap((row) => {
    const url = safeHttpUrl(row.url)
    if (!url) return []
    return [{
      title: cleanText(row.title, 500) || url,
      url,
      snippet: cleanText(row.description, 3_000),
      publishedAt: cleanText(row.age, 200) || null,
      score: null,
    }]
  })
}

const searchTavily = async (
  query: string,
  options: WebSearchOptions,
): Promise<WebSearchNormalizedResult[]> => {
  const response = await fetch(PROVIDER_ENDPOINTS.tavily, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${requireSecret('tavily', options.apiKey)}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      query,
      max_results: clampCount(options.count),
      search_depth: 'basic',
      include_answer: false,
      include_raw_content: false,
      include_images: false,
    }),
    redirect: 'error',
    signal: timeoutSignal(),
  })
  if (!response.ok) {
    const body = await response.text()
    throw new Error(`Tavily Search HTTP ${response.status}: ${body.slice(0, 240)}`)
  }
  const payload = await response.json() as { results?: Array<Record<string, unknown>> }
  return (payload.results ?? []).flatMap((row) => {
    const url = safeHttpUrl(row.url)
    if (!url) return []
    const numericScore = typeof row.score === 'number' && Number.isFinite(row.score) ? row.score : null
    return [{
      title: cleanText(row.title, 500) || url,
      url,
      snippet: cleanText(row.content, 3_000),
      publishedAt: cleanText(row.published_date, 200) || null,
      score: numericScore,
    }]
  })
}

export const searchWeb = async (
  provider: WebSearchProvider,
  query: string,
  options: WebSearchOptions,
): Promise<WebSearchNormalizedResult[]> => {
  const cleanQuery = query.trim()
  if (!cleanQuery) return []
  if (provider === 'brave') return searchBrave(cleanQuery, options)
  if (provider === 'tavily') return searchTavily(cleanQuery, options)
  throw new Error('不支持的 Web Search Provider')
}

export const webSearchSecretName = (provider: WebSearchProvider) => PROVIDER_SECRETS[provider]
