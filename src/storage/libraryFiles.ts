import { readAllPages } from '../lib/pagedRows'
import type { StashItem } from '../types'
import { supabase, supabasePublicConfig } from '../supabase/client'

export type LibraryParseStatus = 'pending' | 'parsing' | 'ready' | 'partial' | 'failed' | 'unsupported'

export type LibrarySourceType =
  | 'document'
  | 'original_chat'
  | 'user_setting'
  | 'memory_summary'
  | 'skill_prompt'
  | 'engineering'
  | 'book'
  | 'roleplay'
  | 'stash'
  | 'chat_attachment'
  | 'other'

export const LIBRARY_SOURCE_TYPE_LABELS: Record<LibrarySourceType, string> = {
  document: '普通文档',
  original_chat: '原始聊天',
  user_setting: '用户设定',
  memory_summary: '摘要 / 记忆',
  skill_prompt: 'Skill / 提示词',
  engineering: '工程资料',
  book: '书籍',
  roleplay: 'RP / 角色',
  stash: 'Stash 收藏',
  chat_attachment: '聊天附件',
  other: '其他',
}

export type LibraryOrganizationUpdate = {
  tags: string[]
  sourceType: LibrarySourceType
}

export const normalizeLibraryTags = (values: string[] | string) => {
  const raw = Array.isArray(values) ? values : values.split(/[,，\n]+/u)
  return [...new Set(raw.map((value) => value.replace(/\s+/gu, ' ').trim()).filter(Boolean))]
    .slice(0, 32)
    .map((value) => value.slice(0, 48))
}

export type LibraryFileStatus = {
  id: string
  stashItemId: string | null
  sourceChatAssetId: string | null
  fileName: string
  mimeType: string | null
  sizeBytes: number | null
  parseStatus: LibraryParseStatus
  parser: string | null
  parserVersion: string | null
  tags: string[]
  sourceType: LibrarySourceType
  createdAt: string
  updatedAt: string
  chunkCount: number
  activeProfileId: string | null
  vectorCount: number
  staleVectorCount: number
  missingVectorCount: number
  latestParseJobId: string | null
  latestParseJobStatus: string | null
  latestParseCompletedUnits: number
  latestParseTotalUnits: number
  latestParseError: string | null
}

type LibraryFileRow = {
  id: string
  stash_item_id: string | null
  source_chat_asset_id: string | null
  file_name: string
  mime_type: string | null
  size_bytes: number | null
  parse_status: LibraryParseStatus
  parser: string | null
  parser_version: string | null
  tags: string[] | null
  source_type: LibrarySourceType | null
  created_at: string
  updated_at: string
}

type ParseJobRow = {
  id: string
  file_id: string
  status: string
  completed_units: number | null
  total_units: number | null
  last_error: string | null
  created_at: string
}

type EmbeddingProfileRow = { id: string }
type FileVectorStatusRow = { file_id: string; total_items: number | string; indexed_items: number | string; stale_items: number | string; missing_items: number | string }

type IngestResult = {
  file_id?: string
  parse_job_id?: string | null
  parse_status?: string
}

