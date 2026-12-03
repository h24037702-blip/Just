import { supabase } from '../supabase/client'
import { attachAssetsToMessage } from './chatAssets'

export type ImageJobStatus = 'queued' | 'submitting' | 'processing' | 'success' | 'fail' | 'interrupted'

export type ImageJob = {
  id: string
  userId: string
  sessionId: string | null
  originMessageId: string | null
  providerId: string | null
  modelId: string
  protocol: string
  prompt: string
  aspectRatio: string
  referenceAssetIds: string[]
  status: ImageJobStatus
  providerStatus: string | null
  providerTaskId: string | null
  assetId: string | null
  error: string | null
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = () => supabase as any

const mapImageJob = (row: Record<string, unknown>): ImageJob => ({
  id: String(row.id ?? ''),
  userId: String(row.user_id ?? ''),
  sessionId: typeof row.session_id === 'string' ? row.session_id : null,
  originMessageId: typeof row.origin_message_id === 'string' ? row.origin_message_id : null,
  providerId: typeof row.provider_id === 'string' ? row.provider_id : null,
  modelId: String(row.model_id ?? ''),
  protocol: String(row.protocol ?? 'auto'),
  prompt: String(row.prompt ?? ''),
  aspectRatio: String(row.aspect_ratio ?? '1:1'),
  referenceAssetIds: Array.isArray(row.reference_asset_ids) ? row.reference_asset_ids.map(String) : [],
  status:
    row.status === 'submitting'
      || row.status === 'processing'
      || row.status === 'success'
      || row.status === 'fail'
      || row.status === 'interrupted'
      ? row.status
      : 'queued',
  providerStatus: typeof row.provider_status === 'string' ? row.provider_status : null,
  providerTaskId: typeof row.provider_task_id === 'string' ? row.provider_task_id : null,
  assetId: typeof row.asset_id === 'string' ? row.asset_id : null,
  error: typeof row.error === 'string' ? row.error : null,
  createdAt: String(row.created_at ?? ''),
  updatedAt: String(row.updated_at ?? ''),
  completedAt: typeof row.completed_at === 'string' ? row.completed_at : null,
})

export const fetchImageJobs = async (ids: string[]): Promise<ImageJob[]> => {
  if (!supabase) return []
  const unique = [...new Set(ids.filter(Boolean))]
  if (!unique.length) return []
  const { data, error } = await db()
    .from('veyr_image_jobs')
    .select('id,user_id,session_id,origin_message_id,provider_id,model_id,protocol,prompt,aspect_ratio,reference_asset_ids,status,provider_status,provider_task_id,asset_id,error,created_at,updated_at,completed_at')
    .in('id', unique)
  if (error) throw error
  const byId = new Map<string, ImageJob>((data ?? []).map((row: Record<string, unknown>) => {
    const job = mapImageJob(row)
    return [job.id, job] as const
  }))
  return unique.map((id) => byId.get(id)).filter((job): job is ImageJob => Boolean(job))
}

export const bindImageJobsToMessage = async (
  userId: string,
  messageId: string,
  jobIds: string[],
): Promise<string[]> => {
  if (!supabase) return []
  const unique = [...new Set(jobIds.filter(Boolean))]
  if (!unique.length) return []

  const { data, error } = await db()
    .from('veyr_image_jobs')
    .update({ origin_message_id: messageId, updated_at: new Date().toISOString() })
    .eq('user_id', userId)
    .in('id', unique)
    .is('origin_message_id', null)
    .select('id,asset_id')
  if (error) throw error

  // A callback can finish before the assistant text is persisted. Bind any already-created
  // asset after the message id becomes known; later callback completion reads origin_message_id
  // from the job and writes it directly on the asset.
  const completedAssetIds = (data ?? [])
    .map((row: Record<string, unknown>) => typeof row.asset_id === 'string' ? row.asset_id : null)
    .filter((value: string | null): value is string => Boolean(value))

  if (completedAssetIds.length) {
    await attachAssetsToMessage(userId, messageId, completedAssetIds)
  }
  return completedAssetIds
}
