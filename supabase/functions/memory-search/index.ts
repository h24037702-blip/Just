import { serve } from 'https://deno.land/std@0.208.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { isAllowedBrowserOrigin, PRIMARY_BROWSER_ORIGIN } from '../_shared/cors.ts'
import { callProviderEmbeddings } from '../_shared/embedding-provider.ts'
import { resolveLlmProviderById } from '../_shared/llm-provider.ts'
import { getSupabaseAdminKey, isApprovedSupabaseSecretKey } from '../_shared/supabase_secret.ts'

type SearchPayload = {
  query?: string
  group_id?: string | null
  limit?: number
  seen_memory_ids?: string[]
}

type EmbeddingProfileRow = {
  id: string
  provider_id: string | null
  model_id: string
  dimensions: number | null
  metadata: Record<string, unknown> | null
}

type MemorySearchRow = {
  memory_id: string
  content: string
  source: string
  status: 'confirmed' | 'pending'
  created_at: string
  updated_at: string
  lexical_rank?: number | null
  vector_rank?: number | null
  lexical_score?: number | null
  vector_score?: number | null
  hybrid_score?: number | null
  retrieval_mode?: string | null
}

const corsHeaders = {
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-veyr-worker-generation-id, x-veyr-worker-claim-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin',
}

const json = (origin: string | null, body: unknown, status = 200) => new Response(
  JSON.stringify(body),
  {
    status,
    headers: {
      ...corsHeaders,
      'Access-Control-Allow-Origin': origin && isAllowedBrowserOrigin(origin)
        ? origin
        : PRIMARY_BROWSER_ORIGIN,
      'Content-Type': 'application/json',
    },
  },
)

const clampLimit = (value: unknown) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 5
  return Math.min(8, Math.max(1, Math.trunc(value)))
}

const buildMemorySearchClient = (
  url: string,
  apikey: string,
  authorization: string,
) => createClient(url, apikey, {
  global: { headers: { apikey, Authorization: authorization } },
})

type MemorySearchClient = ReturnType<typeof buildMemorySearchClient>

const activeEmbeddingProfile = async (
  client: MemorySearchClient,
  userId: string,
): Promise<EmbeddingProfileRow | null> => {
  const { data, error } = await client
    .from('veyr_embedding_profiles')
    .select('id,provider_id,model_id,dimensions,metadata')
    .eq('user_id', userId)
    .eq('active', true)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error || !data) return null
  return data as EmbeddingProfileRow
}

const createQueryEmbedding = async (
  client: MemorySearchClient,
  userId: string,
  query: string,
  profile: EmbeddingProfileRow | null,
) => {
  if (!profile?.provider_id) return null as number[] | null
  try {
    const provider = await resolveLlmProviderById(client, userId, profile.provider_id)
    if (!provider) return null
    const rows = await callProviderEmbeddings(provider, profile.model_id, [query], {
      dimensions: profile.dimensions,
      sendDimensions: profile.metadata?.send_dimensions === true,
    })
    return rows[0] ?? null
  } catch (error) {
    console.warn('[memory-search] embedding unavailable; using text retrieval', {
      error: error instanceof Error ? error.message : String(error),
    })
    return null
  }
}

const searchStatus = async (
  client: MemorySearchClient,
  userId: string,
  query: string,
  groupId: string | null,
  status: 'confirmed' | 'pending',
  limit: number,
  profile: EmbeddingProfileRow | null,
  queryEmbedding: number[] | null,
): Promise<MemorySearchRow[]> => {
  const rpc = groupId ? 'veyr_memory_search_group_hybrid' : 'veyr_memory_search_hybrid'
  const args = groupId
    ? {
        p_query: query,
        p_group_id: groupId,
        p_query_embedding: status === 'confirmed' ? queryEmbedding : null,
        p_profile_id: status === 'confirmed' ? profile?.id ?? null : null,
        p_status: status,
        p_limit: limit,
        p_user_id: userId,
      }
    : {
        p_query: query,
        p_query_embedding: status === 'confirmed' ? queryEmbedding : null,
        p_profile_id: status === 'confirmed' ? profile?.id ?? null : null,
        p_status: status,
        p_limit: limit,
        p_user_id: userId,
      }
  const { data, error } = await client.rpc(rpc, args)
  if (error) {
    console.warn('[memory-search] hybrid search failed', { rpc, status, error: error.message })
    return []
  }
  return (data ?? []) as MemorySearchRow[]
}

