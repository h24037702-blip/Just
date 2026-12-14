import type { McpToolCallResult } from '../lib/mcpTools'
import { supabase } from '../supabase/client'

export type MemorySearchItem = {
  memory_id: string
  content: string
  status: 'confirmed' | 'pending'
  source: string
  group_id: string | null
  group_title: string | null
  group_summary: string | null
  seen_before: boolean
  lexical_score: number
  vector_score: number
  hybrid_score: number
  retrieval_mode: string
}

type MemorySearchResponse = {
  query?: unknown
  requested_group_id?: unknown
  retrieval_mode?: unknown
  items?: unknown
  error?: unknown
}

const parseArguments = (argumentsText: string) => {
  try {
    const value = argumentsText.trim()
      ? JSON.parse(argumentsText) as Record<string, unknown>
      : {}
    const query = typeof value.query === 'string' ? value.query.trim() : ''
    const groupId = typeof value.group_id === 'string' && value.group_id.trim()
      ? value.group_id.trim()
      : null
    const limit = typeof value.limit === 'number' && Number.isFinite(value.limit)
      ? Math.min(8, Math.max(1, Math.trunc(value.limit)))
      : 5
    return { query, groupId, limit, error: null as string | null }
  } catch (error) {
    return {
      query: '',
      groupId: null,
      limit: 5,
      error: `search_memory 参数 JSON 解析失败：${error instanceof Error ? error.message : String(error)}`,
    }
  }
}

const normalizeItems = (value: unknown): MemorySearchItem[] => {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return []
    const row = item as Record<string, unknown>
    if (typeof row.memory_id !== 'string' || typeof row.content !== 'string') return []
    return [{
      memory_id: row.memory_id,
      content: row.content,
      status: row.status === 'pending' ? 'pending' as const : 'confirmed' as const,
      source: typeof row.source === 'string' ? row.source : '',
      group_id: typeof row.group_id === 'string' ? row.group_id : null,
      group_title: typeof row.group_title === 'string' ? row.group_title : null,
      group_summary: typeof row.group_summary === 'string' ? row.group_summary : null,
      seen_before: row.seen_before === true,
      lexical_score: typeof row.lexical_score === 'number' ? row.lexical_score : 0,
      vector_score: typeof row.vector_score === 'number' ? row.vector_score : 0,
      hybrid_score: typeof row.hybrid_score === 'number' ? row.hybrid_score : 0,
      retrieval_mode: typeof row.retrieval_mode === 'string' ? row.retrieval_mode : 'text',
    }]
  })
}

export const searchMemoryItems = async (
  query: string,
  {
    groupId = null,
    limit = 8,
    seenMemoryIds = [],
    signal,
  }: {
    groupId?: string | null
    limit?: number
    seenMemoryIds?: Iterable<string>
    signal?: AbortSignal
  } = {},
): Promise<MemorySearchItem[]> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  const trimmed = query.trim()
  if (!trimmed) return []
  const { data: sessionData } = await supabase.auth.getSession()
  const accessToken = sessionData.session?.access_token
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
  const baseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined
  if (!accessToken || !anonKey || !baseUrl) {
    throw new Error('登录状态异常或 Supabase 环境变量未配置')
  }

  const response = await fetch(`${baseUrl}/functions/v1/memory-search`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      apikey: anonKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      query: trimmed,
      group_id: groupId,
      limit: Math.min(8, Math.max(1, Math.trunc(limit))),
      seen_memory_ids: [...seenMemoryIds],
    }),
    signal,
  })
  const payload = await response.json().catch(() => null) as MemorySearchResponse | null
  if (!response.ok) {
    const message = typeof payload?.error === 'string'
      ? payload.error
      : `Memory 搜索失败（HTTP ${response.status}）`
    throw new Error(message)
  }
  return normalizeItems(payload?.items)
}

export const callMemorySearchTool = async (
  argumentsText: string,
  seenMemoryIds: Set<string>,
  signal?: AbortSignal,
): Promise<{ result: McpToolCallResult; memoryIds: string[] }> => {
  const args = parseArguments(argumentsText)
  if (args.error) return { result: { ok: false, text: args.error }, memoryIds: [] }
  if (!args.query) {
    return {
      result: { ok: false, text: 'search_memory 需要非空 query。' },
      memoryIds: [],
    }
  }
  if (!supabase) {
    return {
      result: { ok: false, text: 'Supabase 客户端未配置。' },
      memoryIds: [],
    }
  }

  const { data: sessionData } = await supabase.auth.getSession()
  const accessToken = sessionData.session?.access_token
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
  const baseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined
  if (!accessToken || !anonKey || !baseUrl) {
    return {
      result: { ok: false, text: '登录状态异常或 Supabase 环境变量未配置。' },
      memoryIds: [],
    }
  }

  try {
    const response = await fetch(`${baseUrl}/functions/v1/memory-search`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        apikey: anonKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query: args.query,
        group_id: args.groupId,
        limit: args.limit,
        seen_memory_ids: [...seenMemoryIds],
      }),
      signal,
    })
    const payload = await response.json().catch(() => null) as MemorySearchResponse | null
    if (!response.ok) {
      const message = typeof payload?.error === 'string' ? payload.error : `Memory 搜索失败（HTTP ${response.status}）`
      return { result: { ok: false, text: message }, memoryIds: [] }
    }

    const items = normalizeItems(payload?.items)
    const memoryIds = items.map((item) => item.memory_id)
    const compact = items.map((item) => ({
      memory_id: item.memory_id,
      status: item.status,
      group_id: item.group_id,
      group_title: item.group_title,
      seen_before: item.seen_before,
      content: item.content,
    }))
    return {
      result: {
        ok: true,
        text: JSON.stringify({
          query: args.query,
          requested_group_id: args.groupId,
          items: compact,
          instruction: items.length > 0
            ? '这些是长期 Memory 的实际召回结果。group_id 相同表示同一条记忆线；需要继续深挖时可再次调用 search_memory 并沿用该 group_id。'
            : '当前没有找到可返回的 Memory。',
        }),
      },
      memoryIds,
    }
  } catch (error) {
    if (signal?.aborted) throw error
    return {
      result: {
        ok: false,
        text: `Memory 搜索失败：${error instanceof Error ? error.message : String(error)}`,
      },
      memoryIds: [],
    }
  }
}