const requireClient = () => {
  if (!supabase || !supabasePublicConfig) throw new Error('Supabase 尚未配置')
  return supabase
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

const parseJsonError = async (response: Response, fallback: string) => {
  const text = (await response.text()).trim()
  try {
    const payload = JSON.parse(text) as { error?: unknown; details?: unknown; hint?: unknown }
    const parts = [payload.error, payload.details, payload.hint]
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
    if (parts.length) return parts.join(' · ')
  } catch {
    // Keep the raw response preview below for non-JSON gateway/storage errors.
  }
  return text ? `${fallback} · ${text.slice(0, 320)}` : fallback
}

export const listLibraryFileStatuses = async (): Promise<LibraryFileStatus[]> => {
  const client = requireClient()
  // Additive Veyr tables are intentionally isolated behind this compatibility boundary
  // until database.types.ts is regenerated from the deployed schema.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = client as any
  const [files, jobs, { data: profileData, error: profileError }] = await Promise.all([
    readAllPages<LibraryFileRow>((from, to, includeCount) => db.from('veyr_library_files')
      .select('id,stash_item_id,source_chat_asset_id,file_name,mime_type,size_bytes,parse_status,parser,parser_version,tags,source_type,created_at,updated_at', includeCount ? { count: 'exact' } : {})
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, to), { key: row => row.id }),
    readAllPages<ParseJobRow>((from, to, includeCount) => db.from('veyr_parse_jobs')
      .select('id,file_id,status,completed_units,total_units,last_error,created_at', includeCount ? { count: 'exact' } : {})
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, to), { key: row => row.id }),
    db.from('veyr_embedding_profiles')
      .select('id')
      .eq('active', true)
      .limit(1)
      .maybeSingle(),
  ])
  if (profileError) throw profileError
  const activeProfileId = (profileData as EmbeddingProfileRow | null)?.id ?? null
  const fileVectorRows = activeProfileId
    ? await readAllPages<FileVectorStatusRow>((from, to, includeCount) => db
        .rpc('veyr_library_file_index_status', { p_profile_id: activeProfileId }, includeCount ? { count: 'exact' } : {})
        .order('file_id', { ascending: true })
        .range(from, to), { key: row => row.file_id })
    : []
  const vectorByFile = new Map(fileVectorRows.map((row) => [row.file_id, row]))
  const latestByFile = new Map<string, ParseJobRow>()
  jobs.forEach((job) => {
    if (!latestByFile.has(job.file_id)) latestByFile.set(job.file_id, job)
  })

  return files.map((row) => {
    const job = latestByFile.get(row.id) ?? null
    const vector = vectorByFile.get(row.id) ?? null
    const chunkCount = vector ? Number(vector.total_items ?? 0) : Number(job?.completed_units ?? 0)
    return {
      id: row.id,
      stashItemId: row.stash_item_id,
      sourceChatAssetId: row.source_chat_asset_id,
      fileName: row.file_name,
      mimeType: row.mime_type,
      sizeBytes: row.size_bytes,
      parseStatus: row.parse_status,
      parser: row.parser,
      parserVersion: row.parser_version,
      tags: normalizeLibraryTags(row.tags ?? []),
      sourceType: row.source_type ?? 'document',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      chunkCount,
      activeProfileId,
      vectorCount: Number(vector?.indexed_items ?? 0),
      staleVectorCount: Number(vector?.stale_items ?? 0),
      missingVectorCount: activeProfileId ? Number(vector?.missing_items ?? chunkCount) : 0,
      latestParseJobId: job?.id ?? null,
      latestParseJobStatus: job?.status ?? null,
      latestParseCompletedUnits: Number(job?.completed_units ?? 0),
      latestParseTotalUnits: Number(job?.total_units ?? 0),
      latestParseError: job?.last_error ?? null,
    }
  })
}

type LibraryStorageProvider = 'supabase' | 'r2'

const resolveLibraryUploadProvider = async (
  headers: Record<string, string>,
): Promise<LibraryStorageProvider | null> => {
  if (!supabasePublicConfig) return null
  try {
    const response = await fetch(
      `${supabasePublicConfig.url}/functions/v1/veyr-library-files?op=provider`,
      { method: 'GET', headers },
    )
    if (!response.ok) return null
    const payload = await response.json() as { provider?: unknown }
    return payload.provider === 'supabase' || payload.provider === 'r2' ? payload.provider : null
  } catch {
    // During a rolling deploy the provider probe may not exist yet.
    // Falling back to the legacy Edge PUT keeps uploads working until both sides are current.
    return null
  }
}

