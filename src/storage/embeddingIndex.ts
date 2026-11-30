import { supabase, supabasePublicConfig } from '../supabase/client'

export type EmbeddingProfile = {
  id: string
  userId: string
  providerId: string | null
  name: string
  modelId: string
  dimensions: number | null
  active: boolean
  status: 'unverified' | 'ready' | 'paused' | 'error'
  metadata: Record<string, unknown>
  updatedAt: string
}

export type EmbeddingIndexStatus = {
  sourceType: 'memory' | 'library'
  totalItems: number
  indexedItems: number
  staleItems: number
  missingItems: number
  queuedJobs: number
  failedJobs: number
}

export type EmbeddingJob = {
  id: string
  profileId: string
  sourceType: string
  sourceId: string | null
  status: 'queued' | 'running' | 'paused' | 'failed' | 'completed' | 'cancelled'
  totalItems: number
  completedItems: number
  failedItems: number
  retryCount: number
  lastError: string | null
  metadata: Record<string, unknown>
  updatedAt: string
}

type ProfileRow = {
  id: string
  user_id: string
  provider_id: string | null
  name: string
  model_id: string
  dimensions: number | null
  active: boolean
  status: EmbeddingProfile['status']
  metadata: Record<string, unknown> | null
  updated_at: string
}

type JobRow = {
  id: string
  profile_id: string
  source_type: string
  source_id: string | null
  status: EmbeddingJob['status']
  total_items: number
  completed_items: number
  failed_items: number
  retry_count: number
  last_error: string | null
  metadata: Record<string, unknown> | null
  updated_at: string
}

type StatusRow = {
  source_type: 'memory' | 'library'
  total_items: number | string
  indexed_items: number | string
  stale_items: number | string
  missing_items: number | string
  queued_jobs: number | string
  failed_jobs: number | string
}

const requireClient = () => {
  if (!supabase || !supabasePublicConfig) throw new Error('Supabase 尚未配置')
  return supabase
}

const dbClient = () => {
  // Additive Veyr retrieval tables stay behind one compatibility boundary until
  // database.types.ts is regenerated after the migration reaches production.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return requireClient() as any
}

const authHeaders = async () => {
  const client = requireClient()
  const { data, error } = await client.auth.getSession()
  if (error) throw error
  const token = data.session?.access_token
  if (!token) throw new Error('登录状态已失效')
  return {
    Authorization: `Bearer ${token}`,
    apikey: supabasePublicConfig!.publishableKey,
  }
}

const mapProfile = (row: ProfileRow): EmbeddingProfile => ({
  id: row.id,
  userId: row.user_id,
  providerId: row.provider_id,
  name: row.name,
  modelId: row.model_id,
  dimensions: row.dimensions,
  active: row.active,
  status: row.status,
  metadata: row.metadata ?? {},
  updatedAt: row.updated_at,
})

const mapJob = (row: JobRow): EmbeddingJob => ({
  id: row.id,
  profileId: row.profile_id,
  sourceType: row.source_type,
  sourceId: row.source_id,
  status: row.status,
  totalItems: Number(row.total_items ?? 0),
  completedItems: Number(row.completed_items ?? 0),
  failedItems: Number(row.failed_items ?? 0),
  retryCount: Number(row.retry_count ?? 0),
  lastError: row.last_error,
  metadata: row.metadata ?? {},
  updatedAt: row.updated_at,
})

export const getActiveEmbeddingProfile = async (): Promise<EmbeddingProfile | null> => {
  const { data, error } = await dbClient().from('veyr_embedding_profiles')
    .select('id,user_id,provider_id,name,model_id,dimensions,active,status,metadata,updated_at')
    .eq('active', true)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return data ? mapProfile(data as ProfileRow) : null
}

export const listEmbeddingProfiles = async (): Promise<EmbeddingProfile[]> => {
  const { data, error } = await dbClient().from('veyr_embedding_profiles')
    .select('id,user_id,provider_id,name,model_id,dimensions,active,status,metadata,updated_at')
    .order('active', { ascending: false })
    .order('created_at', { ascending: true })
  if (error) throw error
  return ((data ?? []) as ProfileRow[]).map(mapProfile)
}

export const createEmbeddingProfile = async (input: {
  userId: string
  providerId: string
  name: string
  modelId: string
  dimensions?: number | null
}) => {
  const { data, error } = await dbClient().from('veyr_embedding_profiles').insert({
    user_id: input.userId,
    provider_id: input.providerId,
    name: input.name.trim(),
    model_id: input.modelId.trim(),
    dimensions: input.dimensions ?? null,
    active: false,
    status: 'unverified',
    metadata: {},
  }).select('id,user_id,provider_id,name,model_id,dimensions,active,status,metadata,updated_at').single()
  if (error) throw error
  return mapProfile(data as ProfileRow)
}

export const deleteEmbeddingProfile = async (profileId: string) => {
  const { error } = await dbClient().from('veyr_embedding_profiles').delete().eq('id', profileId)
  if (error) throw error
}

export const listEmbeddingJobs = async (profileId?: string): Promise<EmbeddingJob[]> => {
  let query = dbClient().from('veyr_embedding_jobs')
    .select('id,profile_id,source_type,source_id,status,total_items,completed_items,failed_items,retry_count,last_error,metadata,updated_at')
    .order('created_at', { ascending: false })
    .limit(50)
  if (profileId) query = query.eq('profile_id', profileId)
  const { data, error } = await query
  if (error) throw error
  return ((data ?? []) as JobRow[]).map(mapJob)
}

