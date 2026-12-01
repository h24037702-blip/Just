import * as cheerio from 'npm:cheerio@1.1.2'

const AO3_ORIGIN = 'https://archiveofourown.org'
const REQUEST_GAP_MS = 1_500
const REQUEST_TIMEOUT_MS = 18_000
let lastRequestAt = 0

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const normalizeText = (value: string) => value.replace(/\s+/gu, ' ').trim()

const fixedAo3Url = (path: string, params?: URLSearchParams) => {
  const url = new URL(path, AO3_ORIGIN)
  if (url.origin !== AO3_ORIGIN) throw new Error('AO3 路径无效')
  if (params) url.search = params.toString()
  return url
}

const fetchAo3Html = async (path: string, params?: URLSearchParams) => {
  const waitMs = Math.max(0, REQUEST_GAP_MS - (Date.now() - lastRequestAt))
  if (waitMs > 0) await sleep(waitMs)
  lastRequestAt = Date.now()
  const response = await fetch(fixedAo3Url(path, params), {
    method: 'GET',
    headers: {
      Accept: 'text/html,application/xhtml+xml',
      'User-Agent': 'Veyr/1.0 private-readonly-research-client',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
  if (response.status === 429) throw new Error('AO3 暂时限流，请稍后再试。')
  if (!response.ok) throw new Error(`AO3 HTTP ${response.status}`)
  const finalUrl = new URL(response.url)
  if (!['archiveofourown.org', 'www.archiveofourown.org'].includes(finalUrl.hostname)) {
    throw new Error('AO3 返回了非预期跳转。')
  }
  return response.text()
}

const textList = ($: cheerio.CheerioAPI, selector: string, limit = 12) =>
  $(selector).toArray().map((node) => normalizeText($(node).text())).filter(Boolean).slice(0, limit)

const workIdFromHref = (href: string) => href.match(/\/works\/(\d+)/u)?.[1] ?? ''

export type Ao3WorkSearchOptions = {
  query?: string
  tag?: string
  otherTags?: string[]
  complete?: boolean
  language?: string
  sort?: 'best_match' | 'kudos' | 'hits' | 'bookmarks' | 'updated' | 'words'
  page?: number
  count?: number
}

export type Ao3SearchWork = {
  sourceId: string
  workId: string
  title: string
  authors: string[]
  url: string
  fandoms: string[]
  relationships: string[]
  characters: string[]
  additionalTags: string[]
  summary: string
  words: string | null
  kudos: string | null
  hits: string | null
  bookmarks: string | null
  updated: string | null
}

const SORT_COLUMN: Record<NonNullable<Ao3WorkSearchOptions['sort']>, string> = {
  best_match: '_score',
  kudos: 'kudos_count',
  hits: 'hits',
  bookmarks: 'bookmarks_count',
  updated: 'revised_at',
  words: 'word_count',
}

const parseWorkResults = (html: string, count: number): Ao3SearchWork[] => {
  const $ = cheerio.load(html)
  const rows: Ao3SearchWork[] = []
  $('li.work.blurb.group').each((_index, node) => {
    if (rows.length >= count) return false
    const root = $(node)
    const titleLink = root.find('h4.heading a[href*="/works/"]').first()
    const href = titleLink.attr('href') ?? ''
    const workId = workIdFromHref(href) || String(root.attr('id') ?? '').replace(/^work_/u, '')
    if (!workId) return
    const title = normalizeText(titleLink.text())
    const authors = root.find('h4.heading a[rel="author"]').toArray()
      .map((item) => normalizeText($(item).text())).filter(Boolean)
    rows.push({
      sourceId: `F${rows.length + 1}`,
      workId,
      title: title || `AO3 work ${workId}`,
      authors,
      url: `${AO3_ORIGIN}/works/${workId}`,
      fandoms: textList($, `#work_${workId} h5.fandoms a.tag`, 8),
      relationships: root.find('li.relationships a.tag').toArray().map((item) => normalizeText($(item).text())).filter(Boolean).slice(0, 10),
      characters: root.find('li.characters a.tag').toArray().map((item) => normalizeText($(item).text())).filter(Boolean).slice(0, 10),
      additionalTags: root.find('li.freeforms a.tag').toArray().map((item) => normalizeText($(item).text())).filter(Boolean).slice(0, 12),
      summary: normalizeText(root.find('blockquote.userstuff.summary, .summary blockquote.userstuff').first().text()).slice(0, 900),
      words: normalizeText(root.find('dl.stats dd.words').first().text()) || null,
      kudos: normalizeText(root.find('dl.stats dd.kudos').first().text()) || null,
      hits: normalizeText(root.find('dl.stats dd.hits').first().text()) || null,
      bookmarks: normalizeText(root.find('dl.stats dd.bookmarks').first().text()) || null,
      updated: normalizeText(root.find('p.datetime').first().text()) || null,
    })
  })
  return rows
}

export const searchAo3Works = async (options: Ao3WorkSearchOptions): Promise<{
  query: string
  page: number
  results: Ao3SearchWork[]
}> => {
  const count = Math.min(Math.max(Math.trunc(options.count ?? 6), 1), 10)
  const page = Math.min(Math.max(Math.trunc(options.page ?? 1), 1), 20)
  if (options.tag?.trim()) {
    const params = new URLSearchParams({ page: String(page) })
    if (options.query?.trim()) params.set('work_search[query]', options.query.trim())
    if (options.otherTags?.length) params.set('work_search[other_tag_names]', options.otherTags.filter(Boolean).join(','))
    if (options.complete === true) params.set('work_search[complete]', 'T')
    if (options.language?.trim()) params.set('work_search[language_id]', options.language.trim())
    if (options.sort && options.sort !== 'best_match') {
      params.set('work_search[sort_column]', SORT_COLUMN[options.sort])
      params.set('work_search[sort_direction]', 'desc')
    }
    params.set('tag_id', options.tag.trim())
    const html = await fetchAo3Html('/works', params)
    return { query: options.tag.trim(), page, results: parseWorkResults(html, count) }
  }

  const params = new URLSearchParams({ page: String(page) })
  if (options.query?.trim()) params.set('work_search[query]', options.query.trim())
  if (options.otherTags?.length) params.set('work_search[freeform_names]', options.otherTags.filter(Boolean).join(','))
  if (options.complete === true) params.set('work_search[complete]', 'T')
  if (options.language?.trim()) params.set('work_search[language_id]', options.language.trim())
  if (options.sort) {
    params.set('work_search[sort_column]', SORT_COLUMN[options.sort])
    params.set('work_search[sort_direction]', 'desc')
  }
  const html = await fetchAo3Html('/works/search', params)
  return { query: options.query?.trim() ?? '', page, results: parseWorkResults(html, count) }
}

export type Ao3TagResult = {
  sourceId: string
  name: string
  category: string | null
  canonical: boolean
  uses: string | null
  url: string
}

export const searchAo3Tags = async (
  query: string,
  type: 'all' | 'fandom' | 'character' | 'relationship' | 'freeform' = 'all',
  count = 8,
): Promise<Ao3TagResult[]> => {
  const clean = query.trim()
  if (!clean) return []
  const params = new URLSearchParams()
  params.set('tag_search[name]', clean)
  const typeMap = {
    fandom: 'Fandom',
    character: 'Character',
    relationship: 'Relationship',
    freeform: 'Freeform',
  } as const
  if (type !== 'all') params.set('tag_search[type]', typeMap[type])
  params.set('tag_search[wrangling_status]', 'canonical')
  params.set('tag_search[sort_column]', 'name')
  params.set('tag_search[sort_direction]', 'asc')
  const html = await fetchAo3Html('/tags/search', params)
  const $ = cheerio.load(html)
  const results: Ao3TagResult[] = []
  $('ol.tag.index.group > li, ul.tags.index.group > li').each((_index, node) => {
    if (results.length >= Math.min(Math.max(count, 1), 12)) return false
    const root = $(node)
    const link = root.find('a.tag, a[href*="/tags/"]').first()
    const name = normalizeText(link.text())
    const href = link.attr('href') ?? ''
    if (!name || !href.includes('/tags/')) return
    const fullText = normalizeText(root.text())
    const categoryMatch = fullText.match(/^([^:]+):/u)
    const usesMatch = fullText.match(/\((\d[\d,]*)\)\s*$/u)
    results.push({
      sourceId: `T${results.length + 1}`,
      name,
      category: categoryMatch?.[1]?.trim() ?? null,
      canonical: true,
      uses: usesMatch?.[1] ?? null,
      url: new URL(href, AO3_ORIGIN).toString(),
    })
  })
  return results
}

export const readAo3Work = async (workId: string, maxChars = 8_000) => {
  const cleanId = workId.trim()
  if (!/^\d+$/u.test(cleanId)) throw new Error('AO3 work_id 必须是作品 URL 中的数字 ID。')
  const limit = Math.min(Math.max(Math.trunc(maxChars || 8_000), 1_000), 16_000)
  const params = new URLSearchParams({ view_adult: 'true', view_full_work: 'true' })
  const html = await fetchAo3Html(`/works/${cleanId}`, params)
  const $ = cheerio.load(html)
  const title = normalizeText($('h2.title.heading').first().text()) || `AO3 work ${cleanId}`
  const authors = $('h3.byline.heading a[rel="author"], .byline a[rel="author"]').toArray()
    .map((node) => normalizeText($(node).text())).filter(Boolean)
  const summary = normalizeText($('div.summary blockquote.userstuff, .summary blockquote.userstuff').first().text())
  const tags = $('dl.work.meta a.tag').toArray().map((node) => normalizeText($(node).text())).filter(Boolean).slice(0, 40)

  const chapters: Array<{ title: string; text: string }> = []
  $('#chapters .chapter').each((_index, node) => {
    const root = $(node)
    const chapterTitle = normalizeText(root.find('.chapter.preface h3.title, h3.title').first().text())
    const body = normalizeText(root.find('div.userstuff[role="article"], .userstuff.module').first().text())
    if (body) chapters.push({ title: chapterTitle || `Chapter ${chapters.length + 1}`, text: body })
  })
  if (chapters.length === 0) {
    const body = normalizeText($('#chapters div.userstuff[role="article"], #chapters .userstuff.module').first().text())
    if (body) chapters.push({ title: 'Work', text: body })
  }
  const fullText = chapters.map((chapter) => `【${chapter.title}】\n${chapter.text}`).join('\n\n')
  return {
    sourceId: 'F1',
    workId: cleanId,
    title,
    authors,
    url: `${AO3_ORIGIN}/works/${cleanId}`,
    summary: summary.slice(0, 1_500),
    tags,
    excerpt: fullText.slice(0, limit),
    truncated: fullText.length > limit,
    totalTextChars: fullText.length,
  }
}
