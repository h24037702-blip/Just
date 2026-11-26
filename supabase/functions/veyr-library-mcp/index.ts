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
}

const LIBRARY_MCP_INSTRUCTIONS = [
  'Veyr Library 是机器文件 / 解析 / 索引层，与人类收纳层 Stash 分离。',
  '搜索时先用 library_search；命中后如果需要连续上下文，用 library_neighbors 或 library_read 扩展，不要把单个孤立 chunk 当成完整章节。',
  'library_search 会在可用时使用 hybrid FTS + substring/trigram + vector；向量不可用会自动退回文本检索。',
  'PDF source_locator / page_start / page_end 与 EPUB href 可用于向用户说明出处。',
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
    description: '列出机器资料库文件、解析状态与来源关联。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      limit: z.number().optional().describe('返回数量，默认30，最多100'),
      parse_status: z.enum(['pending', 'parsing', 'ready', 'partial', 'failed', 'unsupported']).optional().describe('可选解析状态过滤'),
    },
  }, async ({ limit, parse_status }) => {
    try {
      let query = supabase.from('veyr_library_files')
        .select('id,stash_item_id,file_name,mime_type,size_bytes,parse_status,parser,parser_version,page_count,metadata,updated_at')
        .eq('user_id', USER_ID)
        .order('updated_at', { ascending: false })
        .limit(clampLimit(limit, 30, 100))
      if (parse_status) query = query.eq('parse_status', parse_status)
      const { data, error } = await query
      if (error) return errorResult(error)
      return jsonResult(data ?? [])
    } catch (error) {
      return errorResult(error)
    }
  })

  server.registerTool('library_search', {
    title: 'Search Veyr Library',
    description: '在资料库中搜索正文；优先 hybrid 文本+向量，Embedding 不可用时自动回退文本。可附带命中块前后邻居。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      query: z.string().min(1).describe('搜索问题或关键词'),
      file_id: z.string().uuid().optional().describe('可选：仅搜索一个 Library file UUID'),
      limit: z.number().optional().describe('命中数量，默认8，最多30'),
      neighbors: z.number().min(0).max(4).optional().describe('每个命中附带前后 chunk 数，默认1；0 表示不扩展'),
      semantic: z.boolean().optional().describe('是否尝试向量检索，默认 true'),
    },
  }, async ({ query, file_id, limit, neighbors, semantic }) => {
    try {
      const cleanQuery = query.trim()
      if (!cleanQuery) return jsonResult({ results: [] })
      const profile = semantic === false ? null : await activeEmbeddingProfile()
      const embedded = semantic === false
        ? { vector: null as number[] | null, error: null as string | null }
        : await createQueryEmbedding(cleanQuery, profile)
      const { data, error } = await supabase.rpc('veyr_library_search_hybrid', {
        p_query: cleanQuery,
        p_query_embedding: embedded.vector,
        p_profile_id: profile?.id ?? null,
        p_file_id: file_id ?? null,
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
    description: '按 chunk 顺序读取一个资料库文件的一段连续正文。',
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
          .select('id,file_name,mime_type,parse_status,parser,parser_version,page_count,metadata')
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
    description: '读取一个命中 chunk 的前后连续上下文，避免只看孤立碎片。',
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
