import { z } from 'npm:zod@^4.1.13'
import { clampLimit, errorResult, jsonResult, serveMcp, supabase, USER_ID } from '../_shared/mcp_common.ts'
import { resolveLlmProviderById } from '../_shared/llm-provider.ts'
import { callProviderEmbeddings } from '../_shared/embedding-provider.ts'
import {
  headLibraryObject,
  readLibraryObject,
  writeLibraryObject,
  type LibraryStorageProvider,
} from '../_shared/library_storage.ts'

type ActiveProfileRow = {
  id: string
  provider_id: string | null
  model_id: string
  dimensions: number | null
  metadata: Record<string, unknown> | null
}

type EditableLibraryFileRow = {
  id: string
  file_name: string
  mime_type: string | null
  size_bytes: number | null
  storage_provider: string
  storage_bucket: string
  storage_path: string
  parser: string | null
  metadata: Record<string, unknown> | null
  updated_at: string
}

type HybridSearchRow = {
  chunk_id: string
  file_id: string
  file_name: string
  chunk_index: number
  content: string
  heading: string | null
  chapter: string | null
  page_start: number | null
  page_end: number | null
  source_locator: Record<string, unknown> | null
  lexical_rank: number | null
  vector_rank: number | null
  lexical_score: number
  vector_score: number
  hybrid_score: number
  retrieval_mode: string
  file_tags: string[]
  file_source_type: string
}

type ReadingProgressResult = {
  available: boolean
  byFile: Map<string, number>
}

const isMissingReadingProgressError = (error: unknown) => {
  const text = String(
    error && typeof error === 'object' && 'message' in error
      ? (error as { message?: unknown }).message ?? ''
      : error ?? '',
  ).toLowerCase()
  return (text.includes('veyr_library_reading_progress') || text.includes('reading_progress'))
    && (text.includes('relation') || text.includes('schema cache') || text.includes('pgrst'))
}

const readProgressForFiles = async (fileIds: string[]): Promise<ReadingProgressResult> => {
  const ids = [...new Set(fileIds.filter(Boolean))]
  if (!ids.length) return { available: true, byFile: new Map() }
  const { data, error } = await supabase.from('veyr_library_reading_progress')
    .select('file_id,max_chunk_index')
    .eq('user_id', USER_ID)
    .in('file_id', ids)
  if (error) {
    if (isMissingReadingProgressError(error)) {
      return { available: false, byFile: new Map() }
    }
    throw error
  }
  return {
    available: true,
    byFile: new Map(
      (data ?? [])
        .filter((row) => typeof row.file_id === 'string' && Number.isInteger(row.max_chunk_index))
        .map((row) => [String(row.file_id), Number(row.max_chunk_index)]),
    ),
  }
}

const withinReadingBoundary = (
  fileId: string,
  chunkIndex: number,
  progress: ReadingProgressResult,
  allowBeyondProgress: boolean,
) => allowBeyondProgress
  || !progress.byFile.has(fileId)
  || chunkIndex <= (progress.byFile.get(fileId) ?? chunkIndex)

const MAX_DIRECT_EDIT_BYTES = 32 * 1024 * 1024
const EDITABLE_TEXT_EXTENSION = /\.(?:txt|md|markdown|json|jsonl|csv|tsv|ya?ml|toml|ini|cfg|conf|xml|html?|css|js|mjs|cjs|ts|tsx|jsx|srt|vtt)$/iu

const normalizeStorageProvider = (value: string): LibraryStorageProvider => {
  const normalized = value.trim().toLowerCase()
  if (normalized === 'supabase' || normalized === 'r2') return normalized
  throw new Error('unsupported Library storage provider')
}

const isDirectlyEditableText = (file: EditableLibraryFileRow) => {
  const mime = (file.mime_type || '').toLowerCase()
  return EDITABLE_TEXT_EXTENSION.test(file.file_name)
    || mime.startsWith('text/')
    || /(?:json|xml|javascript|csv|yaml|toml)/u.test(mime)
}

