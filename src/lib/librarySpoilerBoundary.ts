export const LIBRARY_READER_PROGRESS_PREFIX = 'veyr.library.reader.progress.v1:'
export const LIBRARY_SPOILER_MAX_PREFIX = 'veyr.library.reader.spoiler-max.v1:'
export const LIBRARY_READER_DEFAULT_PAGE_CHUNKS = 12

const SPOILER_SENSITIVE_LIBRARY_TOOLS = new Set([
  'library_search',
  'library_read',
  'library_neighbors',
  'library_find_in_file',
])

const EXPLICIT_SPOILER_OVERRIDE_RE =
  /(?:允许|可以|接受|不介意|随便).{0,8}(?:剧透|后文|后面的内容)|(?:剧透|结局|后续章节|后文|后面的内容).{0,8}(?:可以|也行|也看|也查|也搜|没关系|无所谓)|(?:全书|整本|全文).{0,8}(?:搜索|检索|查找|查|搜)|(?:搜索|检索|查找|查|搜).{0,8}(?:全书|整本|全文)|(?:越过|超过|忽略|不管).{0,8}(?:阅读进度|已读进度|当前进度)|(?:阅读进度|已读进度|当前进度).{0,8}(?:之后|以后|后面)|(?:结局是什么|结局如何|结局怎样|最后发生什么)/iu

const SPOILER_OVERRIDE_NEGATION_RE =
  /(?:不要|别|禁止|避免|不想).{0,8}(?:剧透|后文|后面的内容|结局|越过.{0,4}(?:阅读进度|已读进度|当前进度))/iu

const parseNonNegativeInteger = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0) return value
  if (typeof value !== 'string' || !/^\d+$/u.test(value.trim())) return null
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null
}

const readLocalStorageInteger = (key: string) => {
  if (typeof window === 'undefined') return null
  try {
    return parseNonNegativeInteger(window.localStorage.getItem(key))
  } catch {
    return null
  }
}

export const readLibrarySpoilerMaxChunk = (fileId: string): number | null => {
  const clean = fileId.trim()
  if (!clean) return null
  const explicit = readLocalStorageInteger(`${LIBRARY_SPOILER_MAX_PREFIX}${clean}`)
  if (explicit !== null) return explicit

  // Compatibility bridge for readers opened before spoiler-max existed.
  // The old cursor stores the first chunk of the visible 12-chunk page.
  const legacyStart = readLocalStorageInteger(`${LIBRARY_READER_PROGRESS_PREFIX}${clean}`)
  return legacyStart === null
    ? null
    : legacyStart + LIBRARY_READER_DEFAULT_PAGE_CHUNKS - 1
}

export const noteLibraryReaderVisibleChunk = (fileId: string, lastVisibleChunk: number) => {
  const clean = fileId.trim()
  const next = parseNonNegativeInteger(lastVisibleChunk)
  if (!clean || next === null || typeof window === 'undefined') return null
  try {
    // Once the new exact ceiling exists, keep it monotonic. Do not compare against
    // the legacy page-start approximation here, or a short final page could be
    // widened past the last chunk the Reader actually displayed.
    const current = readLocalStorageInteger(`${LIBRARY_SPOILER_MAX_PREFIX}${clean}`)
    const stored = Math.max(current ?? next, next)
    window.localStorage.setItem(`${LIBRARY_SPOILER_MAX_PREFIX}${clean}`, String(stored))
    return stored
  } catch {
    return null
  }
}

export const isLibrarySpoilerSensitiveTool = (name: string) =>
  SPOILER_SENSITIVE_LIBRARY_TOOLS.has(name)

export const hasExplicitLibrarySpoilerOverrideIntent = (text: string) =>
  !SPOILER_OVERRIDE_NEGATION_RE.test(text) && EXPLICIT_SPOILER_OVERRIDE_RE.test(text)

