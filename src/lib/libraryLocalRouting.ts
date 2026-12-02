import { supabase } from '../supabase/client'

const SECTION_NAMES_PREFIX = 'veyr.library.reader.section-names.v1:'
const SEGMENT_SIZE_PREFIX = 'veyr.library.reader.segment-size.v1:'

export type LocalLibrarySectionScope = {
  key: string
  label: string
  startChunk: number
  endChunk: number
  kind: 'document' | 'custom'
}

export type LocalLibraryScopeResolution = {
  requested: boolean
  file: {
    id: string
    fileName: string
    matchedBy: 'file_name' | 'tag'
    matchedValue: string
  } | null
  section: LocalLibrarySectionScope | null
  ambiguousFileNames: string[]
}

type Candidate = {
  id: string
  file_name: string
  tags: string[] | null
  page_count: number | null
}

type TocRow = {
  chunk_index: number
  heading: string | null
  chapter: string | null
  page_start: number | null
  page_end: number | null
}

type Section = {
  key: string
  label: string
  startChunk: number
  endChunk: number
}

export const isCustomLibrarySectionPhrase = (text: string) =>
  /(?:自建|切分|分段)\s*(?:(?:倒数\s*)?第?\s*[0-9一二两三四五六七八九十百]+\s*)?(?:章|节|段)|(?:自建|切分|分段)\s*最后(?:一)?\s*(?:章|节|段)/u.test(text)

export const isLibraryOrdinalPhrase = (text: string) =>
  /(?:(?:倒数\s*)?第?\s*[0-9一二两三四五六七八九十百]+\s*(?:章|节)|最后(?:一)?\s*(?:章|节))/u.test(text)

export const shouldTryLocalLibraryScope = (text: string) =>
  isCustomLibrarySectionPhrase(text)

const normalize = (value: string) => value
  .normalize('NFKC')
  .toLowerCase()
  .replace(/\.(?:epub|pdf|docx|md|markdown|txt)$/iu, '')
  .replace(/[\s\p{P}\p{S}]+/gu, '')

const usableToken = (value: string) => {
  const token = normalize(value)
  return token.length >= 2 ? token : ''
}

const readStoredNumber = (key: string): number | null => {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return null
    const parsed = Number(raw)
    return Number.isInteger(parsed) && parsed >= 4 && parsed <= 120 ? parsed : null
  } catch {
    return null
  }
}

const readSectionNames = (fileId: string): Record<string, string> => {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(`${SECTION_NAMES_PREFIX}${fileId}`)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, string] =>
        typeof entry[1] === 'string' && Boolean(entry[1].trim()),
      ),
    )
  } catch {
    return {}
  }
}

const chineseNumber = (raw: string): number | null => {
  const value = raw.trim()
  if (/^\d+$/u.test(value)) {
    const parsed = Number(value)
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null
  }
  const digits: Record<string, number> = {
    零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5,
    六: 6, 七: 7, 八: 8, 九: 9,
  }
  if (value === '十') return 10
  if (value.includes('百')) {
    const [hundredsRaw, rest = ''] = value.split('百')
    const hundreds = digits[hundredsRaw] ?? 1
    const tail = rest ? chineseNumber(rest) ?? 0 : 0
    return hundreds * 100 + tail
  }
  if (value.includes('十')) {
    const [tensRaw, onesRaw = ''] = value.split('十')
    const tens = tensRaw ? digits[tensRaw] ?? 0 : 1
    const ones = onesRaw ? digits[onesRaw] ?? 0 : 0
    const result = tens * 10 + ones
    return result > 0 ? result : null
  }
  const digit = digits[value]
  return digit && digit > 0 ? digit : null
}

const parseOrdinal = (text: string) => {
  const customScope = text.match(/(?:自建|切分|分段)\s*(?:章|节|段)?/u)
  const customTail = customScope
    ? text.slice((customScope.index ?? 0) + customScope[0].length)
    : text

  const last = customTail.match(/最后(?:一)?\s*(?:章|节|段)/u)
  if (last) {
    return {
      custom: Boolean(customScope),
      reverse: true,
      position: 1,
    }
  }

  const match = customTail.match(/(倒数)?\s*第?\s*([0-9一二两三四五六七八九十百]+)\s*(?:章|节|段)/u)
  if (!match) return null
  const position = chineseNumber(match[2])
  if (!position) return null
  return {
    custom: Boolean(customScope),
    reverse: Boolean(match[1]),
    position,
  }
}