const readEditableText = async (fileId: string) => {
  const { data, error } = await supabase.from('veyr_library_files')
    .select('id,file_name,mime_type,size_bytes,storage_provider,storage_bucket,storage_path,parser,metadata,updated_at')
    .eq('user_id', USER_ID)
    .eq('id', fileId)
    .maybeSingle()
  if (error) throw error
  const file = data as EditableLibraryFileRow | null
  if (!file) throw new Error('Library file not found')
  if (!isDirectlyEditableText(file)) {
    throw new Error('This file is a binary/container format; use its format-specific editor instead of raw text patching')
  }
  if (file.size_bytes != null && file.size_bytes > MAX_DIRECT_EDIT_BYTES) {
    throw new Error('Direct text patching is limited to 32 MiB per file')
  }

  const response = await readLibraryObject({
    userId: USER_ID,
    key: file.storage_path,
    provider: normalizeStorageProvider(file.storage_provider),
    bucket: file.storage_bucket,
  })
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (bytes.byteLength > MAX_DIRECT_EDIT_BYTES) throw new Error('Direct text patching is limited to 32 MiB per file')
  const text = new TextDecoder('utf-8').decode(bytes)
  if (text.includes('\u0000')) throw new Error('File does not look like UTF-8 text')
  return { file, bytes, text, contentType: file.mime_type || response.headers.get('content-type') || 'text/plain;charset=utf-8' }
}

const countExactOccurrences = (text: string, needle: string) => {
  if (!needle) return 0
  let count = 0
  let cursor = 0
  while (cursor <= text.length - needle.length) {
    const found = text.indexOf(needle, cursor)
    if (found < 0) break
    count += 1
    cursor = found + Math.max(needle.length, 1)
  }
  return count
}

const lineNumberAt = (text: string, offset: number) => {
  let line = 1
  for (let i = 0; i < offset; i += 1) if (text.charCodeAt(i) === 10) line += 1
  return line
}

const compactSnippet = (text: string, start: number, end: number, contextChars: number) => {
  const from = Math.max(0, start - contextChars)
  const to = Math.min(text.length, end + contextChars)
  return {
    start: from,
    end: to,
    text: text.slice(from, to),
  }
}

const validateStructuredTextAfterPatch = (file: EditableLibraryFileRow, text: string) => {
  const mime = (file.mime_type || '').toLowerCase()
  if (/\.json$/iu.test(file.file_name) || mime.includes('json')) JSON.parse(text)
}

type LibraryTocChunkRow = {
  chunk_index: number
  heading: string | null
  chapter: string | null
  page_start: number | null
  page_end: number | null
}

const roundToFive = (value: number) => Math.max(5, Math.round(value / 5) * 5)

const automaticPageSectionSize = (pageCount: number) =>
  Math.min(60, Math.max(10, roundToFive(pageCount / 24)))

const automaticChunkSectionSize = (chunkCount: number) =>
  Math.min(40, Math.max(8, Math.round(chunkCount / 24)))

const readLibraryTocRows = async (fileId: string): Promise<LibraryTocChunkRow[]> => {
  const rows: LibraryTocChunkRow[] = []
  const pageSize = 1000
  for (let from = 0; from < 10000; from += pageSize) {
    const { data, error } = await supabase.from('veyr_library_chunks')
      .select('chunk_index,heading,chapter,page_start,page_end')
      .eq('user_id', USER_ID)
      .eq('file_id', fileId)
      .order('chunk_index', { ascending: true })
      .range(from, from + pageSize - 1)
    if (error) throw error
    const batch = (data ?? []) as LibraryTocChunkRow[]
    rows.push(...batch)
    if (batch.length < pageSize) break
  }
  return rows
}

const buildDocumentToc = (rows: LibraryTocChunkRow[]) => {
  const distinct = new Set<string>()
  let inherited: string | null = null
  const labeled = rows.map((row) => {
    const own = (row.chapter || row.heading || '').trim()
    if (own) inherited = own
    const label = own || inherited
    if (label) distinct.add(label)
    return { row, label }
  })
  if (distinct.size < 2) return null

  const sections: Array<Record<string, unknown>> = []
  for (const item of labeled) {
    const fallbackLabel = item.label || '开头'
    const previous = sections[sections.length - 1]
    if (!previous || previous.label !== fallbackLabel) {
      sections.push({
        key: `chapter:${item.row.chunk_index}`,
        label: fallbackLabel,
        start_chunk: item.row.chunk_index,
        end_chunk: item.row.chunk_index,
        page_start: item.row.page_start,
        page_end: item.row.page_end ?? item.row.page_start,
      })
      continue
    }
    previous.end_chunk = item.row.chunk_index
    if (previous.page_start == null && item.row.page_start != null) previous.page_start = item.row.page_start
    if (item.row.page_end != null || item.row.page_start != null) previous.page_end = item.row.page_end ?? item.row.page_start
  }
  return sections
}