export const getEmbeddingIndexStatus = async (profileId: string): Promise<EmbeddingIndexStatus[]> => {
  const { data, error } = await dbClient().rpc('veyr_embedding_index_status', { p_profile_id: profileId })
  if (error) throw error
  return ((data ?? []) as StatusRow[]).map((row) => ({
    sourceType: row.source_type,
    totalItems: Number(row.total_items ?? 0),
    indexedItems: Number(row.indexed_items ?? 0),
    staleItems: Number(row.stale_items ?? 0),
    missingItems: Number(row.missing_items ?? 0),
    queuedJobs: Number(row.queued_jobs ?? 0),
    failedJobs: Number(row.failed_jobs ?? 0),
  }))
}

export const enqueueEmbeddingJob = async (input: {
  profileId: string
  sourceType: 'memory' | 'memory_all' | 'library_file' | 'library_all' | 'profile_rebuild'
  sourceId?: string | null
  mode?: 'missing' | 'rebuild'
}) => {
  const { data, error } = await dbClient().rpc('veyr_enqueue_embedding_job', {
    p_profile_id: input.profileId,
    p_source_type: input.sourceType,
    p_source_id: input.sourceId ?? null,
    p_mode: input.mode ?? 'missing',
  })
  if (error) throw error
  if (typeof data !== 'string') throw new Error('Embedding 任务没有返回 job id')
  return data
}

export const setEmbeddingJobAction = async (jobId: string, action: 'pause' | 'resume' | 'retry' | 'cancel') => {
  const { data, error } = await dbClient().rpc('veyr_set_embedding_job_status', {
    p_job_id: jobId,
    p_action: action,
  })
  if (error) throw error
  return typeof data === 'string' ? data : ''
}

export const activateEmbeddingProfile = async (profileId: string) => {
  const { error } = await dbClient().rpc('veyr_set_active_embedding_profile', { p_profile_id: profileId })
  if (error) throw error
}

export const verifyEmbeddingProfile = async (profileId: string): Promise<{ dimensions: number; status: 'ready' }> => {
  if (!supabasePublicConfig) throw new Error('Supabase 尚未配置')
  const headers = await authHeaders()
  const response = await fetch(`${supabasePublicConfig.url}/functions/v1/veyr-embedding-worker`, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'verify', profileId }),
  })
  const payload = await response.json().catch(() => ({})) as Record<string, unknown>
  if (!response.ok) {
    throw new Error(typeof payload.error === 'string' ? payload.error : `Embedding 模型验证失败（${response.status}）`)
  }
  const dimensions = Number(payload.dimensions)
  if (!Number.isInteger(dimensions) || dimensions <= 0) {
    throw new Error('Embedding 模型验证成功，但没有返回有效向量维度。')
  }
  return { dimensions, status: 'ready' }
}

export const continueEmbeddingJob = async (jobId: string, maxBatches = 8) => {
  if (!supabasePublicConfig) throw new Error('Supabase 尚未配置')
  const headers = await authHeaders()
  let last: Record<string, unknown> = {}
  for (let i = 0; i < Math.max(1, maxBatches); i += 1) {
    const response = await fetch(`${supabasePublicConfig.url}/functions/v1/veyr-embedding-worker`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ jobId, batchSize: 24 }),
    })
    const payload = await response.json().catch(() => ({})) as Record<string, unknown>
    last = payload
    if (!response.ok) {
      if (response.status === 409 && payload.retryable === true && payload.status === 'stale') continue
      throw new Error(typeof payload.error === 'string' ? payload.error : `Embedding 任务失败（${response.status}）`)
    }
    const status = typeof payload.status === 'string' ? payload.status : ''
    if (payload.completed === true || ['completed', 'paused', 'cancelled', 'failed'].includes(status)) return payload
  }
  return last
}

export type MemoryEmbeddingScheduleResult =
  | { attempted: false; reason: 'no_active_profile' }
  | { attempted: true; profileId: string; jobId: string }

export const scheduleMemoryEmbeddingIfActive = async (memoryId: string): Promise<MemoryEmbeddingScheduleResult> => {
  const profile = await getActiveEmbeddingProfile()
  if (!profile) return { attempted: false, reason: 'no_active_profile' }

  const jobId = await enqueueEmbeddingJob({
    profileId: profile.id,
    sourceType: 'memory',
    sourceId: memoryId,
    mode: 'missing',
  })

  // Saving Memory stays responsive: persist the resumable job first, then
  // advance its single-item batch without making the save wait on the provider.
  void continueEmbeddingJob(jobId, 1).catch((error) => {
    console.warn('[memory] automatic embedding advance failed; queued job remains resumable', {
      memoryId,
      jobId,
      error: error instanceof Error ? error.message : String(error),
    })
  })
  return { attempted: true, profileId: profile.id, jobId }
}


export const scheduleMissingMemoryEmbeddingsIfActive = async () => {
  const profile = await getActiveEmbeddingProfile()
  if (!profile) return { attempted: false as const, reason: 'no_active_profile' as const }

  const jobId = await enqueueEmbeddingJob({
    profileId: profile.id,
    sourceType: 'memory_all',
    mode: 'missing',
  })
  void continueEmbeddingJob(jobId, 8).catch((error) => {
    console.warn('[memory] automatic import backfill failed; queued job remains resumable', {
      jobId,
      error: error instanceof Error ? error.message : String(error),
    })
  })
  return { attempted: true as const, profileId: profile.id, jobId }
}

