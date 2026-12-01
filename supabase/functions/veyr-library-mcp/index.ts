import { z } from 'npm:zod@^4.1.13'
import { clampLimit, errorResult, jsonResult, serveMcp, supabase, USER_ID } from '../_shared/mcp_common.ts'
import { resolveLlmProviderById } from '../_shared/llm-provider.ts'
import { callProviderEmbeddings } from '../_shared/embedding-provider.ts'

type ActiveProfileRow = {
  id: string
  provider_id: string | null
  model_id: string
  dimensions: number | null
  metadata: Record<string, unknown> | null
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

const LIBRARY_MCP_INSTRUCTIONS = [
  '资料库负责文件解析与正文检索，与 Stash 的人工收纳用途分开。',
  '搜索时先用 library_search；需要连续上下文时用 library_neighbors 或 library_read 扩展。',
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
    description: '搜索资料库正文，可附带命中片段前后的连续上下文。',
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
    },
  }, async ({ query, file_id, limit, neighbors, semantic, tags, tag_match, source_type }) => {
    try {
      const cleanQuery = query.trim()
      if (!cleanQuery) return jsonResult({ results: [] })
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
        p_limit: clampLimit(limit, 8, 30),
        p_user_id: USER_ID,
      })
      if (error) return errorResult(error)
      const hits = (data ?? []) as HybridSearchRow[]
      const neighborCount = Math.min(Math.max(neighbors ?? 1, 0), 4)
      const results = await Promise.all(hits.map(async (hit) => {
        if (neighborCount === 0) return { ...hit, neighbors: [] }
        const { data: neighborData, error: neighborError } = await supabase.rpc('veyr_library_chunk_neighbors', {
          p_chunk_id: hit.chunk_id,
          p_before: neighborCount,
          p_after: neighborCount,
          p_user_id: USER_ID,
        })
        return {
          ...hit,
          neighbors: neighborError ? [] : (neighborData ?? []),
        }
      }))
      return jsonResult({
        retrieval: embedded.vector ? 'hybrid' : 'text_fallback',
        semantic_profile_id: profile?.id ?? null,
        semantic_fallback_reason: embedded.error,
        results,
      })
    } catch (error) {
      return errorResult(error)
    }
  })

  server.registerTool('library_read', {
    title: 'Read Veyr Library File',
    description: '读取一个资料库文件的一段连续正文。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      file_id: z.string().uuid().describe('Library file UUID'),
      start_chunk: z.number().min(0).optional().describe('起始 chunk_index，默认0'),
      limit: z.number().optional().describe('读取 chunk 数，默认12，最多50'),
    },
  }, async ({ file_id, start_chunk, limit }) => {
    try {
      const start = Math.max(0, Math.floor(start_chunk ?? 0))
      const take = clampLimit(limit, 12, 50)
      const [{ data: file, error: fileError }, { data: chunks, error: chunksError }] = await Promise.all([
        supabase.from('veyr_library_files')
          .select('id,file_name,mime_type,parse_status,parser,parser_version,page_count,metadata,tags,source_type')
          .eq('user_id', USER_ID).eq('id', file_id).maybeSingle(),
        supabase.from('veyr_library_chunks')
          .select('id,chunk_index,content,heading,chapter,page_start,page_end,start_offset,end_offset,source_locator')
          .eq('user_id', USER_ID).eq('file_id', file_id)
          .gte('chunk_index', start).order('chunk_index', { ascending: true }).limit(take),
      ])
      if (fileError) return errorResult(fileError)
      if (!file) return errorResult(new Error('Library file not found'))
      if (chunksError) return errorResult(chunksError)
      return jsonResult({ file, chunks: chunks ?? [], next_chunk: (chunks?.length ?? 0) < take ? null : start + (chunks?.length ?? 0) })
    } catch (error) {
      return errorResult(error)
    }
  })

  server.registerTool('library_neighbors', {
    title: 'Read Neighboring Library Chunks',
    description: '读取命中片段前后的连续上下文。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      chunk_id: z.string().uuid().describe('命中 chunk UUID'),
      before: z.number().min(0).max(8).optional().describe('向前读取数量，默认2'),
      after: z.number().min(0).max(8).optional().describe('向后读取数量，默认2'),
    },
  }, async ({ chunk_id, before, after }) => {
    try {
      const { data, error } = await supabase.rpc('veyr_library_chunk_neighbors', {
        p_chunk_id: chunk_id,
        p_before: Math.min(Math.max(before ?? 2, 0), 8),
        p_after: Math.min(Math.max(after ?? 2, 0), 8),
        p_user_id: USER_ID,
      })
      if (error) return errorResult(error)
      return jsonResult(data ?? [])
    } catch (error) {
      return errorResult(error)
    }
  })
}, { serverName: 'veyr-library', instructions: LIBRARY_MCP_INSTRUCTIONS })
