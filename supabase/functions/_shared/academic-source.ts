export type AcademicSearchResult = {
  sourceId: string
  title: string
  url: string
  doi: string | null
  publicationYear: number | null
  authors: string[]
  venue: string | null
  citedByCount: number
  openAccess: boolean
  workType: string | null
  isRetracted: boolean
  score: number | null
}

const timeoutSignal = (timeoutMs = 15_000) => AbortSignal.timeout(timeoutMs)

const cleanText = (value: unknown, max = 1_000) =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : ''

const safeHttpUrl = (value: unknown): string | null => {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null
  } catch {
    return null
  }
}

const clampCount = (value: number) => Math.min(Math.max(Math.trunc(value || 5), 1), 8)

export const searchOpenAlex = async (
  query: string,
  count = 5,
): Promise<AcademicSearchResult[]> => {
  const cleanQuery = query.trim()
  if (!cleanQuery) return []

  const endpoint = new URL('https://api.openalex.org/works')
  endpoint.searchParams.set('search.title_abstract_keywords', cleanQuery)
  endpoint.searchParams.set('per-page', String(clampCount(count)))
  endpoint.searchParams.set(
    'select',
    'id,display_name,publication_year,doi,authorships,primary_location,cited_by_count,open_access,type,is_retracted,relevance_score',
  )
  const apiKey = Deno.env.get('OPENALEX_API_KEY')?.trim()
  if (apiKey) endpoint.searchParams.set('api_key', apiKey)

  const response = await fetch(endpoint, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      'User-Agent': 'Veyr/1.0 (+private personal academic search client)',
    },
    redirect: 'error',
    signal: timeoutSignal(),
  })
  if (!response.ok) {
    const body = await response.text()
    throw new Error(`OpenAlex HTTP ${response.status}: ${body.slice(0, 240)}`)
  }

  const payload = await response.json() as { results?: Array<Record<string, unknown>> }
  return (payload.results ?? []).map((row, index) => {
    const authorships = Array.isArray(row.authorships) ? row.authorships : []
    const authors = authorships
      .map((item) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return ''
        const author = (item as Record<string, unknown>).author
        if (!author || typeof author !== 'object' || Array.isArray(author)) return ''
        return cleanText((author as Record<string, unknown>).display_name, 200)
      })
      .filter(Boolean)
      .slice(0, 8)

    const primaryLocation = row.primary_location && typeof row.primary_location === 'object' && !Array.isArray(row.primary_location)
      ? row.primary_location as Record<string, unknown>
      : {}
    const source = primaryLocation.source && typeof primaryLocation.source === 'object' && !Array.isArray(primaryLocation.source)
      ? primaryLocation.source as Record<string, unknown>
      : {}
    const openAccess = row.open_access && typeof row.open_access === 'object' && !Array.isArray(row.open_access)
      ? row.open_access as Record<string, unknown>
      : {}

    const doi = safeHttpUrl(row.doi)
    const url = doi
      ?? safeHttpUrl(primaryLocation.landing_page_url)
      ?? safeHttpUrl(row.id)
      ?? 'https://openalex.org'

    return {
      sourceId: `A${index + 1}`,
      title: cleanText(row.display_name, 500) || url,
      url,
      doi,
      publicationYear: typeof row.publication_year === 'number' ? row.publication_year : null,
      authors,
      venue: cleanText(source.display_name, 300) || null,
      citedByCount: typeof row.cited_by_count === 'number' ? row.cited_by_count : 0,
      openAccess: openAccess.is_oa === true,
      workType: cleanText(row.type, 120) || null,
      isRetracted: row.is_retracted === true,
      score: typeof row.relevance_score === 'number' && Number.isFinite(row.relevance_score)
        ? row.relevance_score
        : null,
    }
  })
}
