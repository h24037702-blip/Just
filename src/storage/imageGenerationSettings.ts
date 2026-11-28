import { supabase } from '../supabase/client'

export type ImageMediaProtocol = 'auto' | 'openrouter' | 'openai_compatible' | 'task'

export type ImageGenerationSettings = {
  userId: string
  enabled: boolean
  providerId: string | null
  modelId: string
  mediaProtocol: ImageMediaProtocol
  defaultAspectRatio: string
  allowAutoTool: boolean
  maxReferenceImages: number
}

const DEFAULT_SETTINGS = (userId: string): ImageGenerationSettings => ({
  userId,
  enabled: false,
  providerId: null,
  modelId: '',
  mediaProtocol: 'auto',
  defaultAspectRatio: '1:1',
  allowAutoTool: true,
  maxReferenceImages: 3,
})

const cache = new Map<string, { value: ImageGenerationSettings; expiresAt: number }>()
const CACHE_TTL_MS = 5 * 60 * 1000
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = () => supabase as any

const mapRow = (userId: string, row: Record<string, unknown> | null | undefined): ImageGenerationSettings => ({
  userId,
  enabled: Boolean(row?.enabled),
  providerId: typeof row?.provider_id === 'string' ? row.provider_id : null,
  modelId: typeof row?.model_id === 'string' ? row.model_id : '',
  mediaProtocol: row?.media_protocol === 'openrouter'
    || row?.media_protocol === 'openai_compatible'
    || row?.media_protocol === 'task'
    ? row.media_protocol
    : 'auto',
  defaultAspectRatio: typeof row?.default_aspect_ratio === 'string' && row.default_aspect_ratio ? row.default_aspect_ratio : '1:1',
  allowAutoTool: row?.allow_auto_tool === undefined ? true : Boolean(row.allow_auto_tool),
  maxReferenceImages: Math.min(5, Math.max(0, Number(row?.max_reference_images ?? 3))),
})

export const invalidateImageGenerationSettings = (userId?: string) => {
  if (userId) cache.delete(userId)
  else cache.clear()
}

export const fetchImageGenerationSettings = async (
  userId: string,
  options?: { force?: boolean },
): Promise<ImageGenerationSettings> => {
  if (!supabase) return DEFAULT_SETTINGS(userId)
  const cached = cache.get(userId)
  if (!options?.force && cached && cached.expiresAt > Date.now()) return cached.value

  const { data, error } = await db()
    .from('veyr_image_settings')
    .select('user_id,enabled,provider_id,model_id,media_protocol,default_aspect_ratio,allow_auto_tool,max_reference_images')
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw error
  const value = data ? mapRow(userId, data as Record<string, unknown>) : DEFAULT_SETTINGS(userId)
  cache.set(userId, { value, expiresAt: Date.now() + CACHE_TTL_MS })
  return value
}

export const saveImageGenerationSettings = async (
  userId: string,
  next: Omit<ImageGenerationSettings, 'userId'>,
): Promise<ImageGenerationSettings> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  const payload = {
    user_id: userId,
    enabled: Boolean(next.enabled),
    provider_id: next.providerId || null,
    model_id: next.modelId.trim(),
    media_protocol: next.mediaProtocol,
    default_aspect_ratio: next.defaultAspectRatio.trim() || '1:1',
    allow_auto_tool: Boolean(next.allowAutoTool),
    max_reference_images: Math.min(5, Math.max(0, Math.round(next.maxReferenceImages))),
  }
  const { data, error } = await db()
    .from('veyr_image_settings')
    .upsert(payload, { onConflict: 'user_id' })
    .select('user_id,enabled,provider_id,model_id,media_protocol,default_aspect_ratio,allow_auto_tool,max_reference_images')
    .single()
  if (error) throw error
  const value = mapRow(userId, data as Record<string, unknown>)
  cache.set(userId, { value, expiresAt: Date.now() + CACHE_TTL_MS })
  return value
}