const buildPageFallbackToc = (
  rows: LibraryTocChunkRow[],
  pageCount: number,
  requestedSize?: number,
) => {
  const size = requestedSize
    ? Math.min(120, Math.max(5, Math.floor(requestedSize)))
    : automaticPageSectionSize(pageCount)
  const sections: Array<Record<string, unknown>> = []
  for (let startPage = 1; startPage <= pageCount; startPage += size) {
    const endPage = Math.min(pageCount, startPage + size - 1)
    const matching = rows.filter((row) => {
      const start = row.page_start ?? row.page_end
      const end = row.page_end ?? row.page_start
      if (start == null || end == null) return false
      return end >= startPage && start <= endPage
    })
    if (!matching.length) continue
    sections.push({
      key: `pages:${startPage}-${endPage}`,
      label: startPage === endPage ? `第 ${startPage} 页` : `第 ${startPage}–${endPage} 页`,
      start_chunk: matching[0].chunk_index,
      end_chunk: matching[matching.length - 1].chunk_index,
      page_start: startPage,
      page_end: endPage,
    })
  }
  return { size, sections }
}

const buildChunkFallbackToc = (rows: LibraryTocChunkRow[], requestedSize?: number) => {
  const size = requestedSize
    ? Math.min(100, Math.max(4, Math.floor(requestedSize)))
    : automaticChunkSectionSize(rows.length)
  const sections: Array<Record<string, unknown>> = []
  for (let index = 0; index < rows.length; index += size) {
    const matching = rows.slice(index, index + size)
    if (!matching.length) continue
    const first = matching[0].chunk_index
    const last = matching[matching.length - 1].chunk_index
    sections.push({
      key: `chunks:${first}-${last}`,
      label: `正文 ${first}–${last}`,
      start_chunk: first,
      end_chunk: last,
      page_start: null,
      page_end: null,
    })
  }
  return { size, sections }
}

const LIBRARY_MCP_INSTRUCTIONS = [
  '资料库负责文件解析与正文检索，与 Stash 的人工收纳用途分开。',
  '搜索时先用 library_search；需要连续上下文时用 library_neighbors 或 library_read 扩展。',
  '修改已有文件默认采用局部编辑：先 library_find_in_file 定位必要片段，再 library_patch_file 精确写回；不要为了编辑而顺序读取或输出整个文件。',
  '只有用户明确要求全文检查、整份重写或完整输出时，才扩大到整文件。',
  'Reader progress 存在时，library_search / library_read / library_neighbors 默认不得返回进度之后正文；只有用户明确要求后文、结局、未读部分或全书搜索时，才传 allow_beyond_progress=true。',
  '如果某个文件没有可用 progress，保持原有普通检索，不把 Library 变成不可用状态。',
  '后台为定位/写回而读取完整字节不等于把全文送进模型上下文；工具结果必须保持紧凑。',
  'PDF 的 source_locator / page_start / page_end 与 EPUB href 可用于说明出处。',
  '能确定标签或来源类型时，把它们传给 library_search 先缩小候选范围；需要逐字原文时优先 original_chat，避免摘要 / Skill 抢排名。',
].join('\n')

const activeEmbeddingProfile = async (): Promise<ActiveProfileRow | null> => {
  const { data, error } = await supabase.from('veyr_embedding_profiles')
    .select('id,provider_id,model_id,dimensions,metadata')
    .eq('user_id', USER_ID)
    .eq('active', true)
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return data as ActiveProfileRow | null
}

const createQueryEmbedding = async (query: string, profile: ActiveProfileRow | null) => {
  if (!profile?.provider_id) return { vector: null as number[] | null, error: null as string | null }
  try {
    const provider = await resolveLlmProviderById(supabase, USER_ID, profile.provider_id)
    if (!provider) return { vector: null, error: 'active embedding profile provider unavailable' }
    const vectors = await callProviderEmbeddings(provider, profile.model_id, [query], {
      dimensions: profile.dimensions,
      sendDimensions: profile.metadata?.send_dimensions === true,
    })
    return { vector: vectors[0] ?? null, error: null }
  } catch (error) {
    return { vector: null, error: error instanceof Error ? error.message : String(error) }
  }
}

