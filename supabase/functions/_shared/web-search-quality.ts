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
  availabilitySignal: 'inactive' | 'unknown'
}

export type PreparedWebSearchResults = {
  results: WebSearchPresentedResult[]
  domains: string[]
}

const INACTIVE_AVAILABILITY_RE =
  /(?:shut\s*down|shutdown|closed\s+(?:down|permanently)|discontinued|sunset(?:ted)?|ceased\s+operations|no\s+longer\s+available|service\s+(?:ended|terminated|closure)|end(?:ed)?\s+of\s+service|停运|停止运营|关停|永久关闭|已关闭|下线|停止服务|终止服务|停止提供|停售|停止销售|退市)/iu

const availabilitySignalForResult = (row: WebSearchNormalizedResult): 'inactive' | 'unknown' =>
  INACTIVE_AVAILABILITY_RE.test(`${row.title}\n${row.snippet}`) ? 'inactive' : 'unknown'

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
      snippet: row.snippet.slice(0, 1_000),
      url,
      sourceId: `S${results.length + 1}`,
      domain,
      availabilitySignal: availabilitySignalForResult(row),
    })
  }

  return {
    results,
    domains: [...new Set(results.map((row) => row.domain))],
  }
}
