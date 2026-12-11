import { supabase } from '../supabase/client'
import type { McpToolDefinition } from './mcpTools'

const SECTION_NAMES_PREFIX = 'veyr.library.reader.section-names.v1:'
const SEGMENT_SIZE_PREFIX = 'veyr.library.reader.segment-size.v1:'
const LIBRARY_RECENT_TTL_TURNS = 3

export type LocalLibrarySectionScope = {
  key: string
  label: string
  startChunk: number
  endChunk: number
  kind: 'custom'
  positionStart: number
  positionEnd: number
}

export type LocalLibraryScopeResolution = {
  requested: boolean
  file: {
    id: string
    fileName: string
    matchedBy: 'file_name' | 'tag' | 'sequence' | 'cache'
    matchedValue: string
  } | null
  section: LocalLibrarySectionScope | null
  ambiguousFileNames: string[]
}

export type LocalLibrarySelectedFile = {
  id: string
  fileName: string
  matchedBy: 'file_name' | 'tag' | 'sequence' | 'cache'
  matchedValue: string
}

export type LocalLibraryFileSelection = {
  requested: boolean
  files: LocalLibrarySelectedFile[]
  ambiguousFileNames: string[]
  requestedTitles: string[]
}

export type CustomLibrarySectionCache = {
  fileId: string
  fileName: string
  minPosition: number
  maxPosition: number
}

export type LibraryConversationState = {
  turnIndex: number
  libraryRecent: boolean
  customSection: CustomLibrarySectionCache | null
  selectedFiles: LocalLibrarySelectedFile[]
}

type StoredCustomSectionCache = CustomLibrarySectionCache & {
  expiresAfterTurn: number
}

type LibraryConversationSnapshot = {
  sessionId: string
  turnIndex: number
  libraryExpiresAfterTurn: number | null
  customSection: StoredCustomSectionCache | null
  selectedFiles: LocalLibrarySelectedFile[]
  selectedFilesExpiresAfterTurn: number | null
}

