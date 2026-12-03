import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.110.8'
import type { ImageGenerationResult } from './image-provider.ts'

type ImageJobClient = SupabaseClient

const VEYR_ASSET_BUCKET = 'veyr-chat-assets'
const MAX_GENERATED_IMAGE_BASE64_CHARS = 32 * 1024 * 1024

const extensionForMediaType = (mediaType: string) => {
  const normalized = mediaType.toLowerCase()
  if (normalized.includes('jpeg') || normalized.includes('jpg')) return 'jpg'
  if (normalized.includes('webp')) return 'webp'
  if (normalized.includes('gif')) return 'gif'
  if (normalized.includes('svg')) return 'svg'
  return 'png'
}

export type ImageJobRow = {
  id: string
  user_id: string
  session_id: string | null
  origin_message_id: string | null
  provider_id: string | null
  model_id: string
  protocol: string
  prompt: string
  aspect_ratio: string
  reference_asset_ids: string[]
  status: string
  provider_status: string | null
  provider_task_id: string | null
  callback_token: string
  asset_id: string | null
  error: string | null
  created_at: string
  started_at: string | null
  completed_at: string | null
  updated_at: string
}

export const fetchImageJob = async (
  client: ImageJobClient,
  jobId: string,
): Promise<ImageJobRow | null> => {
  const { data, error } = await client
    .from('veyr_image_jobs')
    .select('*')
    .eq('id', jobId)
    .maybeSingle()
  if (error) throw error
  return (data as ImageJobRow | null) ?? null
}

export const updateImageJobState = async (
  client: ImageJobClient,
  jobId: string,
  patch: Record<string, unknown>,
) => {
  const { data, error } = await client
    .from('veyr_image_jobs')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', jobId)
    .select('*')
    .single()
  if (error) throw error
  return data as ImageJobRow
}

export const persistImageJobResult = async (
  client: ImageJobClient,
  jobId: string,
  generated: ImageGenerationResult,
): Promise<{ assetId: string; job: ImageJobRow }> => {
  const job = await fetchImageJob(client, jobId)
  if (!job) throw new Error('找不到生图任务。')
  if (job.asset_id && job.status === 'success') {
    return { assetId: job.asset_id, job }
  }

  if (generated.bytes.byteLength * 4 / 3 > MAX_GENERATED_IMAGE_BASE64_CHARS) {
    throw new Error('生图结果超过 32MB base64 安全上限，请降低输出分辨率后重试。')
  }

  const assetId = job.id
  const mediaType = generated.mediaType?.startsWith('image/') ? generated.mediaType : 'image/png'
  const ext = extensionForMediaType(mediaType)
  const storagePath = `${job.user_id}/${job.session_id ?? 'unassigned'}/${assetId}/original.${ext}`

  const { error: uploadError } = await client.storage.from(VEYR_ASSET_BUCKET).upload(
    storagePath,
    generated.bytes,
    {
      contentType: mediaType,
      upsert: true,
    },
  )
  if (uploadError) throw uploadError

  const { error: assetError } = await client.from('veyr_chat_assets').upsert({
    id: assetId,
    user_id: job.user_id,
    session_id: job.session_id,
    origin_message_id: job.origin_message_id,
    kind: 'image',
    source: 'generated',
    filename: `generated-${assetId}.${ext}`,
    mime_type: mediaType,
    size_bytes: generated.bytes.byteLength,
    storage_path: storagePath,
    prompt: job.prompt,
    provider_id: job.provider_id,
    model_id: job.model_id,
    parent_asset_ids: job.reference_asset_ids ?? [],
  }, { onConflict: 'id' })
  if (assetError) throw assetError

  const completed = await updateImageJobState(client, jobId, {
    status: 'success',
    provider_status: 'success',
    asset_id: assetId,
    error: null,
    completed_at: new Date().toISOString(),
  })

  return { assetId, job: completed }
}

export const failImageJob = async (
  client: ImageJobClient,
  jobId: string,
  error: unknown,
  options: { terminal?: boolean; providerStatus?: string | null } = {},
) => {
  const message = error instanceof Error ? error.message : String(error)
  return updateImageJobState(client, jobId, {
    status: options.terminal === false ? 'interrupted' : 'fail',
    provider_status: options.providerStatus ?? null,
    error: message.slice(0, 4000),
    ...(options.terminal === false ? {} : { completed_at: new Date().toISOString() }),
  })
}