const bestEffort = async (
  client: MemorySearchClient,
  userId: string,
  query: string,
  groupId: string | null,
  status: 'confirmed' | 'pending',
): Promise<MemorySearchRow[]> => {
  const { data, error } = await client.rpc('veyr_memory_best_effort_text', {
    p_query: query,
    p_status: status,
    p_group_id: groupId,
    p_limit: 1,
    p_user_id: userId,
  })
  if (error) return []
  return ((data ?? []) as Array<Record<string, unknown>>)
    .map((row): MemorySearchRow => ({
      memory_id: String(row.memory_id ?? ''),
      content: String(row.content ?? ''),
      source: String(row.source ?? ''),
      status: row.status === 'pending' ? 'pending' : 'confirmed',
      created_at: String(row.created_at ?? ''),
      updated_at: String(row.updated_at ?? ''),
      lexical_score: typeof row.lexical_score === 'number' ? row.lexical_score : 0,
      vector_score: 0,
      hybrid_score: 0,
      retrieval_mode: 'best_effort_text',
    }))
    .filter((row) => Boolean(row.memory_id && row.content))
}

const rowStrength = (row: MemorySearchRow) => Math.max(
  Number(row.lexical_score ?? 0),
  Number(row.vector_score ?? 0),
  Number(row.hybrid_score ?? 0),
)