const buildDocumentSections = (rows: TocRow[]): Section[] => {
  let inherited = ''
  const sections: Section[] = []
  for (const row of rows) {
    const own = (row.chapter || row.heading || '').trim()
    if (own) inherited = own
    const label = own || inherited
    if (!label) continue
    const previous = sections[sections.length - 1]
    if (!previous || previous.label !== label) {
      sections.push({
        key: `chapter:${row.chunk_index}`,
        label,
        startChunk: row.chunk_index,
        endChunk: row.chunk_index,
      })
    } else {
      previous.endChunk = row.chunk_index
    }
  }
  return new Set(sections.map((section) => section.label)).size >= 2 ? sections : []
}

const roundToFive = (value: number) => Math.max(5, Math.round(value / 5) * 5)

const buildFallbackSections = (rows: TocRow[], pageCount: number, requestedSize: number | null): Section[] => {
  const hasPages = pageCount > 0 && rows.some((row) => row.page_start != null || row.page_end != null)
  if (hasPages) {
    const size = requestedSize
      ? Math.min(120, Math.max(5, requestedSize))
      : Math.min(60, Math.max(10, roundToFive(pageCount / 24)))
    const sections: Section[] = []
    for (let startPage = 1; startPage <= pageCount; startPage += size) {
      const endPage = Math.min(pageCount, startPage + size - 1)
      const matching = rows.filter((row) => {
        const start = row.page_start ?? row.page_end
        const end = row.page_end ?? row.page_start
        return start != null && end != null && end >= startPage && start <= endPage
      })
      if (!matching.length) continue
      sections.push({
        key: `pages:${startPage}-${endPage}`,
        label: startPage === endPage ? `第 ${startPage} 页` : `第 ${startPage}–${endPage} 页`,
        startChunk: matching[0].chunk_index,
        endChunk: matching[matching.length - 1].chunk_index,
      })
    }
    return sections
  }

  const size = requestedSize
    ? Math.min(100, Math.max(4, requestedSize))
    : Math.min(40, Math.max(8, Math.round(rows.length / 24)))
  const sections: Section[] = []
  for (let index = 0; index < rows.length; index += size) {
    const matching = rows.slice(index, index + size)
    if (!matching.length) continue
    sections.push({
      key: `chunks:${matching[0].chunk_index}-${matching[matching.length - 1].chunk_index}`,
      label: `正文 ${matching[0].chunk_index}–${matching[matching.length - 1].chunk_index}`,
      startChunk: matching[0].chunk_index,
      endChunk: matching[matching.length - 1].chunk_index,
    })
  }
  return sections
}

const loadRows = async (fileId: string): Promise<TocRow[]> => {
  if (!supabase) return []
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabase as any
  const rows: TocRow[] = []
  const pageSize = 1000
  for (let from = 0; from < 10000; from += pageSize) {
    const { data, error } = await db.from('veyr_library_chunks')
      .select('chunk_index,heading,chapter,page_start,page_end')
      .eq('file_id', fileId)
      .order('chunk_index', { ascending: true })
      .range(from, from + pageSize - 1)
    if (error) throw error
    const batch = (data ?? []) as TocRow[]
    rows.push(...batch)
    if (batch.length < pageSize) break
  }
  return rows
}

