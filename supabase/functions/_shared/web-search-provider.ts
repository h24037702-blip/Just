export type WebSearchProvider = 'brave' | 'tavily' | 'exa' | 'duckduckgo' | 'keenable' | 'serpapi'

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

const PROVIDER_SECRETS: Partial<Record<WebSearchProvider, string>> = {
  brave: 'BRAVE_SEARCH_API_KEY',
  tavily: 'TAVILY_API_KEY',
  exa: 'EXA_API_KEY',
  keenable: 'KEENABLE_API_KEY',
  serpapi: 'SERPAPI_API_KEY',
}

const PROVIDER_ENDPOINTS: Record<WebSearchProvider, string> = {
  brave: 'https://api.search.brave.com/res/v1/web/search',
  tavily: 'https://api.tavily.com/search',
  exa: 'https://api.exa.ai/search',
  duckduckgo: 'https://html.duckduckgo.com/html/',
  keenable: 'https://api.keenable.ai/v1/search',
  serpapi: 'https://serpapi.com/search.json',
}

const timeoutSignal = (timeoutMs = 15_000) => AbortSignal.timeout(timeoutMs)

const SEARCH_CACHE_TTL_MS = 5 * 60 * 1000
const SEARCH_CACHE_MAX_ENTRIES = 64
const searchResultCache = new Map<string, {
  expiresAt: number
  results: WebSearchNormalizedResult[]
}>()

const normalizedSearchCacheKey = (
  provider: WebSearchProvider,
  query: string,
  options: WebSearchOptions,
) => [
  provider,
  query.trim().replace(/\s+/gu, ' ').toLocaleLowerCase(),
  String(clampCount(options.count)),
  options.freshness ?? '',
  options.searchLang?.trim().toLocaleLowerCase() ?? '',
].join('|')

const readSearchCache = (key: string) => {
  const row = searchResultCache.get(key)
  if (!row) return null
  if (row.expiresAt <= Date.now()) {
    searchResultCache.delete(key)
    return null
  }
  return row.results.map((item) => ({ ...item }))
}

const writeSearchCache = (key: string, results: WebSearchNormalizedResult[]) => {
  const now = Date.now()
  for (const [cachedKey, row] of searchResultCache) {
    if (row.expiresAt <= now) searchResultCache.delete(cachedKey)
  }
  if (!searchResultCache.has(key) && searchResultCache.size >= SEARCH_CACHE_MAX_ENTRIES) {
    const oldestKey = searchResultCache.keys().next().value
    if (typeof oldestKey === 'string') searchResultCache.delete(oldestKey)
  }
  searchResultCache.delete(key)
  searchResultCache.set(key, {
    expiresAt: now + SEARCH_CACHE_TTL_MS,
    results: results.map((item) => ({ ...item })),
  })
}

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

const exaStartPublishedDate = (freshness?: WebSearchOptions['freshness']) => {
  const days = freshness === 'day' ? 1 : freshness === 'week' ? 7 : freshness === 'month' ? 30 : freshness === 'year' ? 365 : 0
  if (!days) return null
  return new Date(Date.now() - days * 24 * 60 * 60 * 1_000).toISOString()
}

export type WebSearchKeyMap = Partial<Record<WebSearchProvider, string>>

export const normalizeWebSearchKeys = (value: unknown): WebSearchKeyMap => {
  const result: WebSearchKeyMap = {}
  if (!value || typeof value !== 'object' || Array.isArray(value)) return result
  const row = value as Record<string, unknown>
  for (const name of ['brave', 'tavily', 'exa', 'keenable', 'serpapi'] as const) {
    const key = row[name]
    if (typeof key === 'string' && key.trim()) result[name] = key.trim()
  }
  return result
}

export const resolveWebSearchProviderKey = (provider: WebSearchProvider, visibleApiKey?: string): string => {
  if (provider === 'duckduckgo') return ''
  const direct = visibleApiKey?.trim() ?? ''
  if (direct) return direct
  const name = PROVIDER_SECRETS[provider]
  return name ? Deno.env.get(name)?.trim() ?? '' : ''
}

const requireSecret = (provider: WebSearchProvider, visibleApiKey?: string) => {
  const value = resolveWebSearchProviderKey(provider, visibleApiKey)
  if (!value) throw new Error(`${PROVIDER_SECRETS[provider] ?? provider} 未配置`)
  return value
}