serve(async (req) => {
  const origin = req.headers.get('origin')
  if (origin && !isAllowedBrowserOrigin(origin)) return json(origin, { error: '来源不允许' }, 403)
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: {
    ...corsHeaders,
    'Access-Control-Allow-Origin': origin ?? PRIMARY_BROWSER_ORIGIN,
  } })
  if (req.method !== 'POST') return json(origin, { error: '只支持 POST' }, 405)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const apikey = req.headers.get('apikey')
  const authorization = req.headers.get('authorization')
  if (!supabaseUrl || !apikey || !authorization) return json(origin, { error: '缺少身份令牌' }, 401)

  const workerGenerationId = req.headers.get('x-veyr-worker-generation-id')?.trim() ?? ''
  const workerClaimToken = req.headers.get('x-veyr-worker-claim-token')?.trim() ?? ''
  const internalWorker = isApprovedSupabaseSecretKey(apikey) && Boolean(workerGenerationId && workerClaimToken)

  let client: MemorySearchClient
  let userId: string
  if (internalWorker) {
    client = createClient(supabaseUrl, getSupabaseAdminKey()) as MemorySearchClient
    const { data: generation, error: generationError } = await client
      .from('veyr_chat_generations')
      .select('user_id')
      .eq('id', workerGenerationId)
      .eq('worker_claim_token', workerClaimToken)
      .eq('worker_state', 'running')
      .eq('background_mode', 'detached')
      .maybeSingle()
    if (generationError || !generation) return json(origin, { error: '后台任务 claim 无效或已过期' }, 403)
    userId = generation.user_id
  } else {
    client = buildMemorySearchClient(supabaseUrl, apikey, authorization)
    const { data: auth, error: authError } = await client.auth.getUser()
    if (authError || !auth.user) return json(origin, { error: '身份令牌无效' }, 401)
    userId = auth.user.id
  }

  const payload = await req.json().catch(() => null) as SearchPayload | null
  const query = payload?.query?.trim() ?? ''
  if (!query) return json(origin, { error: 'query 不能为空' }, 400)
  const groupId = typeof payload?.group_id === 'string' && payload.group_id.trim()
    ? payload.group_id.trim()
    : null
  const limit = clampLimit(payload?.limit)
  const seen = new Set((payload?.seen_memory_ids ?? []).filter((id) => typeof id === 'string' && id.trim()))

  const profile = await activeEmbeddingProfile(client, userId)
  const queryEmbedding = await createQueryEmbedding(client, userId, query, profile)

  const searchLimit = Math.min(16, Math.max(limit * 2, 6))
  const [confirmed, pending] = await Promise.all([
    searchStatus(client, userId, query, groupId, 'confirmed', searchLimit, profile, queryEmbedding),
    searchStatus(client, userId, query, groupId, 'pending', Math.min(6, searchLimit), null, null),
  ])

  let combined = [...confirmed, ...pending]
  if (combined.length === 0) {
    const confirmedFallback = await bestEffort(client, userId, query, groupId, 'confirmed')
    combined = confirmedFallback.length > 0
      ? confirmedFallback
      : await bestEffort(client, userId, query, groupId, 'pending')
  }

  const byId = new Map<string, MemorySearchRow>()
  for (const row of combined) {
    const existing = byId.get(row.memory_id)
    if (!existing || rowStrength(row) > rowStrength(existing)) byId.set(row.memory_id, row)
  }
  const ranked = [...byId.values()].sort((left, right) =>
    rowStrength(right) - rowStrength(left)
    || (right.status === 'confirmed' ? 1 : 0) - (left.status === 'confirmed' ? 1 : 0)
    || right.updated_at.localeCompare(left.updated_at),
  )

  // Soft seen: retain the strongest overall anchor even when it was already supplied,
  // then prefer unseen evidence for the remaining slots.
  const selected: MemorySearchRow[] = []
  const anchor = ranked[0]
  if (anchor) selected.push(anchor)
  for (const row of ranked) {
    if (selected.length >= limit) break
    if (row.memory_id === anchor?.memory_id || seen.has(row.memory_id)) continue
    selected.push(row)
  }
  for (const row of ranked) {
    if (selected.length >= limit) break
    if (selected.some((item) => item.memory_id === row.memory_id)) continue
    selected.push(row)
  }

  const ids = selected.map((row) => row.memory_id)
  const { data: assignments } = ids.length > 0
    ? await client
        .from('veyr_memory_group_assignments')
        .select('memory_id,group_id')
        .eq('user_id', userId)
        .in('memory_id', ids)
    : { data: [] }
  const assignmentById = new Map(
    ((assignments ?? []) as Array<{ memory_id: string; group_id: string | null }>)
      .map((row) => [row.memory_id, row.group_id] as const),
  )
  const groupIds = [...new Set(
    [...assignmentById.values()].filter((id): id is string => Boolean(id)),
  )]
  const { data: groups } = groupIds.length > 0
    ? await client
        .from('veyr_memory_groups')
        .select('id,title,summary')
        .eq('user_id', userId)
        .eq('is_deleted', false)
        .in('id', groupIds)
    : { data: [] }
  const groupById = new Map(
    ((groups ?? []) as Array<{ id: string; title: string; summary: string }>)
      .map((row) => [row.id, row] as const),
  )

  return json(origin, {
    query,
    requested_group_id: groupId,
    retrieval_mode: queryEmbedding ? 'hybrid' : 'text',
    items: selected.map((row) => {
      const itemGroupId = assignmentById.get(row.memory_id) ?? null
      const group = itemGroupId ? groupById.get(itemGroupId) ?? null : null
      return {
        memory_id: row.memory_id,
        content: row.content,
        status: row.status,
        source: row.source,
        group_id: itemGroupId,
        group_title: group?.title ?? null,
        group_summary: group?.summary ?? null,
        seen_before: seen.has(row.memory_id),
        lexical_score: Number(row.lexical_score ?? 0),
        vector_score: Number(row.vector_score ?? 0),
        hybrid_score: Number(row.hybrid_score ?? 0),
        retrieval_mode: row.retrieval_mode ?? 'text',
      }
    }),
  })
})