const resolveCandidate = (text: string, candidates: Candidate[]) => {
  const haystack = normalize(text)
  const tokenOwners = new Map<string, Set<string>>()
  const tokenMeta = new Map<string, { by: 'file_name' | 'tag'; raw: string }>()

  for (const candidate of candidates) {
    const fileToken = usableToken(candidate.file_name)
    if (fileToken) {
      const owners = tokenOwners.get(fileToken) ?? new Set<string>()
      owners.add(candidate.id)
      tokenOwners.set(fileToken, owners)
      tokenMeta.set(`${candidate.id}:${fileToken}`, { by: 'file_name', raw: candidate.file_name })
    }
    for (const tag of candidate.tags ?? []) {
      const tagToken = usableToken(tag)
      if (!tagToken) continue
      const owners = tokenOwners.get(tagToken) ?? new Set<string>()
      owners.add(candidate.id)
      tokenOwners.set(tagToken, owners)
      tokenMeta.set(`${candidate.id}:${tagToken}`, { by: 'tag', raw: tag })
    }
  }

  const ranked: Array<{
    candidate: Candidate
    by: 'file_name' | 'tag'
    raw: string
    unique: boolean
    tokenLength: number
  }> = []

  for (const candidate of candidates) {
    const tokens = [
      usableToken(candidate.file_name),
      ...(candidate.tags ?? []).map(usableToken),
    ].filter(Boolean)
    for (const token of tokens) {
      if (!haystack.includes(token)) continue
      const meta = tokenMeta.get(`${candidate.id}:${token}`)
      if (!meta) continue
      ranked.push({
        candidate,
        by: meta.by,
        raw: meta.raw,
        unique: (tokenOwners.get(token)?.size ?? 0) === 1,
        tokenLength: token.length,
      })
    }
  }

  ranked.sort((left, right) =>
    Number(right.unique) - Number(left.unique)
    || Number(right.by === 'file_name') - Number(left.by === 'file_name')
    || right.tokenLength - left.tokenLength,
  )
  if (!ranked.length) return { match: null, ambiguous: [] as string[] }

  const best = ranked[0]
  const tied = ranked.filter((item) =>
    item.unique === best.unique
    && item.by === best.by
    && item.tokenLength === best.tokenLength,
  )
  const tiedIds = [...new Set(tied.map((item) => item.candidate.id))]
  if (tiedIds.length !== 1) {
    return {
      match: null,
      ambiguous: [...new Set(tied.map((item) => item.candidate.file_name))],
    }
  }
  return { match: best, ambiguous: [] as string[] }
}

export const resolveLocalLibraryScope = async (
  text: string,
  options: { force?: boolean } = {},
): Promise<LocalLibraryScopeResolution | null> => {
  if ((!options.force && !shouldTryLocalLibraryScope(text)) || !supabase) return null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabase as any
  const { data, error } = await db.from('veyr_library_files')
    .select('id,file_name,tags,page_count')
    .in('parse_status', ['ready', 'partial'])
    .order('updated_at', { ascending: false })
    .limit(1000)
  if (error) throw error
  const candidates = (data ?? []) as Candidate[]
  const { match, ambiguous } = resolveCandidate(text, candidates)
  if (!match) {
    return { requested: true, file: null, section: null, ambiguousFileNames: ambiguous }
  }

  const file = {
    id: match.candidate.id,
    fileName: match.candidate.file_name,
    matchedBy: match.by,
    matchedValue: match.raw,
  }

  const customNames = readSectionNames(file.id)
  const namedMatches = Object.entries(customNames)
    .filter(([, name]) => {
      const token = usableToken(name)
      return Boolean(token) && normalize(text).includes(token)
    })
    .sort((a, b) => normalize(b[1]).length - normalize(a[1]).length)

  const ordinal = parseOrdinal(text)
  if (!ordinal && namedMatches.length === 0) {
    return { requested: true, file, section: null, ambiguousFileNames: [] }
  }

  const rows = await loadRows(file.id)
  if (!rows.length) return { requested: true, file, section: null, ambiguousFileNames: [] }
  const detectedPageCount = Math.max(
    Number(match.candidate.page_count ?? 0),
    ...rows.map((row) => row.page_end ?? row.page_start ?? 0),
  )
  const requestedSize = readStoredNumber(`${SEGMENT_SIZE_PREFIX}${file.id}`)
  const documentSections = buildDocumentSections(rows)
  const customSections = buildFallbackSections(rows, detectedPageCount, requestedSize)

  let selected: Section | null = null
  let kind: 'document' | 'custom' = 'custom'

  if (namedMatches.length > 0) {
    const [key, name] = namedMatches[0]
    selected = [...documentSections, ...customSections].find((section) => section.key === key) ?? null
    if (selected) {
      selected = { ...selected, label: name }
      kind = key.startsWith('chapter:') ? 'document' : 'custom'
    }
  }

  if (!selected && ordinal) {
    // "第一章 / 倒数第二章" only means a real parsed document chapter.
    // Custom/fallback page/chunk sections require the explicit "自建/切分/分段" prefix.
    // Never silently reinterpret a missing real chapter as a custom segment.
    const pool = ordinal.custom ? customSections : documentSections
    const offset = ordinal.reverse ? pool.length - ordinal.position : ordinal.position - 1
    if (offset >= 0 && offset < pool.length) {
      selected = pool[offset]
      kind = ordinal.custom ? 'custom' : 'document'
    }
  }

  return {
    requested: true,
    file,
    section: selected
      ? {
          key: selected.key,
          label: customNames[selected.key]?.trim() || selected.label,
          startChunk: selected.startChunk,
          endChunk: selected.endChunk,
          kind,
        }
      : null,
    ambiguousFileNames: [],
  }
}