const withClientOnlySpoilerProperty = (parameters: Record<string, unknown>) => {
  const properties = parameters.properties && typeof parameters.properties === 'object'
    ? parameters.properties as Record<string, unknown>
    : {}
  return {
    ...parameters,
    properties: {
      ...properties,
      allow_spoilers: {
        type: 'boolean',
        description: '仅当用户明确要求后文、全书搜索或允许剧透时设为 true；普通陪读保持 false。',
      },
    },
  }
}

export const augmentLibrarySpoilerToolSchema = (
  name: string,
  description: string | undefined,
  parameters: Record<string, unknown>,
) => {
  if (!isLibrarySpoilerSensitiveTool(name)) {
    return { description, parameters }
  }
  return {
    description: [
      description ?? name,
      'Veyr 默认按 Reader 已读进度隐藏后文；只有用户明确要求后文/全书/剧透时才越过边界。',
    ].join(' '),
    parameters: withClientOnlySpoilerProperty(parameters),
  }
}

export const applyLibrarySpoilerIntentPolicy = (
  toolName: string,
  argumentsText: string,
  userText: string,
) => {
  if (!isLibrarySpoilerSensitiveTool(toolName)) return argumentsText
  try {
    const parsed = argumentsText.trim()
      ? JSON.parse(argumentsText) as Record<string, unknown>
      : {}
    if (hasExplicitLibrarySpoilerOverrideIntent(userText)) {
      parsed.allow_spoilers = true
    } else {
      delete parsed.allow_spoilers
    }
    return JSON.stringify(parsed)
  } catch {
    return argumentsText
  }
}

export type LibrarySpoilerPreparedCall = {
  arguments: Record<string, unknown>
  allowSpoilers: boolean
  fileId: string | null
  maxChunk: number | null
  blockedText: string | null
}

export const prepareLibrarySpoilerCall = (
  toolName: string,
  args: Record<string, unknown>,
  readProgress: (fileId: string) => number | null = readLibrarySpoilerMaxChunk,
): LibrarySpoilerPreparedCall => {
  const nextArgs = { ...args }
  const allowSpoilers = nextArgs.allow_spoilers === true
  delete nextArgs.allow_spoilers

  if (!isLibrarySpoilerSensitiveTool(toolName) || allowSpoilers) {
    return { arguments: nextArgs, allowSpoilers, fileId: null, maxChunk: null, blockedText: null }
  }

  const fileId = typeof nextArgs.file_id === 'string' ? nextArgs.file_id.trim() : ''
  const maxChunk = fileId ? readProgress(fileId) : null
  if (maxChunk === null) {
    return { arguments: nextArgs, allowSpoilers, fileId: fileId || null, maxChunk: null, blockedText: null }
  }

  if (toolName === 'library_read') {
    const start = parseNonNegativeInteger(nextArgs.start_chunk) ?? 0
    if (start > maxChunk) {
      return {
        arguments: nextArgs,
        allowSpoilers,
        fileId,
        maxChunk,
        blockedText: JSON.stringify({
          file_id: fileId,
          chunks: [],
          next_chunk: null,
          spoiler_boundary: {
            active: true,
            max_chunk: maxChunk,
            blocked: true,
            message: '请求起点超过 Reader 已读进度。用户明确要求后文、全书或允许剧透后才可越界。',
          },
        }),
      }
    }
    const requestedLimit = Math.max(1, Math.floor(
      typeof nextArgs.limit === 'number' && Number.isFinite(nextArgs.limit)
        ? nextArgs.limit
        : LIBRARY_READER_DEFAULT_PAGE_CHUNKS,
    ))
    nextArgs.limit = Math.min(requestedLimit, maxChunk - start + 1)
  }

  if (toolName === 'library_find_in_file') {
    return {
      arguments: nextArgs,
      allowSpoilers,
      fileId,
      maxChunk,
      blockedText: JSON.stringify({
        file_id: fileId,
        matches: [],
        spoiler_boundary: {
          active: true,
          max_chunk: maxChunk,
          blocked: true,
          message: '全文精确定位无法在读取前证明命中位于已读范围内，因此默认不执行。用户明确要求全书搜索或允许剧透后可越界。',
        },
      }),
    }
  }

  return { arguments: nextArgs, allowSpoilers, fileId, maxChunk, blockedText: null }
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null

const entryWithinBoundary = (
  value: unknown,
  readProgress: (fileId: string) => number | null,
) => {
  const row = asRecord(value)
  if (!row) return true
  const fileId = typeof row.file_id === 'string' ? row.file_id : ''
  const chunkIndex = parseNonNegativeInteger(row.chunk_index)
  if (!fileId || chunkIndex === null) return true
  const maxChunk = readProgress(fileId)
  return maxChunk === null || chunkIndex <= maxChunk
}

const anyStoredBoundary = () => {
  if (typeof window === 'undefined') return false
  try {
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index) ?? ''
      if (key.startsWith(LIBRARY_SPOILER_MAX_PREFIX) || key.startsWith(LIBRARY_READER_PROGRESS_PREFIX)) {
        return true
      }
    }
  } catch {
    return false
  }
  return false
}