// Choose one eligible provider before the request, never retry a rejected query.
export const selectWebSearchProvider = (
  preferred: WebSearchProvider,
  researchSourcesOnly: boolean,
  hasKey: (provider: WebSearchProvider) => boolean,
): WebSearchProvider => {
  const ordinary: WebSearchProvider[] = [preferred, 'keenable', 'exa', 'brave', 'tavily', 'serpapi', 'duckduckgo']
  const research: WebSearchProvider[] = ['serpapi', 'brave', 'duckduckgo']
  const candidates = researchSourcesOnly ? research : ordinary
  return candidates.find(name => name === 'duckduckgo' || name === 'keenable' || hasKey(name)) ?? 'duckduckgo'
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

const searchExa = async (
  query: string,
  options: WebSearchOptions,
): Promise<WebSearchNormalizedResult[]> => {
  const startPublishedDate = exaStartPublishedDate(options.freshness)
  const response = await fetch(PROVIDER_ENDPOINTS.exa, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${requireSecret('exa', options.apiKey)}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      query,
      type: 'lite',
      numResults: clampCount(options.count),
      ...(startPublishedDate ? { startPublishedDate } : {}),
      contents: {
        highlights: {
          maxCharacters: 1_200,
        },
      },
    }),
    redirect: 'error',
    signal: timeoutSignal(),
  })
  if (!response.ok) {
    const body = await response.text()
    throw new Error(`Exa Search HTTP ${response.status}: ${body.slice(0, 240)}`)
  }
  const payload = await response.json() as { results?: Array<Record<string, unknown>> }
  return (payload.results ?? []).flatMap((row) => {
    const url = safeHttpUrl(row.url)
    if (!url) return []
    const highlights = Array.isArray(row.highlights)
      ? row.highlights.map((value) => cleanText(value, 1_200)).filter(Boolean)
      : []
    const numericScore = typeof row.score === 'number' && Number.isFinite(row.score) ? row.score : null
    return [{
      title: cleanText(row.title, 500) || url,
      url,
      snippet: cleanText(highlights.join(' '), 3_000),
      publishedAt: cleanText(row.publishedDate, 200) || null,
      score: numericScore,
    }]
  })
}

const searchKeenable = async (query: string, options: WebSearchOptions): Promise<WebSearchNormalizedResult[]> => {
  const apiKey = resolveWebSearchProviderKey('keenable', options.apiKey)
  const publishedAfter = exaStartPublishedDate(options.freshness)
  const response = await fetch(apiKey ? PROVIDER_ENDPOINTS.keenable : `${PROVIDER_ENDPOINTS.keenable}/public`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json', Accept: 'application/json',
      ...(apiKey ? { 'X-API-Key': apiKey } : { 'X-Keenable-Title': 'Personal Web Search' }),
    },
    body: JSON.stringify({
      query, mode: 'pro', max_results: clampCount(options.count), snippet_max_length: 1200,
      ...(publishedAfter ? { published_after: publishedAfter.slice(0, 10) } : {}),
    }),
    redirect: 'error',
    signal: timeoutSignal(),
  })
  if (!response.ok) throw new Error(`Keenable HTTP ${response.status}${response.status === 402 ? '：免费额度或余额已耗尽' : response.status === 429 ? '：请求受限' : ''}`)
  const payload = await response.json() as { results?: Array<Record<string, unknown>> }
  if (!Array.isArray(payload.results)) throw new Error('Keenable 返回了无效搜索结果')
  return payload.results.slice(0, clampCount(options.count)).flatMap(row => {
    const url = safeHttpUrl(row.url)
    if (!url) return []
    return [{ title: cleanText(row.title, 500) || url, url, snippet: cleanText(row.snippet || row.description, 3000), publishedAt: cleanText(row.published_at, 200) || null, score: null }]
  })
}

const searchSerpApi = async (query: string, options: WebSearchOptions): Promise<WebSearchNormalizedResult[]> => {
  const endpoint = new URL(PROVIDER_ENDPOINTS.serpapi)
  endpoint.searchParams.set('engine', 'google')
  endpoint.searchParams.set('q', query)
  endpoint.searchParams.set('api_key', requireSecret('serpapi', options.apiKey))
  const language = options.searchLang?.trim()
  if (language) endpoint.searchParams.set('hl', language)
  const freshness = options.freshness
  if (freshness) endpoint.searchParams.set('tbs', `qdr:${freshness === 'day' ? 'd' : freshness === 'week' ? 'w' : freshness === 'month' ? 'm' : 'y'}`)
  // Ordinary web search; leave upstream filtering at its own default.
  let response: Response
  try {
    response = await fetch(endpoint, { headers: { Accept: 'application/json' }, redirect: 'error', signal: timeoutSignal() })
  } catch {
    throw new Error('SerpApi 网络请求失败或超时')
  }
  if (!response.ok) throw new Error(`SerpApi HTTP ${response.status}${response.status === 429 ? '：额度或请求频率受限' : ''}`)
  const payload = await response.json() as { error?: unknown; organic_results?: Array<Record<string, unknown>>; search_metadata?: { status?: string } }
  if (payload.error || payload.search_metadata?.status === 'Error') throw new Error('SerpApi 搜索失败，请检查账户额度和设置')
  return (payload.organic_results ?? []).slice(0, clampCount(options.count)).flatMap(row => {
    const url = safeHttpUrl(row.link)
    if (!url) return []
    return [{ title: cleanText(row.title, 500) || url, url, snippet: cleanText(row.snippet, 3000), publishedAt: cleanText(row.date, 200) || null, score: null }]
  })
}

