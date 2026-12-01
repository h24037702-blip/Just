import type { WebSearchNormalizedResult } from './web-search-provider.ts'

const TRACKING_QUERY_KEYS = new Set([
  'fbclid',
  'gclid',
  'mc_cid',
  'mc_eid',
])

const canonicalizeUrl = (raw: string): string | null => {
  try {
    const url = new URL(raw)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    url.hash = ''
    for (const key of [...url.searchParams.keys()]) {
      if (key.toLowerCase().startsWith('utm_') || TRACKING_QUERY_KEYS.has(key.toLowerCase())) {
        url.searchParams.delete(key)
      }
    }
    url.searchParams.sort()
    return url.toString()
  } catch {
    return null
  }
}

export type WebSearchPresentedResult = WebSearchNormalizedResult & {
  sourceId: string
  domain: string
}

export type PreparedWebSearchResults = {
  results: WebSearchPresentedResult[]
  domains: string[]
}

export const prepareWebSearchResults = (
  rows: WebSearchNormalizedResult[],
): PreparedWebSearchResults => {
  const seen = new Set<string>()
  const results: WebSearchPresentedResult[] = []

  for (const row of rows) {
    const url = canonicalizeUrl(row.url)
    if (!url || seen.has(url)) continue
    seen.add(url)
    const domain = new URL(url).hostname.toLowerCase().replace(/^www\./u, '')
    results.push({
      ...row,
      url,
      sourceId: `S${results.length + 1}`,
      domain,
    })
  }

  return {
    results,
    domains: [...new Set(results.map((row) => row.domain))],
  }
}