export const filterLibrarySpoilerResult = (
  toolName: string,
  text: string,
  prepared: LibrarySpoilerPreparedCall,
  readProgress: (fileId: string) => number | null = readLibrarySpoilerMaxChunk,
) => {
  if (!isLibrarySpoilerSensitiveTool(toolName) || prepared.allowSpoilers) return text

  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    if (prepared.maxChunk === null && !anyStoredBoundary()) return text
    return JSON.stringify({
      results: [],
      spoiler_boundary: {
        active: true,
        blocked: true,
        message: 'Library 返回格式无法安全套用已读边界，本轮隐藏未校验正文。',
      },
    })
  }

  if (toolName === 'library_search') {
    const root = asRecord(parsed)
    if (!root || !Array.isArray(root.results)) return text
    let removedHits = 0
    let removedNeighbors = 0
    const results = root.results.flatMap((value) => {
      const row = asRecord(value)
      if (!row) return [value]
      if (!entryWithinBoundary(row, readProgress)) {
        removedHits += 1
        return []
      }
      if (!Array.isArray(row.neighbors)) return [row]
      const neighbors = row.neighbors.filter((neighbor) => {
        const keep = entryWithinBoundary(neighbor, readProgress)
        if (!keep) removedNeighbors += 1
        return keep
      })
      return [{ ...row, neighbors }]
    })
    if (removedHits === 0 && removedNeighbors === 0) return text
    return JSON.stringify({
      ...root,
      results,
      spoiler_boundary: {
        active: true,
        removed_hits: removedHits,
        removed_neighbors: removedNeighbors,
        message: '已按 Reader 已读进度隐藏后文；明确要求后文/全书/允许剧透可越界。',
      },
    })
  }

  if (toolName === 'library_read') {
    const root = asRecord(parsed)
    if (!root || !Array.isArray(root.chunks)) return text
    const file = asRecord(root.file)
    const fileId = typeof file?.id === 'string'
      ? file.id
      : prepared.fileId ?? ''
    const maxChunk = fileId ? readProgress(fileId) : null
    if (maxChunk === null) return text
    const chunks = root.chunks.filter((chunk) => entryWithinBoundary({
      ...(asRecord(chunk) ?? {}),
      file_id: fileId,
    }, readProgress))
    const removed = root.chunks.length - chunks.length
    const nextChunk = parseNonNegativeInteger(root.next_chunk)
    return JSON.stringify({
      ...root,
      chunks,
      next_chunk: nextChunk !== null && nextChunk <= maxChunk ? nextChunk : null,
      spoiler_boundary: {
        active: true,
        max_chunk: maxChunk,
        removed_chunks: removed,
        message: '读取已截到 Reader 已读进度；明确要求后文/全书/允许剧透可越界。',
      },
    })
  }

  if (toolName === 'library_neighbors' && Array.isArray(parsed)) {
    return JSON.stringify(parsed.filter((value) => entryWithinBoundary(value, readProgress)))
  }

  return text
}