const decodeHtmlEntities = (value: string) =>
  value
    .replace(/&#(\d+);/g, (_match, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_match, code) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')

const stripHtml = (value: string) =>
  cleanText(decodeHtmlEntities(value.replace(/<[^>]*>/g, ' ')), 3_000)

const unwrapDuckDuckGoUrl = (value: string): string | null => {
  const candidate = decodeHtmlEntities(value)
  const absolute = candidate.startsWith('//') ? `https:${candidate}` : candidate
  try {
    const parsed = new URL(absolute)
    if (parsed.hostname.endsWith('duckduckgo.com') && parsed.pathname.startsWith('/l/')) {
      const target = parsed.searchParams.get('uddg')
      return safeHttpUrl(target)
    }
    return safeHttpUrl(parsed.toString())
  } catch {
    return null
  }
}

const searchDuckDuckGo = async (
  query: string,
  options: WebSearchOptions,
): Promise<WebSearchNormalizedResult[]> => {
  const endpoint = new URL(PROVIDER_ENDPOINTS.duckduckgo)
  endpoint.searchParams.set('q', query)
  if (options.searchLang?.trim()) {
    const language = options.searchLang.trim().toLowerCase()
    if (language === 'zh' || language.startsWith('zh-')) endpoint.searchParams.set('kl', 'cn-zh')
    else if (language === 'en' || language.startsWith('en-')) endpoint.searchParams.set('kl', 'wt-wt')
  }

  const response = await fetch(endpoint, {
    method: 'GET',
    headers: {
      Accept: 'text/html,application/xhtml+xml',
      'User-Agent': 'Veyr/1.0 (+private personal search client)',
    },
    redirect: 'error',
    signal: timeoutSignal(),
  })
  if (!response.ok) {
    const body = await response.text()
    throw new Error(`DuckDuckGo HTML Search HTTP ${response.status}: ${body.slice(0, 240)}`)
  }
  const html = await response.text()
  const blocks = html.split(/<div[^>]+class=["'][^"']*result\b[^"']*["'][^>]*>/i).slice(1)
  const results: WebSearchNormalizedResult[] = []

  for (const block of blocks) {
    if (results.length >= clampCount(options.count)) break
    const link = block.match(/<a[^>]+class=["'][^"']*result__a[^"']*["'][^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i)
    if (!link) continue
    const url = unwrapDuckDuckGoUrl(link[1])
    if (!url) continue
    const snippetMatch =
      block.match(/<a[^>]+class=["'][^"']*result__snippet[^"']*["'][^>]*>([\s\S]*?)<\/a>/i)
      ?? block.match(/<div[^>]+class=["'][^"']*result__snippet[^"']*["'][^>]*>([\s\S]*?)<\/div>/i)
    results.push({
      title: stripHtml(link[2]) || url,
      url,
      snippet: snippetMatch ? stripHtml(snippetMatch[1]) : '',
      publishedAt: null,
      score: null,
    })
  }

  if (results.length === 0) {
    throw new Error('DuckDuckGo HTML Search 未解析到结果；页面结构可能已变化或请求被限流')
  }
  return results
}

export const searchWeb = async (
  provider: WebSearchProvider,
  query: string,
  options: WebSearchOptions,
): Promise<WebSearchNormalizedResult[]> => {
  const cleanQuery = query.trim()
  if (!cleanQuery) return []

  const apiKey = resolveWebSearchProviderKey(provider, options.apiKey)
  if (provider !== 'keenable' && provider !== 'duckduckgo' && !apiKey) requireSecret(provider)
  const scope = apiKey
    ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(apiKey))), byte => byte.toString(16).padStart(2, '0')).join('')
    : 'public'
  options = { ...options, apiKey }
  const cacheKey = `${normalizedSearchCacheKey(provider, cleanQuery, options)}|${scope}`
  const cached = readSearchCache(cacheKey)
  if (cached) return cached

  let results: WebSearchNormalizedResult[]
  if (provider === 'brave') results = await searchBrave(cleanQuery, options)
  else if (provider === 'tavily') results = await searchTavily(cleanQuery, options)
  else if (provider === 'exa') results = await searchExa(cleanQuery, options)
  else if (provider === 'duckduckgo') results = await searchDuckDuckGo(cleanQuery, options)
  else if (provider === 'keenable') results = await searchKeenable(cleanQuery, options)
  else if (provider === 'serpapi') results = await searchSerpApi(cleanQuery, options)
  else throw new Error('不支持的 Web Search Provider')

  writeSearchCache(cacheKey, results)
  return results.map((item) => ({ ...item }))
}

export const webSearchSecretName = (provider: WebSearchProvider) => PROVIDER_SECRETS[provider] ?? null
