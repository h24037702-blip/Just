import { serve } from 'https://deno.land/std@0.208.0/http/server.ts'
import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { isAllowedBrowserOrigin, PRIMARY_BROWSER_ORIGIN } from '../_shared/cors.ts'
import {
  resolveActiveLlmProvider,
  resolveLlmProviderById,
  type RuntimeLlmProvider,
} from '../_shared/llm-provider.ts'
import { callProviderEmbeddings } from '../_shared/embedding-provider.ts'

const DEFAULT_BATCH_SIZE = 24
const MAX_BATCH_SIZE = 64
const encoder = new TextEncoder()

const corsBase = {
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin',
}

const withCors = (request: Request, response: Response): Response => {
  const headers = new Headers(response.headers)
  const origin = request.headers.get('origin')
  headers.set('Access-Control-Allow-Origin', origin && isAllowedBrowserOrigin(origin) ? origin : PRIMARY_BROWSER_ORIGIN)
  for (const [key, value] of Object.entries(corsBase)) headers.set(key, value)
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

const json = (payload: unknown, status = 200) => new Response(JSON.stringify(payload), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', ...corsBase },
})

const sha256Hex = async (value: string) => {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/* eslint-disable @typescript-eslint/no-explicit-any */
// Local schema generics are erased only at the SDK-version boundary.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type UserClient = SupabaseClient<any, 'public', any>
/* eslint-enable @typescript-eslint/no-explicit-any */
type EmbeddingJobRow = {
  id: string
  user_id: string
  profile_id: string
  source_type: 'memory' | 'memory_all' | 'library_file' | 'library_all' | 'profile_rebuild'
  source_id: string | null
  status: string
  total_items: number
  completed_items: number
  failed_items: number
  retry_count: number
  cursor: Record<string, unknown> | null
  metadata: Record<string, unknown> | null
  started_at: string | null
  updated_at: string
}

type EmbeddingProfileRow = {
  id: string
  user_id: string
  provider_id: string | null
  name: string
  model_id: string
  dimensions: number | null
  status: string
  metadata: Record<string, unknown> | null
}

type LibraryChunkRow = { id: string; content: string; content_hash: string }
type MemoryRow = { id: string; content: string }
type WorkItem = { id: string; content: string; contentHash: string }

const resolveProvider = async (
  client: UserClient,
  userId: string,
  profile: EmbeddingProfileRow,
): Promise<RuntimeLlmProvider> => {
  const provider = profile.provider_id
    ? await resolveLlmProviderById(client, userId, profile.provider_id)
    : await resolveActiveLlmProvider(client, userId)
  if (!provider) throw new Error('Embedding Profile 没有可用 Provider。请在设置中选择 Provider，并确认对应 Secret 已配置。')
  if (!provider.apiKey) throw new Error(`Provider ${provider.displayName} 的 API Key 未配置。`)
  return provider
}


const fetchExistingHashes = async (args: {
  client: UserClient
  userId: string
  profileId: string
  kind: 'library' | 'memory'
  ids: string[]
}) => {
  const { client, userId, profileId, kind, ids } = args
  if (!ids.length) return new Map<string, string>()
  const table = kind === 'library' ? 'veyr_library_chunk_embeddings' : 'veyr_memory_embeddings'
  const idColumn = kind === 'library' ? 'chunk_id' : 'memory_id'
  const { data, error } = await client
    .from(table)
    .select(`${idColumn},content_hash`)
    .eq('user_id', userId)
    .eq('profile_id', profileId)
    .in(idColumn, ids)
  if (error) throw error
  const result = new Map<string, string>()
  for (const row of (data ?? []) as Array<Record<string, unknown>>) {
    const id = typeof row[idColumn] === 'string' ? row[idColumn] as string : ''
    const hash = typeof row.content_hash === 'string' ? row.content_hash : ''
    if (id) result.set(id, hash)
  }
  return result
}

const fetchLibraryBatch = async (args: {
  client: UserClient
  userId: string
  sourceId: string | null
  lastId: string | null
  limit: number
}): Promise<WorkItem[]> => {
  let query = args.client
    .from('veyr_library_chunks')
    .select('id,content,content_hash')
    .eq('user_id', args.userId)
    .order('id', { ascending: true })
    .limit(args.limit)
  if (args.sourceId) query = query.eq('file_id', args.sourceId)
  if (args.lastId) query = query.gt('id', args.lastId)
  const { data, error } = await query
  if (error) throw error
  return ((data ?? []) as LibraryChunkRow[]).map((row) => ({ id: row.id, content: row.content, contentHash: row.content_hash }))
}

const fetchMemoryBatch = async (args: {
  client: UserClient
  userId: string
  sourceId: string | null
  lastId: string | null
  limit: number
}): Promise<WorkItem[]> => {
  let query = args.client
    .from('memory_entries')
    .select('id,content')
    .eq('user_id', args.userId)
    .eq('status', 'confirmed')
    .eq('is_deleted', false)
    .is('valid_until', null)
    .order('id', { ascending: true })
    .limit(args.limit)
  if (args.sourceId) query = query.eq('id', args.sourceId)
  if (args.lastId) query = query.gt('id', args.lastId)
  const { data, error } = await query
  if (error) throw error
  return await Promise.all(((data ?? []) as MemoryRow[]).map(async (row) => ({
    id: row.id,
    content: row.content,
    contentHash: await sha256Hex(row.content),
  })))
}

const writeVectors = async (args: {
  client: UserClient
  userId: string
  profileId: string
  kind: 'library' | 'memory'
  items: WorkItem[]
  vectors: number[][]
}) => {
  if (!args.items.length) return
  const rows = args.items.map((item, index) => args.kind === 'library'
    ? {
        user_id: args.userId,
        chunk_id: item.id,
        profile_id: args.profileId,
        content_hash: item.contentHash,
        embedding: args.vectors[index],
      }
    : {
        user_id: args.userId,
        memory_id: item.id,
        profile_id: args.profileId,
        content_hash: item.contentHash,
        embedding: args.vectors[index],
      })
  const table = args.kind === 'library' ? 'veyr_library_chunk_embeddings' : 'veyr_memory_embeddings'
  const conflict = args.kind === 'library'
    ? 'user_id,chunk_id,profile_id'
    : 'user_id,memory_id,profile_id'
  const { error } = await args.client.from(table).upsert(rows, { onConflict: conflict })
  if (error) throw error
}

const claimJob = async (client: UserClient, userId: string, job: EmbeddingJobRow) => {
  const startedAt = job.started_at ?? new Date().toISOString()
  const { data, error } = await client.from('veyr_embedding_jobs').update({
    status: 'running',
    started_at: startedAt,
    last_error: null,
  })
    .eq('id', job.id)
    .eq('user_id', userId)
    .eq('updated_at', job.updated_at)
    .in('status', ['queued', 'running'])
    .select('id,updated_at,status,completed_items,failed_items,cursor')
    .maybeSingle()
  if (error) throw error
  return data as { id: string; updated_at: string; status: string; completed_items: number; failed_items: number; cursor: Record<string, unknown> | null } | null
}

serve(async (request) => {
  if (request.method === 'OPTIONS') return withCors(request, new Response(null, { status: 204 }))
  if (request.method !== 'POST') return withCors(request, json({ error: 'method not allowed' }, 405))

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const authorization = request.headers.get('authorization')
  const apikey = request.headers.get('apikey')
  if (!supabaseUrl) return withCors(request, json({ error: 'Supabase environment is not configured' }, 500))
  if (!authorization || !apikey) return withCors(request, json({ error: 'missing authentication' }, 401))

  const client = createClient(supabaseUrl, apikey, {
    global: { headers: { Authorization: authorization } },
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: authData, error: authError } = await client.auth.getUser()
  const user = authData.user
  if (authError || !user?.id) return withCors(request, json({ error: 'invalid session' }, 401))

  let jobId = ''
  let claimedUpdatedAt = ''
  let currentRetryCount = 0
  try {
    const body = await request.json().catch(() => ({})) as {
      jobId?: unknown
      batchSize?: unknown
      action?: unknown
      profileId?: unknown
    }
    const action = body.action === 'verify' ? 'verify' : 'run'
    const requestedProfileId = typeof body.profileId === 'string' ? body.profileId.trim() : ''

    if (action === 'verify') {
      if (!requestedProfileId) return withCors(request, json({ error: 'profileId is required for verification' }, 400))

      const { data: profileData, error: profileError } = await client.from('veyr_embedding_profiles')
        .select('id,user_id,provider_id,name,model_id,dimensions,status,metadata')
        .eq('id', requestedProfileId)
        .eq('user_id', user.id)
        .maybeSingle()
      if (profileError || !profileData) return withCors(request, json({ error: 'Embedding Profile 不存在。' }, 404))

      const profile = profileData as EmbeddingProfileRow
      const provider = await resolveProvider(client, user.id, profile)
      const vectors = await callProviderEmbeddings(provider, profile.model_id, ['Veyr embedding capability probe.'], {
        dimensions: profile.dimensions,
        sendDimensions: profile.metadata?.send_dimensions === true,
      })
      const dimensions = vectors[0]?.length ?? 0
      if (!dimensions) throw new Error('Embedding Provider 验证返回了空向量。')
      if (profile.dimensions && profile.dimensions !== dimensions) {
        throw new Error(`Embedding 维度不匹配：Profile=${profile.dimensions}，Provider=${dimensions}。`)
      }

      const metadata = {
        ...(profile.metadata ?? {}),
        last_verified_at: new Date().toISOString(),
        last_verified_dimensions: dimensions,
      }
      const { data: updatedProfile, error: updateError } = await client.from('veyr_embedding_profiles').update({
        dimensions,
        status: 'ready',
        metadata,
      })
        .eq('id', profile.id)
        .eq('user_id', user.id)
        .select('id,dimensions,status,updated_at')
        .single()
      if (updateError || !updatedProfile) throw updateError ?? new Error('Embedding Profile 验证结果保存失败。')

      return withCors(request, json({
        ok: true,
        action: 'verify',
        profileId: profile.id,
        status: 'ready',
        dimensions,
        provider: provider.displayName,
        model: profile.model_id,
      }))
    }

    jobId = typeof body.jobId === 'string' ? body.jobId.trim() : ''
    const requestedBatch = typeof body.batchSize === 'number' ? body.batchSize : DEFAULT_BATCH_SIZE
    const batchSize = Math.max(1, Math.min(MAX_BATCH_SIZE, Math.floor(requestedBatch)))
    if (!jobId) return withCors(request, json({ error: 'jobId is required' }, 400))

    const { data: jobData, error: jobError } = await client.from('veyr_embedding_jobs')
      .select('id,user_id,profile_id,source_type,source_id,status,total_items,completed_items,failed_items,retry_count,cursor,metadata,started_at,updated_at')
      .eq('id', jobId)
      .eq('user_id', user.id)
      .maybeSingle()
    if (jobError || !jobData) return withCors(request, json({ error: 'embedding job not found' }, 404))
    const job = jobData as EmbeddingJobRow
    currentRetryCount = job.retry_count
    if (job.status === 'paused' || job.status === 'cancelled' || job.status === 'completed') {
      return withCors(request, json({ ok: true, jobId, status: job.status, completed: job.status === 'completed' }))
    }
    if (job.status === 'failed') {
      return withCors(request, json({ error: 'embedding job is failed; retry it before continuing', retryable: true }, 409))
    }

    const claimed = await claimJob(client, user.id, job)
    if (!claimed) return withCors(request, json({ ok: false, jobId, status: 'stale', retryable: true }, 409))
    claimedUpdatedAt = claimed.updated_at

    const { data: profileData, error: profileError } = await client.from('veyr_embedding_profiles')
      .select('id,user_id,provider_id,name,model_id,dimensions,status,metadata')
      .eq('id', job.profile_id)
      .eq('user_id', user.id)
      .maybeSingle()
    if (profileError || !profileData) throw new Error('Embedding Profile 不存在。')
    const profile = profileData as EmbeddingProfileRow
    const provider = await resolveProvider(client, user.id, profile)

    const cursor = (job.cursor ?? {}) as Record<string, unknown>
    const mode = job.metadata?.mode === 'rebuild' ? 'rebuild' : 'missing'
    let phase: 'library' | 'memory'
    if (job.source_type === 'memory' || job.source_type === 'memory_all') phase = 'memory'
    else if (job.source_type === 'profile_rebuild') phase = cursor.phase === 'memory' ? 'memory' : 'library'
    else phase = 'library'
    const lastId = typeof cursor.last_id === 'string' && cursor.last_id ? cursor.last_id : null

    const sourceId = job.source_type === 'library_file' || job.source_type === 'memory' ? job.source_id : null
    const batch = phase === 'library'
      ? await fetchLibraryBatch({ client, userId: user.id, sourceId, lastId, limit: batchSize })
      : await fetchMemoryBatch({ client, userId: user.id, sourceId, lastId, limit: batchSize })

    if (batch.length === 0) {
      if (job.source_type === 'profile_rebuild' && phase === 'library') {
        const { data: moved, error: moveError } = await client.from('veyr_embedding_jobs').update({
          status: 'queued',
          cursor: { phase: 'memory', last_id: null },
        })
          .eq('id', jobId)
          .eq('user_id', user.id)
          .eq('updated_at', claimedUpdatedAt)
          .select('id,updated_at')
          .maybeSingle()
        if (moveError) throw moveError
        if (!moved) return withCors(request, json({ ok: false, jobId, status: 'stale', retryable: true }, 409))
        return withCors(request, json({ ok: true, jobId, status: 'queued', completed: false, phase: 'memory' }))
      }

      const { data: finished, error: finishError } = await client.from('veyr_embedding_jobs').update({
        status: 'completed',
        completed_items: job.total_items,
        finished_at: new Date().toISOString(),
        last_error: null,
      })
        .eq('id', jobId)
        .eq('user_id', user.id)
        .eq('updated_at', claimedUpdatedAt)
        .select('id')
        .maybeSingle()
      if (finishError) throw finishError
      if (!finished) return withCors(request, json({ ok: false, jobId, status: 'stale', retryable: true }, 409))
      return withCors(request, json({ ok: true, jobId, status: 'completed', completed: true, completedItems: job.total_items, totalItems: job.total_items }))
    }

    const existing = mode === 'missing'
      ? await fetchExistingHashes({ client, userId: user.id, profileId: profile.id, kind: phase, ids: batch.map((item) => item.id) })
      : new Map<string, string>()
    const needsEmbedding = batch.filter((item) => existing.get(item.id) !== item.contentHash)
    let vectors: number[][] = []
    if (needsEmbedding.length > 0) {
      vectors = await callProviderEmbeddings(provider, profile.model_id, needsEmbedding.map((item) => item.content), {
        dimensions: profile.dimensions,
        sendDimensions: profile.metadata?.send_dimensions === true,
      })
      const dimensions = vectors[0]?.length ?? 0
      if (!dimensions) throw new Error('Embedding Provider 返回了空向量。')
      if (vectors.some((vector) => vector.length !== dimensions)) throw new Error('Embedding Provider 返回的向量维度不一致。')
      if (profile.dimensions && profile.dimensions !== dimensions) {
        throw new Error(`Embedding 维度不匹配：Profile=${profile.dimensions}，Provider=${dimensions}。`)
      }
      if (!profile.dimensions) {
        const { error: profileUpdateError } = await client.from('veyr_embedding_profiles').update({ dimensions, status: 'ready' })
          .eq('id', profile.id).eq('user_id', user.id)
        if (profileUpdateError) throw profileUpdateError
      } else if (profile.status !== 'ready') {
        await client.from('veyr_embedding_profiles').update({ status: 'ready' }).eq('id', profile.id).eq('user_id', user.id)
      }
      await writeVectors({ client, userId: user.id, profileId: profile.id, kind: phase, items: needsEmbedding, vectors })
    }

    const processed = batch.length
    const completedItems = Math.min(job.total_items, job.completed_items + processed)
    const nextCursor = job.source_type === 'profile_rebuild'
      ? { phase, last_id: batch[batch.length - 1].id }
      : { last_id: batch[batch.length - 1].id }
    const sourceCompleted = batch.length < batchSize
    const fullyCompleted = sourceCompleted && !(job.source_type === 'profile_rebuild' && phase === 'library')

    const updatePayload: Record<string, unknown> = {
      status: fullyCompleted ? 'completed' : 'queued',
      completed_items: fullyCompleted ? job.total_items : completedItems,
      cursor: nextCursor,
      last_error: null,
      finished_at: fullyCompleted ? new Date().toISOString() : null,
    }
    if (job.source_type === 'profile_rebuild' && phase === 'library' && sourceCompleted) {
      updatePayload.status = 'queued'
      updatePayload.cursor = { phase: 'memory', last_id: null }
      updatePayload.completed_items = completedItems
      updatePayload.finished_at = null
    }

    const { data: progressed, error: progressError } = await client.from('veyr_embedding_jobs').update(updatePayload)
      .eq('id', jobId)
      .eq('user_id', user.id)
      .eq('updated_at', claimedUpdatedAt)
      .select('id,status,completed_items,total_items,cursor,updated_at')
      .maybeSingle()
    if (progressError) throw progressError
    if (!progressed) return withCors(request, json({ ok: false, jobId, status: 'stale', retryable: true }, 409))

    return withCors(request, json({
      ok: true,
      jobId,
      status: progressed.status,
      completed: progressed.status === 'completed',
      phase,
      scannedItems: processed,
      embeddedItems: needsEmbedding.length,
      skippedCurrentItems: processed - needsEmbedding.length,
      completedItems: progressed.completed_items,
      totalItems: progressed.total_items,
      cursor: progressed.cursor,
    }))
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (jobId && claimedUpdatedAt) {
      try {
        await client.from('veyr_embedding_jobs').update({
          status: 'failed',
          last_error: message,
          retry_count: currentRetryCount + 1,
        }).eq('id', jobId).eq('user_id', user.id).eq('updated_at', claimedUpdatedAt)
      } catch { /* best effort */ }
    }
    return withCors(request, json({ error: message, retryable: true }, 500))
  }
})