type Candidate = {
  id: string
  file_name: string
  tags: string[] | null
  page_count: number | null
  parse_status: string
  created_at: string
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

const sessionTurnCounters = new Map<string, number>()
const conversationSnapshots = new Map<string, LibraryConversationSnapshot>()

const publicState = (
  snapshot: LibraryConversationSnapshot | null | undefined,
  currentTurn: number,
): LibraryConversationState => {
  const libraryRecent = Boolean(
    snapshot?.libraryExpiresAfterTurn != null
    && snapshot.libraryExpiresAfterTurn >= currentTurn,
  )
  const storedCustom = snapshot?.customSection
  const customSection = storedCustom && storedCustom.expiresAfterTurn >= currentTurn
    ? {
        fileId: storedCustom.fileId,
        fileName: storedCustom.fileName,
        minPosition: storedCustom.minPosition,
        maxPosition: storedCustom.maxPosition,
      }
    : null
  const selectedFiles = snapshot?.selectedFilesExpiresAfterTurn != null
    && snapshot.selectedFilesExpiresAfterTurn >= currentTurn
    ? snapshot.selectedFiles
    : []
  return { turnIndex: currentTurn, libraryRecent, customSection, selectedFiles }
}

export const beginLibraryConversationTurn = ({
  sessionId,
  previousUserMessageKey,
  currentUserMessageKey,
}: {
  sessionId: string
  previousUserMessageKey?: string | null
  currentUserMessageKey: string
}): LibraryConversationState => {
  const turnIndex = (sessionTurnCounters.get(sessionId) ?? 0) + 1
  sessionTurnCounters.set(sessionId, turnIndex)

  const previous = previousUserMessageKey
    ? conversationSnapshots.get(previousUserMessageKey)
    : null
  const inherited = previous?.sessionId === sessionId
    ? publicState(previous, turnIndex)
    : { turnIndex, libraryRecent: false, customSection: null, selectedFiles: [] }

  const previousLibraryExpiry = inherited.libraryRecent
    ? previous?.libraryExpiresAfterTurn ?? null
    : null
  const previousCustom = inherited.customSection && previous?.customSection
    ? previous.customSection
    : null
  const previousSelectedFiles = inherited.selectedFiles.length > 0
    ? inherited.selectedFiles
    : []
  const previousSelectedFilesExpiry = inherited.selectedFiles.length > 0
    ? previous?.selectedFilesExpiresAfterTurn ?? null
    : null

  conversationSnapshots.set(currentUserMessageKey, {
    sessionId,
    turnIndex,
    libraryExpiresAfterTurn: previousLibraryExpiry,
    customSection: previousCustom,
    selectedFiles: previousSelectedFiles,
    selectedFilesExpiresAfterTurn: previousSelectedFilesExpiry,
  })

  for (const [key, snapshot] of conversationSnapshots) {
    if (snapshot.sessionId === sessionId && snapshot.turnIndex < turnIndex - 8) {
      conversationSnapshots.delete(key)
    }
  }

  return inherited
}

export const readLibraryConversationState = (
  sessionId: string,
  userMessageKey: string,
): LibraryConversationState => {
  const currentTurn = sessionTurnCounters.get(sessionId) ?? 0
  const snapshot = conversationSnapshots.get(userMessageKey)
  if (!snapshot || snapshot.sessionId !== sessionId) {
    return { turnIndex: currentTurn, libraryRecent: false, customSection: null, selectedFiles: [] }
  }
  return publicState(snapshot, currentTurn)
}

export const noteLibraryConversationUse = (userMessageKey: string) => {
  const snapshot = conversationSnapshots.get(userMessageKey)
  if (!snapshot) return
  snapshot.libraryExpiresAfterTurn = snapshot.turnIndex + LIBRARY_RECENT_TTL_TURNS
}

export const noteLibraryFileSelectionUse = (
  userMessageKey: string,
  files: LocalLibrarySelectedFile[],
) => {
  const snapshot = conversationSnapshots.get(userMessageKey)
  if (!snapshot) return
  snapshot.selectedFiles = [...files]
  snapshot.selectedFilesExpiresAfterTurn = files.length > 0
    ? snapshot.turnIndex + LIBRARY_RECENT_TTL_TURNS
    : null
}

export const noteCustomLibrarySectionUse = (
  userMessageKey: string,
  cache: CustomLibrarySectionCache,
) => {
  const snapshot = conversationSnapshots.get(userMessageKey)
  if (!snapshot) return
  const minPosition = Math.max(1, Math.floor(Math.min(cache.minPosition, cache.maxPosition)))
  const maxPosition = Math.max(minPosition, Math.floor(Math.max(cache.minPosition, cache.maxPosition)))
  snapshot.customSection = {
    fileId: cache.fileId,
    fileName: cache.fileName,
    minPosition,
    maxPosition,
    expiresAfterTurn: snapshot.turnIndex + LIBRARY_RECENT_TTL_TURNS,
  }
}

export const isCustomLibrarySectionPhrase = (text: string) =>
  /(?:自建章(?=$|\s)|库读自建章(?=$|\s))/u.test(text)

export const isLibraryContinuationPhrase = (text: string) =>
  /^\s*(?:继续\s*库读|接着\s*库读|继续(?:读|看)?|接着(?:读|看)?|往下(?:读|看)?|下一段)(?:\s|$|[，。！？])/u.test(text)

export const extractExplicitLibraryBookNames = (text: string) => {
  const marker = text.search(/库读/u)
  if (marker < 0) return []
  const tail = text.slice(marker)
  return [...tail.matchAll(/《([^》]{1,200})》/gu)]
    .map((match) => match[1]?.trim() ?? '')
    .filter(Boolean)
}

export const isExplicitLibraryBookSelectionPhrase = (text: string) =>
  /库读/u.test(text) && extractExplicitLibraryBookNames(text).length > 0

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

const parseBookSequence = (text: string): number | null => {
  const match = text.match(/(?:^|\s)书\s*([0-9一二两三四五六七八九十百]+)(?=\s)/u)
  return match ? chineseNumber(match[1]) : null
}

export const isLibraryBookSequencePhrase = (text: string) =>
  parseBookSequence(text) !== null

export const isLibraryOrdinalPhrase = (text: string) =>
  /(?:(?:倒数\s*)?第?\s*[0-9一二两三四五六七八九十百]+\s*(?:章|节)|最后(?:一)?\s*(?:章|节))/u.test(text)

export const shouldTryLocalLibraryScope = (text: string) =>
  isCustomLibrarySectionPhrase(text) || isLibraryBookSequencePhrase(text)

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

const buildDocumentSections = (rows: TocRow[]): Section[] => {
  const distinct = new Set<string>()
  let inherited = ''
  const labeled = rows.map((row) => {
    const own = (row.chapter || row.heading || '').trim()
    if (own) inherited = own
    const label = own || inherited
    if (label) distinct.add(label)
    return { row, label }
  })
  if (distinct.size < 2) return []

  const sections: Section[] = []
  for (const item of labeled) {
    const label = item.label || '开头'
    const previous = sections[sections.length - 1]
    if (!previous || previous.label !== label) {
      sections.push({
        key: `chapter:${item.row.chunk_index}`,
        label,
        startChunk: item.row.chunk_index,
        endChunk: item.row.chunk_index,
      })
    } else {
      previous.endChunk = item.row.chunk_index
    }
  }
  return sections
}

const roundToFive = (value: number) => Math.max(5, Math.round(value / 5) * 5)

const buildFallbackSections = (
  rows: TocRow[],
  pageCount: number,
  requestedSize: number | null,
): Section[] => {
  const hasPages = pageCount > 0 && rows.some((row) => row.page_start != null || row.page_end != null)
  if (hasPages) {
    const size = requestedSize
      ? Math.min(120, Math.max(5, Math.floor(requestedSize)))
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
    ? Math.min(100, Math.max(4, Math.floor(requestedSize)))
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

const buildReaderSections = (rows: TocRow[], pageCount: number, requestedSize: number | null) => {
  const documentSections = buildDocumentSections(rows)
  return documentSections.length > 0
    ? documentSections
    : buildFallbackSections(rows, pageCount, requestedSize)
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

const resolveExplicitFileSelections = (
  text: string,
  candidates: Candidate[],
): { files: LocalLibrarySelectedFile[]; ambiguous: string[]; requestedTitles: string[] } => {
  const requestedTitles = extractExplicitLibraryBookNames(text)
  const selected = new Map<string, LocalLibrarySelectedFile>()
  const ambiguous = new Set<string>()

  const addResolved = (sourceText: string) => {
    const resolved = resolveCandidate(sourceText, candidates)
    for (const name of resolved.ambiguous) ambiguous.add(name)
    if (!resolved.match) return
    selected.set(resolved.match.candidate.id, {
      id: resolved.match.candidate.id,
      fileName: resolved.match.candidate.file_name,
      matchedBy: resolved.match.by,
      matchedValue: resolved.match.raw,
    })
  }

  if (requestedTitles.length > 0) {
    for (const title of requestedTitles) addResolved(title)
  } else {
    // "库读 书名A 和 书名B" 也支持：只收录真正出现在库读文本里的
    // 唯一文件名/唯一标签，不把没有被点名的书带进范围。
    const normalizedText = normalize(text)
    const tokenOwners = new Map<string, Set<string>>()
    for (const candidate of candidates) {
      const tokens = [
        usableToken(candidate.file_name),
        ...(candidate.tags ?? []).map(usableToken),
      ].filter((token) => token.length >= 2)
      for (const token of tokens) {
        const owners = tokenOwners.get(token) ?? new Set<string>()
        owners.add(candidate.id)
        tokenOwners.set(token, owners)
      }
    }
    for (const candidate of candidates) {
      const fileToken = usableToken(candidate.file_name)
      if (fileToken && normalizedText.includes(fileToken)) {
        selected.set(candidate.id, {
          id: candidate.id,
          fileName: candidate.file_name,
          matchedBy: 'file_name',
          matchedValue: candidate.file_name,
        })
        continue
      }
      const uniqueTag = (candidate.tags ?? [])
        .find((tag) => {
          const token = usableToken(tag)
          return token
            && normalizedText.includes(token)
            && (tokenOwners.get(token)?.size ?? 0) === 1
        })
      if (uniqueTag) {
        selected.set(candidate.id, {
          id: candidate.id,
          fileName: candidate.file_name,
          matchedBy: 'tag',
          matchedValue: uniqueTag,
        })
      }
    }
  }

  return {
    files: [...selected.values()],
    ambiguous: [...ambiguous],
    requestedTitles,
  }
}

export const scopeLibraryToolsToFiles = (
  tools: McpToolDefinition[],
  files: LocalLibrarySelectedFile[],
  scopeRequested = files.length > 0,
): McpToolDefinition[] => {
  const ids = [...new Set(files.map((file) => file.id))]
  if (!scopeRequested) return tools
  if (ids.length === 0) {
    return tools.filter((tool) => !tool.function.name.startsWith('library_'))
  }

  const fileLabels = files.map((file) => `${file.fileName}=${file.id}`).join('；')
  const hiddenWhenScoped = new Set(['library_list', 'library_tags', 'library_neighbors'])
  const fileScopedTools = new Set([
    'library_search',
    'library_read',
    'library_find_in_file',
    'library_patch_file',
    'library_toc',
  ])

  return tools
    .filter((tool) => !hiddenWhenScoped.has(tool.function.name))
    .map((tool) => {
      if (!fileScopedTools.has(tool.function.name)) return tool
      const parameters = tool.function.parameters ?? {}
      const properties = parameters.properties && typeof parameters.properties === 'object'
        ? parameters.properties as Record<string, unknown>
        : {}
      const previousFileId = properties.file_id && typeof properties.file_id === 'object'
        ? properties.file_id as Record<string, unknown>
        : {}
      const required = Array.isArray(parameters.required)
        ? parameters.required.filter((value): value is string => typeof value === 'string')
        : []
      return {
        ...tool,
        function: {
          ...tool.function,
          description: [
            tool.function.description ?? tool.function.name,
            `本轮资料库范围已锁定：${fileLabels}。不得访问范围外文件。`,
          ].join(' '),
          parameters: {
            ...parameters,
            properties: {
              ...properties,
              file_id: {
                ...previousFileId,
                type: 'string',
                enum: ids,
                description: `本轮必须从以下已指定 Library file UUID 中选择：${fileLabels}`,
              },
            },
            required: [...new Set([...required, 'file_id'])],
          },
        },
      }
    })
}

export const validateScopedLibraryToolArguments = (
  toolName: string,
  argumentsText: string,
  files: LocalLibrarySelectedFile[],
  scopeRequested = files.length > 0,
): { ok: true; argumentsText: string } | { ok: false; message: string } => {
  if (!scopeRequested) return { ok: true, argumentsText }
  if (files.length === 0 && toolName.startsWith('library_')) {
    return {
      ok: false,
      message: '本轮指定的资料库书名没有唯一匹配到文件，因此没有开放全库工具。请核对书名后重试。',
    }
  }
  if (files.length === 0) return { ok: true, argumentsText }
  const blocked = new Set(['library_list', 'library_tags', 'library_neighbors'])
  if (blocked.has(toolName)) {
    return {
      ok: false,
      message: '本轮已经指定资料库文件；全库列表、标签和跨文件邻居读取已关闭。',
    }
  }
  const fileScoped = new Set([
    'library_search',
    'library_read',
    'library_find_in_file',
    'library_patch_file',
    'library_toc',
  ])
  if (!fileScoped.has(toolName)) return { ok: true, argumentsText }

  let parsed: Record<string, unknown>
  try {
    parsed = argumentsText.trim() ? JSON.parse(argumentsText) as Record<string, unknown> : {}
  } catch {
    return { ok: false, message: '资料库工具参数不是有效 JSON。' }
  }
  const allowedIds = new Set(files.map((file) => file.id))
  const fileId = typeof parsed.file_id === 'string' ? parsed.file_id : ''
  if (!fileId && files.length === 1) {
    parsed.file_id = files[0].id
    return { ok: true, argumentsText: JSON.stringify(parsed) }
  }
  if (!fileId) {
    return {
      ok: false,
      message: `本轮指定了 ${files.length} 本书，请先从允许的 file_id 中选择一本：${files.map((file) => `${file.fileName}=${file.id}`).join('；')}`,
    }
  }
  if (!allowedIds.has(fileId)) {
    return {
      ok: false,
      message: `本轮资料库范围不包含 file_id=${fileId}。允许范围：${files.map((file) => `${file.fileName}=${file.id}`).join('；')}`,
    }
  }
  return { ok: true, argumentsText: JSON.stringify(parsed) }
}

export const resolveLocalLibraryFileSelection = async (
  text: string,
): Promise<LocalLibraryFileSelection | null> => {
  if (!/库读/u.test(text) || !supabase) return null

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabase as any
  const { data, error } = await db.from('veyr_library_files')
    .select('id,file_name,tags,page_count,parse_status,created_at')
    .order('created_at', { ascending: true })
    .limit(1000)
  if (error) throw error
  const candidates = (data ?? []) as Candidate[]
  const resolved = resolveExplicitFileSelections(text, candidates)
  return {
    requested: true,
    files: resolved.files,
    ambiguousFileNames: resolved.ambiguous,
    requestedTitles: resolved.requestedTitles,
  }
}

const stripKnownSectionLanguage = (text: string, knownSectionNames: Record<string, string>) => {
  let working = text
    .replace(/库读自建章|自建章|库读/gu, ' ')
    .replace(/(?:^|\s)书\s*[0-9一二两三四五六七八九十百]+(?=\s)/gu, ' ')
    .replace(/(?:倒数\s*)?第?\s*[0-9一二两三四五六七八九十百]+\s*章\s*(?:到|至|[-–—~～])\s*(?:倒数\s*)?第?\s*[0-9一二两三四五六七八九十百]+\s*章/gu, ' ')
    .replace(/(?:倒数\s*)?第?\s*[0-9一二两三四五六七八九十百]+\s*章/gu, ' ')
    .replace(/上一章|下一章|最后(?:一)?章/gu, ' ')
  for (const name of Object.values(knownSectionNames)) {
    if (name.trim()) working = working.replaceAll(name, ' ')
  }
  working = working.replace(/请|帮我|给我|读|看|打开|继续|接着|一下|这一段|那一段|并且|然后/gu, ' ')
  return normalize(working)
}

const resolveRequestedPositions = (
  text: string,
  sections: Section[],
  customNames: Record<string, string>,
  customCache: CustomLibrarySectionCache | null,
  fileId: string,
): { start: number; end: number } | null => {
  const named = Object.entries(customNames)
    .map(([key, name]) => ({
      key,
      name: name.trim(),
      index: sections.findIndex((section) => section.key === key),
    }))
    .filter((item) =>
      item.name
      && item.index >= 0
      && normalize(text).includes(normalize(item.name)),
    )
    .sort((left, right) => normalize(right.name).length - normalize(left.name).length)
  if (named.length > 0) {
    const position = named[0].index + 1
    return { start: position, end: position }
  }

  const range = text.match(/(?:倒数\s*)?第?\s*([0-9一二两三四五六七八九十百]+)\s*章\s*(?:到|至|[-–—~～])\s*(?:倒数\s*)?第?\s*([0-9一二两三四五六七八九十百]+)\s*章/u)
  if (range) {
    const first = chineseNumber(range[1])
    const last = chineseNumber(range[2])
    if (!first || !last) return null
    return { start: Math.min(first, last), end: Math.max(first, last) }
  }

  if (/下一章/u.test(text)) {
    if (!customCache || customCache.fileId !== fileId) return null
    const position = customCache.maxPosition + 1
    return { start: position, end: position }
  }

  if (/上一章/u.test(text)) {
    if (!customCache || customCache.fileId !== fileId) return null
    const position = customCache.minPosition - 1
    return { start: position, end: position }
  }

  if (/最后(?:一)?章/u.test(text)) {
    return { start: sections.length, end: sections.length }
  }

  const reverse = text.match(/倒数\s*第?\s*([0-9一二两三四五六七八九十百]+)\s*章/u)
  if (reverse) {
    const distance = chineseNumber(reverse[1])
    if (!distance) return null
    const position = sections.length - distance + 1
    return { start: position, end: position }
  }

  const single = text.match(/第?\s*([0-9一二两三四五六七八九十百]+)\s*章/u)
  if (!single) return null
  const position = chineseNumber(single[1])
  return position ? { start: position, end: position } : null
}

const detectedPageCount = (candidate: Candidate, rows: TocRow[]) => Math.max(
  Number(candidate.page_count ?? 0),
  ...rows.map((row) => row.page_end ?? row.page_start ?? 0),
)

export const resolveLocalLibraryScope = async (
  text: string,
  options: { customState?: CustomLibrarySectionCache | null } = {},
): Promise<LocalLibraryScopeResolution | null> => {
  const customRequested = isCustomLibrarySectionPhrase(text)
  const bookSequence = parseBookSequence(text)
  if ((!customRequested && !bookSequence) || !supabase) return null

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabase as any
  const { data, error } = await db.from('veyr_library_files')
    .select('id,file_name,tags,page_count,parse_status,created_at')
    .order('created_at', { ascending: true })
    .limit(1000)
  if (error) throw error
  const candidates = (data ?? []) as Candidate[]

  let match: {
    candidate: Candidate
    by: 'file_name' | 'tag' | 'sequence' | 'cache'
    raw: string
  } | null = null
  let ambiguous: string[] = []

  if (bookSequence) {
    const candidate = candidates[bookSequence - 1] ?? null
    if (candidate) match = { candidate, by: 'sequence', raw: `书${bookSequence}` }
  } else {
    const resolved = resolveCandidate(text, candidates)
    ambiguous = resolved.ambiguous
    if (resolved.match) {
      match = {
        candidate: resolved.match.candidate,
        by: resolved.match.by,
        raw: resolved.match.raw,
      }
    }
  }

  if (!match && customRequested && options.customState) {
    const cachedCandidate = candidates.find((candidate) => candidate.id === options.customState?.fileId) ?? null
    if (cachedCandidate) {
      const cachedNames = readSectionNames(cachedCandidate.id)
      if (!stripKnownSectionLanguage(text, cachedNames)) {
        match = {
          candidate: cachedCandidate,
          by: 'cache',
          raw: options.customState.fileName,
        }
      }
    }
  }

  if (!match) {
    return { requested: true, file: null, section: null, ambiguousFileNames: ambiguous }
  }

  const file = {
    id: match.candidate.id,
    fileName: match.candidate.file_name,
    matchedBy: match.by,
    matchedValue: match.raw,
  }

  if (!customRequested) {
    return { requested: true, file, section: null, ambiguousFileNames: [] }
  }

  if (!['ready', 'partial'].includes(match.candidate.parse_status)) {
    return { requested: true, file, section: null, ambiguousFileNames: [] }
  }

  const rows = await loadRows(file.id)
  if (!rows.length) return { requested: true, file, section: null, ambiguousFileNames: [] }

  const requestedSize = readStoredNumber(`${SEGMENT_SIZE_PREFIX}${file.id}`)
  const sections = buildReaderSections(rows, detectedPageCount(match.candidate, rows), requestedSize)
  if (!sections.length) return { requested: true, file, section: null, ambiguousFileNames: [] }

  const customNames = readSectionNames(file.id)
  const positions = resolveRequestedPositions(
    text,
    sections,
    customNames,
    options.customState ?? null,
    file.id,
  )
  if (!positions) return { requested: true, file, section: null, ambiguousFileNames: [] }

  if (
    positions.start < 1
    || positions.end < positions.start
    || positions.end > sections.length
  ) {
    return { requested: true, file, section: null, ambiguousFileNames: [] }
  }

  const first = sections[positions.start - 1]
  const last = sections[positions.end - 1]
  const singleLabel = customNames[first.key]?.trim() || first.label
  const label = positions.start === positions.end
    ? singleLabel
    : `第 ${positions.start}–${positions.end} 自建章`

  return {
    requested: true,
    file,
    section: {
      key: positions.start === positions.end
        ? first.key
        : `range:${first.key}..${last.key}`,
      label,
      startChunk: first.startChunk,
      endChunk: last.endChunk,
      kind: 'custom',
      positionStart: positions.start,
      positionEnd: positions.end,
    },
    ambiguousFileNames: [],
  }
}

export const resolveCustomLibraryReadCache = async (
  fileId: string,
  resultText: string,
): Promise<CustomLibrarySectionCache | null> => {
  if (!supabase) return null
  let parsed: {
    file?: { file_name?: unknown; page_count?: unknown }
    chunks?: Array<{ chunk_index?: unknown }>
  }
  try {
    parsed = JSON.parse(resultText) as typeof parsed
  } catch {
    return null
  }
  const fileName = typeof parsed.file?.file_name === 'string' ? parsed.file.file_name : ''
  const pageCount = Number(parsed.file?.page_count ?? 0)
  const indexes = (parsed.chunks ?? [])
    .map((chunk) => Number(chunk.chunk_index))
    .filter((value) => Number.isInteger(value) && value >= 0)
  if (!fileName || !indexes.length) return null

  const rows = await loadRows(fileId)
  if (!rows.length) return null
  const requestedSize = readStoredNumber(`${SEGMENT_SIZE_PREFIX}${fileId}`)
  const sections = buildReaderSections(
    rows,
    Math.max(pageCount, ...rows.map((row) => row.page_end ?? row.page_start ?? 0)),
    requestedSize,
  )
  if (!sections.length) return null

  const firstChunk = Math.min(...indexes)
  const lastChunk = Math.max(...indexes)
  const positions = sections
    .map((section, index) => ({ section, position: index + 1 }))
    .filter(({ section }) => section.endChunk >= firstChunk && section.startChunk <= lastChunk)
    .map(({ position }) => position)
  if (!positions.length) return null

  return {
    fileId,
    fileName,
    minPosition: Math.min(...positions),
    maxPosition: Math.max(...positions),
  }
}