serveMcp('veyr-library-mcp', (server) => {
  server.registerTool('library_list', {
    title: 'List Veyr Library Files',
    description: '列出资料库文件、解析状态与来源关联。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      limit: z.number().optional().describe('返回数量，默认30，最多100'),
      parse_status: z.enum(['pending', 'parsing', 'ready', 'partial', 'failed', 'unsupported']).optional().describe('可选解析状态过滤'),
      tags: z.array(z.string().min(1)).max(12).optional().describe('可选标签过滤，默认要求同时包含全部标签'),
      source_type: z.string().min(1).optional().describe('可选来源类型过滤，例如 original_chat / user_setting / book'),
    },
  }, async ({ limit, parse_status, tags, source_type }) => {
    try {
      let query = supabase.from('veyr_library_files')
        .select('id,stash_item_id,file_name,mime_type,size_bytes,parse_status,parser,parser_version,page_count,metadata,tags,source_type,updated_at')
        .eq('user_id', USER_ID)
        .order('updated_at', { ascending: false })
        .limit(clampLimit(limit, 30, 100))
      if (parse_status) query = query.eq('parse_status', parse_status)
      if (source_type) query = query.eq('source_type', source_type)
      if (tags?.length) query = query.contains('tags', tags.map((tag) => tag.trim()).filter(Boolean))
      const { data, error } = await query
      if (error) return errorResult(error)
      return jsonResult(data ?? [])
    } catch (error) {
      return errorResult(error)
    }
  })

  server.registerTool('library_tags', {
    title: 'List Veyr Library Tags',
    description: '返回资料库标签与来源类型计数；需要先缩小检索范围时优先调用，避免把整库候选都送进搜索。',
    annotations: { readOnlyHint: true },
    inputSchema: {},
  }, async () => {
    try {
      const { data, error } = await supabase.from('veyr_library_files')
        .select('tags,source_type')
        .eq('user_id', USER_ID)
        .limit(1000)
      if (error) return errorResult(error)
      const tagCounts = new Map<string, number>()
      const sourceCounts = new Map<string, number>()
      for (const row of data ?? []) {
        for (const tag of Array.isArray(row.tags) ? row.tags : []) {
          if (typeof tag === 'string' && tag.trim()) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1)
        }
        if (typeof row.source_type === 'string' && row.source_type) {
          sourceCounts.set(row.source_type, (sourceCounts.get(row.source_type) ?? 0) + 1)
        }
      }
      return jsonResult({
        tags: [...tagCounts.entries()].sort((a, b) => b[1] - a[1]).map(([tag, count]) => ({ tag, count })),
        source_types: [...sourceCounts.entries()].sort((a, b) => b[1] - a[1]).map(([source_type, count]) => ({ source_type, count })),
      })
    } catch (error) {
      return errorResult(error)
    }
  })

  server.registerTool('library_search', {
    title: 'Search Veyr Library',
    description: '搜索资料库正文，可附带命中片段前后的连续上下文。存在 Reader progress 时默认只返回已读范围。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      query: z.string().min(1).describe('搜索问题或关键词'),
      file_id: z.string().uuid().optional().describe('可选：仅搜索一个 Library file UUID'),
      limit: z.number().optional().describe('命中数量，默认8，最多30'),
      neighbors: z.number().min(0).max(4).optional().describe('每个命中附带前后 chunk 数，默认1；0 表示不扩展'),
      semantic: z.boolean().optional().describe('是否尝试向量检索，默认 true'),
      tags: z.array(z.string().min(1)).max(12).optional().describe('可选标签范围；多个标签默认全部命中'),
      tag_match: z.enum(['all', 'any']).optional().describe('多标签匹配方式，默认 all'),
      source_type: z.string().min(1).optional().describe('可选来源类型，例如 original_chat / user_setting / memory_summary / skill_prompt / engineering / book / roleplay'),
      allow_beyond_progress: z.boolean().optional().describe('仅当用户明确要求未读后文、结局或全书搜索时设 true；默认 false'),
    },
  }, async ({ query, file_id, limit, neighbors, semantic, tags, tag_match, source_type, allow_beyond_progress }) => {
    try {
      const cleanQuery = query.trim()
      if (!cleanQuery) return jsonResult({ results: [] })
      const requestedLimit = clampLimit(limit, 8, 30)
      const bypass = allow_beyond_progress === true
      const profile = semantic === false ? null : await activeEmbeddingProfile()
      const embedded = semantic === false
        ? { vector: null as number[] | null, error: null as string | null }
        : await createQueryEmbedding(cleanQuery, profile)
      const cleanTags = (tags ?? []).map((tag) => tag.trim()).filter(Boolean)
      const { data, error } = await supabase.rpc('veyr_library_search_hybrid_scoped', {
        p_query: cleanQuery,
        p_query_embedding: embedded.vector,
        p_profile_id: profile?.id ?? null,
        p_file_id: file_id ?? null,
        p_tags: cleanTags.length ? cleanTags : null,
        p_match_all_tags: tag_match !== 'any',
        p_source_type: source_type ?? null,
        p_limit: bypass ? requestedLimit : 30,
        p_user_id: USER_ID,
      })
      if (error) return errorResult(error)
      const rawHits = (data ?? []) as HybridSearchRow[]
      const progress = bypass
        ? { available: true, byFile: new Map<string, number>() }
        : await readProgressForFiles(rawHits.map((hit) => hit.file_id))
      const hits = rawHits
        .filter((hit) => withinReadingBoundary(hit.file_id, hit.chunk_index, progress, bypass))
        .slice(0, requestedLimit)
      const neighborCount = Math.min(Math.max(neighbors ?? 1, 0), 4)
      const results = await Promise.all(hits.map(async (hit) => {
        if (neighborCount === 0) return { ...hit, neighbors: [] }
        const { data: neighborData, error: neighborError } = await supabase.rpc('veyr_library_chunk_neighbors', {
          p_chunk_id: hit.chunk_id,
          p_before: neighborCount,
          p_after: neighborCount,
          p_user_id: USER_ID,
        })
        const boundedNeighbors = neighborError
          ? []
          : (neighborData ?? []).filter((row) => {
              const candidate = row as { file_id?: unknown; chunk_index?: unknown }
              const rowFileId = typeof candidate.file_id === 'string' ? candidate.file_id : hit.file_id
              const rowChunk = typeof candidate.chunk_index === 'number' ? candidate.chunk_index : hit.chunk_index
              return withinReadingBoundary(rowFileId, rowChunk, progress, bypass)
            })
        return { ...hit, neighbors: boundedNeighbors }
      }))
      return jsonResult({
        retrieval: embedded.vector ? 'hybrid' : 'text_fallback',
        semantic_profile_id: profile?.id ?? null,
        semantic_fallback_reason: embedded.error,
        spoiler_boundary: {
          mode: bypass ? 'explicit_bypass' : progress.available ? 'reader_progress' : 'unavailable_fallback',
          bounded_files: bypass ? [] : [...progress.byFile.entries()].map(([file_id, max_chunk_index]) => ({ file_id, max_chunk_index })),
        },
        results,
      })
    } catch (error) {
      return errorResult(error)
    }
  })

  server.registerTool('library_find_in_file', {
    title: 'Find Small Snippets in a Library File',
    description: '在原始文本文件里定位精确字符串，只返回少量命中附近文本。用于编辑前定位；不会把整份文件送进模型。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      file_id: z.string().uuid().describe('Library file UUID'),
      needle: z.string().min(1).describe('要定位的精确文本；尽量使用足够独特的短片段'),
      max_results: z.number().min(1).max(12).optional().describe('最多返回命中数，默认4'),
      context_chars: z.number().min(80).max(3000).optional().describe('每个命中前后附带字符数，默认480'),
    },
  }, async ({ file_id, needle, max_results, context_chars }) => {
    try {
      const { file, text } = await readEditableText(file_id)
      const take = Math.min(Math.max(Math.floor(max_results ?? 4), 1), 12)
      const context = Math.min(Math.max(Math.floor(context_chars ?? 480), 80), 3000)
      const matches: Array<Record<string, unknown>> = []
      let cursor = 0
      while (matches.length < take && cursor <= text.length - needle.length) {
        const start = text.indexOf(needle, cursor)
        if (start < 0) break
        const end = start + needle.length
        const snippet = compactSnippet(text, start, end, context)
        matches.push({
          start,
          end,
          line: lineNumberAt(text, start),
          snippet_start: snippet.start,
          snippet_end: snippet.end,
          snippet: snippet.text,
        })
        cursor = end
      }
      return jsonResult({
        file_id: file.id,
        file_name: file.file_name,
        version: file.updated_at,
        total_chars: text.length,
        returned_matches: matches.length,
        matches,
      })
    } catch (error) {
      return errorResult(error)
    }
  })

  server.registerTool('library_patch_file', {
    title: 'Patch a Small Part of a Library File',
    description: '对可编辑文本文件做精确局部替换。默认要求旧片段唯一命中；工具只返回紧凑确认，不返回整份新文件。仅在用户要求修改文件时调用。',
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    inputSchema: {
      file_id: z.string().uuid().describe('Library file UUID'),
      old_text: z.string().min(1).describe('当前文件中要替换的精确旧片段；应来自 library_find_in_file 的局部结果'),
      new_text: z.string().describe('替换后的局部文本'),
      expected_occurrences: z.number().int().min(1).max(1000).optional().describe('预期旧片段出现次数，默认1'),
      replace_all: z.boolean().optional().describe('明确需要同时替换全部命中时设为 true；默认 false'),
      expected_version: z.string().optional().describe('可选：library_find_in_file 返回的 version，用于阻止基于旧版本写回'),
    },
  }, async ({ file_id, old_text, new_text, expected_occurrences, replace_all, expected_version }) => {
    let original: Awaited<ReturnType<typeof readEditableText>> | null = null
    let wroteStorage = false
    try {
      original = await readEditableText(file_id)
      const { file, text, contentType } = original
      if (expected_version && expected_version !== file.updated_at) {
        throw new Error('Library file changed after the snippet was read; locate the target again before patching')
      }

      const occurrences = countExactOccurrences(text, old_text)
      const expected = Math.max(1, Math.floor(expected_occurrences ?? 1))
      if (occurrences !== expected) {
        throw new Error(`Patch guard failed: expected ${expected} exact occurrence(s), found ${occurrences}`)
      }
      if (!replace_all && occurrences !== 1) {
        throw new Error('Patch is ambiguous; narrow old_text to one unique occurrence or explicitly request replace_all')
      }

      const firstStart = text.indexOf(old_text)
      const nextText = replace_all
        ? text.split(old_text).join(new_text)
        : text.slice(0, firstStart) + new_text + text.slice(firstStart + old_text.length)
      validateStructuredTextAfterPatch(file, nextText)
      if (nextText === text) {
        return jsonResult({ file_id: file.id, file_name: file.file_name, changed: false, reason: 'replacement produced identical text' })
      }

      const provider = normalizeStorageProvider(file.storage_provider)
      const nextBytes = new TextEncoder().encode(nextText)
      const written = await writeLibraryObject({
        userId: USER_ID,
        key: file.storage_path,
        provider,
        bucket: file.storage_bucket,
        body: nextBytes,
        contentType,
        upsert: true,
      })
      wroteStorage = true
      const head = await headLibraryObject({
        userId: USER_ID,
        key: written.key,
        provider,
        bucket: file.storage_bucket,
      })
      if (!head) throw new Error('Patched Library object disappeared before metadata commit')

      const { data: committed, error: commitError } = await supabase.rpc('veyr_commit_library_text_patch', {
        p_file_id: file.id,
        p_expected_updated_at: file.updated_at,
        p_size_bytes: head.size ?? nextBytes.byteLength,
        p_etag: head.etag,
        p_source_modified_at: head.lastModified,
        p_user_id: USER_ID,
      })
      if (commitError) throw commitError
      const row = Array.isArray(committed) ? committed[0] : committed
      const preview = compactSnippet(nextText, firstStart, firstStart + new_text.length, 240)
      return jsonResult({
        file_id: file.id,
        file_name: file.file_name,
        changed: true,
        replaced_occurrences: replace_all ? occurrences : 1,
        changed_start: firstStart,
        changed_end: firstStart + new_text.length,
        version: row?.updated_at ?? null,
        parse_job_id: row?.parse_job_id ?? null,
        preview: preview.text,
      })
    } catch (error) {
      if (wroteStorage && original) {
        try {
          await writeLibraryObject({
            userId: USER_ID,
            key: original.file.storage_path,
            provider: normalizeStorageProvider(original.file.storage_provider),
            bucket: original.file.storage_bucket,
            body: original.bytes,
            contentType: original.contentType,
            upsert: true,
          })
        } catch (rollbackError) {
          console.error('[Veyr Library] patch rollback failed', rollbackError)
        }
      }
      return errorResult(error)
    }
  })

  server.registerTool('library_toc', {
    title: 'Read Compact Library Table of Contents',
    description: '只返回目录/分段元数据，不返回正文。优先使用真实 chapter/heading；没有可用目录时按页数或 chunk 数自动分段。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      file_id: z.string().uuid().describe('Library file UUID'),
      pages_per_section: z.number().min(5).max(120).optional().describe('无真实目录且有页码时，每段页数；省略则按总页数自适应，目标约24段'),
      chunks_per_section: z.number().min(4).max(100).optional().describe('无真实目录且无页码时，每段 chunk 数；省略则自适应'),
    },
  }, async ({ file_id, pages_per_section, chunks_per_section }) => {
    try {
      const { data: file, error: fileError } = await supabase.from('veyr_library_files')
        .select('id,file_name,mime_type,parse_status,parser,parser_version,page_count,metadata,tags,source_type')
        .eq('user_id', USER_ID).eq('id', file_id).maybeSingle()
      if (fileError) return errorResult(fileError)
      if (!file) return errorResult(new Error('Library file not found'))

      const rows = await readLibraryTocRows(file_id)
      if (!rows.length) return jsonResult({ file, mode: 'empty', section_size: null, size_kind: null, sections: [] })

      const documentSections = buildDocumentToc(rows)
      if (documentSections?.length) {
        return jsonResult({
          file,
          mode: 'document',
          section_size: null,
          size_kind: 'chapter',
          sections: documentSections,
        })
      }

      const detectedPageCount = Math.max(
        Number(file.page_count ?? 0),
        ...rows.map((row) => row.page_end ?? row.page_start ?? 0),
      )
      if (detectedPageCount > 0 && rows.some((row) => row.page_start != null || row.page_end != null)) {
        const fallback = buildPageFallbackToc(rows, detectedPageCount, pages_per_section)
        return jsonResult({
          file,
          mode: 'pages',
          section_size: fallback.size,
          size_kind: 'pages',
          sections: fallback.sections,
        })
      }

      const fallback = buildChunkFallbackToc(rows, chunks_per_section)
      return jsonResult({
        file,
        mode: 'chunks',
        section_size: fallback.size,
        size_kind: 'chunks',
        sections: fallback.sections,
      })
    } catch (error) {
      return errorResult(error)
    }
  })

  server.registerTool('library_read', {
    title: 'Read Veyr Library File',
    description: '读取一个资料库文件的一段连续正文。存在 Reader progress 时默认不越过已读范围。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      file_id: z.string().uuid().describe('Library file UUID'),
      start_chunk: z.number().min(0).optional().describe('起始 chunk_index，默认0'),
      limit: z.number().optional().describe('读取 chunk 数，默认12，最多50'),
      allow_beyond_progress: z.boolean().optional().describe('仅当用户明确要求未读后文、结局或全书内容时设 true；默认 false'),
    },
  }, async ({ file_id, start_chunk, limit, allow_beyond_progress }) => {
    try {
      const start = Math.max(0, Math.floor(start_chunk ?? 0))
      const take = clampLimit(limit, 12, 50)
      const bypass = allow_beyond_progress === true
      const [{ data: file, error: fileError }, progress] = await Promise.all([
        supabase.from('veyr_library_files')
          .select('id,file_name,mime_type,parse_status,parser,parser_version,page_count,metadata,tags,source_type')
          .eq('user_id', USER_ID).eq('id', file_id).maybeSingle(),
        bypass
          ? Promise.resolve({ available: true, byFile: new Map<string, number>() })
          : readProgressForFiles([file_id]),
      ])
      if (fileError) return errorResult(fileError)
      if (!file) return errorResult(new Error('Library file not found'))

      const maxReadable = bypass ? undefined : progress.byFile.get(file_id)
      if (typeof maxReadable === 'number' && start > maxReadable) {
        return jsonResult({
          file,
          chunks: [],
          next_chunk: null,
          spoiler_boundary: { mode: 'reader_progress', max_chunk_index: maxReadable, blocked: true },
        })
      }

      let chunkQuery = supabase.from('veyr_library_chunks')
        .select('id,chunk_index,content,heading,chapter,page_start,page_end,start_offset,end_offset,source_locator')
        .eq('user_id', USER_ID).eq('file_id', file_id)
        .gte('chunk_index', start)
        .order('chunk_index', { ascending: true })
        .limit(take)
      if (typeof maxReadable === 'number') chunkQuery = chunkQuery.lte('chunk_index', maxReadable)
      const { data: chunks, error: chunksError } = await chunkQuery
      if (chunksError) return errorResult(chunksError)
      const rows = chunks ?? []
      const nextCandidate = rows.length < take ? null : start + rows.length
      const nextChunk = typeof maxReadable === 'number' && nextCandidate !== null && nextCandidate > maxReadable
        ? null
        : nextCandidate
      return jsonResult({
        file,
        chunks: rows,
        next_chunk: nextChunk,
        spoiler_boundary: {
          mode: bypass ? 'explicit_bypass' : progress.available ? 'reader_progress' : 'unavailable_fallback',
          max_chunk_index: maxReadable ?? null,
          blocked: false,
        },
      })
    } catch (error) {
      return errorResult(error)
    }
  })

  server.registerTool('library_neighbors', {
    title: 'Read Neighboring Library Chunks',
    description: '读取命中片段前后的连续上下文；存在 Reader progress 时默认不越过已读范围。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      chunk_id: z.string().uuid().describe('命中 chunk UUID'),
      before: z.number().min(0).max(8).optional().describe('向前读取数量，默认2'),
      after: z.number().min(0).max(8).optional().describe('向后读取数量，默认2'),
      allow_beyond_progress: z.boolean().optional().describe('仅当用户明确要求未读后文、结局或全书内容时设 true；默认 false'),
    },
  }, async ({ chunk_id, before, after, allow_beyond_progress }) => {
    try {
      const bypass = allow_beyond_progress === true
      const { data: anchor, error: anchorError } = await supabase.from('veyr_library_chunks')
        .select('file_id,chunk_index')
        .eq('user_id', USER_ID)
        .eq('id', chunk_id)
        .maybeSingle()
      if (anchorError) return errorResult(anchorError)
      if (!anchor) return errorResult(new Error('Library chunk not found'))
      const progress = bypass
        ? { available: true, byFile: new Map<string, number>() }
        : await readProgressForFiles([String(anchor.file_id)])
      const maxReadable = bypass ? undefined : progress.byFile.get(String(anchor.file_id))
      if (typeof maxReadable === 'number' && Number(anchor.chunk_index) > maxReadable) {
        return jsonResult([])
      }

      const { data, error } = await supabase.rpc('veyr_library_chunk_neighbors', {
        p_chunk_id: chunk_id,
        p_before: Math.min(Math.max(before ?? 2, 0), 8),
        p_after: Math.min(Math.max(after ?? 2, 0), 8),
        p_user_id: USER_ID,
      })
      if (error) return errorResult(error)
      const rows = (data ?? []).filter((row) => {
        if (typeof maxReadable !== 'number') return true
        const candidate = row as { chunk_index?: unknown }
        return typeof candidate.chunk_index !== 'number' || candidate.chunk_index <= maxReadable
      })
      return jsonResult(rows)
    } catch (error) {
      return errorResult(error)
    }
  })

  server.registerTool('library_reader_progress_mark', {
    title: 'Mark Library Reader Progress',
    description: 'Reader UI internal progress sync. Keep hidden from ordinary model tool discovery.',
    annotations: { readOnlyHint: false, idempotentHint: true },
    inputSchema: {
      file_id: z.string().uuid().describe('Library file UUID'),
      max_chunk_index: z.number().int().min(0).describe('Highest chunk already displayed to the user'),
    },
  }, async ({ file_id, max_chunk_index }) => {
    try {
      const { data, error } = await supabase.rpc('veyr_library_mark_reading_progress', {
        p_file_id: file_id,
        p_max_chunk_index: Math.max(0, Math.floor(max_chunk_index)),
        p_user_id: USER_ID,
      })
      if (error) return errorResult(error)
      return jsonResult({ file_id, max_chunk_index: Number(data ?? 0) })
    } catch (error) {
      return errorResult(error)
    }
  })
}, { serverName: 'veyr-library', instructions: LIBRARY_MCP_INSTRUCTIONS })