const uploadBlob = async (blob: Blob, key: string, fileName: string, metadata: Record<string, unknown> = {}) => {
  if (!supabasePublicConfig) throw new Error('Supabase 尚未配置')
  const client = requireClient()
  const headers = await authHeaders()
  const { data: sessionData, error: sessionError } = await client.auth.getSession()
  if (sessionError) throw sessionError
  const userId = sessionData.session?.user?.id
  if (!userId) throw new Error('登录状态已失效')

  const provider = await resolveLibraryUploadProvider(headers)
  let upload: { key?: string; provider?: LibraryStorageProvider }

  if (provider === 'supabase') {
    // Supabase fallback goes straight from the authenticated browser to private
    // Storage. The file no longer passes through an Edge Function request body.
    // The existing owner-prefix RLS policies remain the authorization boundary.
    const storageKey = key.startsWith(`${userId}/`) ? key : `${userId}/${key}`
    const { error: storageError } = await client.storage.from('veyr-library').upload(storageKey, blob, {
      contentType: blob.type || 'application/octet-stream',
      upsert: false,
    })
    if (storageError) throw new Error(`上传失败：${storageError.message}`)
    upload = { key: storageKey, provider: 'supabase' }
  } else {
    // R2 still streams through the authenticated Library bridge. A null provider
    // means the probe is from an older rolling deployment, so retain the legacy
    // server-selected path instead of breaking uploads during rollout.
    const uploadResponse = await fetch(
      `${supabasePublicConfig.url}/functions/v1/veyr-library-files?key=${encodeURIComponent(key)}`,
      {
        method: 'PUT',
        headers: {
          ...headers,
          'content-type': blob.type || 'application/octet-stream',
          ...(provider === 'r2' ? { 'x-veyr-storage-provider': 'r2' } : {}),
        },
        body: blob,
      },
    )
    if (!uploadResponse.ok) throw new Error(await parseJsonError(uploadResponse, `上传失败（${uploadResponse.status}）`))
    upload = await uploadResponse.json() as { key?: string; provider?: LibraryStorageProvider }
  }

  if (!upload.key) throw new Error('资料库上传没有返回 object key')

  const ingestResponse = await fetch(`${supabasePublicConfig.url}/functions/v1/veyr-library-ingest`, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({
      key: upload.key,
      provider: upload.provider,
      fileName,
      sizeBytes: blob.size,
      metadata,
    }),
  })
  if (!ingestResponse.ok) throw new Error(await parseJsonError(ingestResponse, `登记资料库失败（${ingestResponse.status}）`))
  const ingest = await ingestResponse.json() as IngestResult
  if (!ingest.file_id) throw new Error('资料库登记没有返回 file id')
  return { fileId: ingest.file_id, parseJobId: ingest.parse_job_id ?? null }
}

const safeFileName = (name: string) => {
  const collapsed = name.trim().replace(/[\\/:*?"<>|]+/gu, '_').replace(/\s+/gu, ' ')
  return (collapsed || 'library-file').slice(0, 160)
}

const safeStorageExtension = (name: string) => {
  const match = name.trim().toLowerCase().match(/\.([a-z0-9]{1,12})$/u)
  return match ? `.${match[1]}` : ''
}

const libraryStorageObjectName = (displayFileName: string) =>
  `source${safeStorageExtension(displayFileName)}`

export const uploadLibraryFile = async (file: File) => {
  const name = safeFileName(file.name)
  const key = `uploads/${Date.now()}-${crypto.randomUUID()}/${libraryStorageObjectName(name)}`
  return await uploadBlob(file, key, name, { source: 'library_upload' })
}

export const promoteStashItemToLibrary = async (item: StashItem) => {
  if (!item.content?.trim()) throw new Error('这条收藏没有正文；网页抓取会在 Web Search/网页摄取阶段接入。')
  const sourceLine = item.url ? `\n\n来源：${item.url}` : ''
  const markdown = `# ${item.title}${sourceLine}\n\n${item.content.trim()}\n`
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
  const result = await uploadBlob(blob, `stash/${item.id}/content.md`, `${safeFileName(item.title)}.md`, {
    source: 'stash',
    stash_item_id: item.id,
  })
  const client = requireClient()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (client as any)
    .from('veyr_library_files')
    .update({
      stash_item_id: item.id,
      source_type: 'stash',
      tags: normalizeLibraryTags(item.tags),
    })
    .eq('id', result.fileId)
  if (error) throw error
  return result
}

export const listPromotedChatAssetIds = async (assetIds: string[]): Promise<Set<string>> => {
  const ids = [...new Set(assetIds.filter(Boolean))]
  if (!ids.length) return new Set()
  const client = requireClient()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (client as any)
    .from('veyr_library_files')
    .select('source_chat_asset_id')
    .in('source_chat_asset_id', ids)
  if (error) throw error
  return new Set((data ?? []).map((row: { source_chat_asset_id?: unknown }) => row.source_chat_asset_id).filter((value: unknown): value is string => typeof value === 'string'))
}

export const promoteChatAssetToLibrary = async (chatAssetId: string) => {
  if (!supabasePublicConfig) throw new Error('Supabase 尚未配置')
  const headers = await authHeaders()
  const response = await fetch(`${supabasePublicConfig.url}/functions/v1/veyr-library-ingest`, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ op: 'promote_chat_asset', chatAssetId }),
  })
  if (!response.ok) throw new Error(await parseJsonError(response, `保存到资料库失败（${response.status}）`))
  const payload = await response.json() as IngestResult & { existing?: boolean }
  if (!payload.file_id) throw new Error('资料库提升没有返回 file id')
  const client = requireClient()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error: sourceTypeError } = await (client as any)
    .from('veyr_library_files')
    .update({ source_type: 'chat_attachment' })
    .eq('id', payload.file_id)
  if (sourceTypeError) throw sourceTypeError
  return { fileId: payload.file_id, parseJobId: payload.parse_job_id ?? null, existing: payload.existing === true }
}

export const updateLibraryFileOrganization = async (fileId: string, update: LibraryOrganizationUpdate) => {
  const client = requireClient()
  const tags = normalizeLibraryTags(update.tags)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (client as any)
    .from('veyr_library_files')
    .update({ tags, source_type: update.sourceType })
    .eq('id', fileId)
  if (error) throw error
}


export const updateLibraryFileTagsBatch = async (
  fileIds: string[],
  tagsInput: string[],
  mode: 'add' | 'remove',
) => {
  const ids = [...new Set(fileIds.filter(Boolean))].slice(0, 300)
  const tags = normalizeLibraryTags(tagsInput)
  if (!ids.length || !tags.length) return 0
  const client = requireClient()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = client as any
  const { data, error } = await db.from('veyr_library_files')
    .select('id,tags')
    .in('id', ids)
  if (error) throw error

  const rows = (data ?? []) as Array<{ id: string; tags: string[] | null }>
  let updated = 0
  for (let from = 0; from < rows.length; from += 20) {
    const batch = rows.slice(from, from + 20)
    await Promise.all(batch.map(async (row) => {
      const current = normalizeLibraryTags(row.tags ?? [])
      const next = mode === 'add'
        ? normalizeLibraryTags([...current, ...tags])
        : current.filter((tag) => !tags.includes(tag))
      const { error: updateError } = await db.from('veyr_library_files')
        .update({ tags: next })
        .eq('id', row.id)
      if (updateError) throw updateError
      updated += 1
    }))
  }
  return updated
}

export const deleteLibraryFile = async (fileId: string) => {
  if (!supabasePublicConfig) throw new Error('Supabase 尚未配置')
  const headers = await authHeaders()
  const response = await fetch(`${supabasePublicConfig.url}/functions/v1/veyr-library-ingest`, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ op: 'delete_file', fileId }),
  })
  if (!response.ok) throw new Error(await parseJsonError(response, `移出资料库失败（${response.status}）`))
  return await response.json() as { ok: boolean; file_id: string; storage_cleanup_warning?: string | null }
}

export const deleteLibraryFileVectors = async (fileId: string, profileId: string) => {
  const client = requireClient()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (client as any).rpc('veyr_delete_library_file_vectors', {
    p_file_id: fileId,
    p_profile_id: profileId,
  })
  if (error) throw error
  return Number(data ?? 0)
}

export const continueLibraryParse = async (jobId: string, maxBatches = 8) => {
  if (!supabasePublicConfig) throw new Error('Supabase 尚未配置')
  const headers = await authHeaders()
  let last: { completed?: boolean; status?: string; error?: string; retryable?: boolean } = {}
  for (let i = 0; i < Math.max(1, maxBatches); i += 1) {
    const response = await fetch(`${supabasePublicConfig.url}/functions/v1/veyr-library-parse`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ jobId, batchSize: 50 }),
    })
    const payload = await response.json().catch(() => ({})) as typeof last
    last = payload
    if (!response.ok) {
      if (response.status === 409 && payload.retryable) continue
      throw new Error(payload.error || `解析失败（${response.status}）`)
    }
    if (payload.completed || ['completed', 'cancelled', 'paused'].includes(payload.status || '')) return payload
  }
  return last
}
