import { supabase } from '../supabase/client'

export type ImageProtocolPreference = 'auto' | 'openrouter' | 'openai' | 'task' | 'gemini' | 'generic'
export type ImageProtocolAuthMode = 'bearer' | 'x-api-key' | 'custom-header' | 'none'
export type ImageProtocolReferenceShape = 'urls' | 'objects' | 'base64'
export type ImageProtocolPollMethod = 'GET' | 'POST'

export type ImageProtocolOptions = {
  createPath?: string
  editPath?: string
  pollPathTemplate?: string
  authMode?: ImageProtocolAuthMode
  authHeaderName?: string
  promptField?: string
  modelField?: string
  aspectRatioField?: string
  referenceField?: string
  referenceShape?: ImageProtocolReferenceShape
  pollMethod?: ImageProtocolPollMethod
  pollTaskIdField?: string
  taskIdPaths?: string[]
  statusPaths?: string[]
  resultPaths?: string[]
  staticBody?: Record<string, unknown>
}

export type ImageGenerationSettings = {
  userId: string
  enabled: boolean
  providerId: string | null
  modelId: string
  protocol: ImageProtocolPreference
  protocolOptions: ImageProtocolOptions
  defaultAspectRatio: string
  allowAutoTool: boolean
  maxReferenceImages: number
}

const DEFAULT_SETTINGS = (userId: string): ImageGenerationSettings => ({
  userId,
  enabled: false,
  providerId: null,
  modelId: '',
  protocol: 'auto',
  protocolOptions: {},
  defaultAspectRatio: '1:1',
  allowAutoTool: true,
  maxReferenceImages: 3,
})

const cache = new Map<string, { value: ImageGenerationSettings; expiresAt: number }>()
const CACHE_TTL_MS = 5 * 60 * 1000
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = () => supabase as any

const cleanString = (value: unknown, max = 256) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined

const cleanStringArray = (value: unknown, maxItems = 12, maxLength = 160) =>
  Array.isArray(value)
    ? value
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .slice(0, maxItems)
      .map((item) => item.trim().slice(0, maxLength))
    : undefined

const cleanStaticBody = (value: unknown): Record<string, unknown> | undefined => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const source = value as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(source).slice(0, 32)) {
    if (/key|token|secret|authorization|credential|password/i.test(key)) continue
    if (typeof item === 'string') out[key.slice(0, 80)] = item.slice(0, 1000)
    else if (typeof item === 'number' || typeof item === 'boolean' || item === null) out[key.slice(0, 80)] = item
  }
  return Object.keys(out).length ? out : undefined
}

export const normalizeImageProtocolOptions = (value: unknown): ImageProtocolOptions => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const row = value as Record<string, unknown>
  const authMode: ImageProtocolAuthMode | undefined =
    row.authMode === 'bearer' || row.authMode === 'x-api-key' || row.authMode === 'custom-header' || row.authMode === 'none'
      ? row.authMode
      : undefined
  const referenceShape: ImageProtocolReferenceShape | undefined =
    row.referenceShape === 'urls' || row.referenceShape === 'objects' || row.referenceShape === 'base64'
      ? row.referenceShape
      : undefined
  const pollMethod: ImageProtocolPollMethod | undefined =
    row.pollMethod === 'GET' || row.pollMethod === 'POST'
      ? row.pollMethod
      : undefined

  return Object.fromEntries(Object.entries({
    createPath: cleanString(row.createPath, 500),
    editPath: cleanString(row.editPath, 500),
    pollPathTemplate: cleanString(row.pollPathTemplate, 500),
    authMode,
    authHeaderName: cleanString(row.authHeaderName, 120),
    promptField: cleanString(row.promptField, 160),
    modelField: cleanString(row.modelField, 160),
    aspectRatioField: cleanString(row.aspectRatioField, 160),
    referenceField: cleanString(row.referenceField, 160),
    referenceShape,
    pollMethod,
    pollTaskIdField: cleanString(row.pollTaskIdField, 160),
    taskIdPaths: cleanStringArray(row.taskIdPaths),
    statusPaths: cleanStringArray(row.statusPaths),
    resultPaths: cleanStringArray(row.resultPaths),
    staticBody: cleanStaticBody(row.staticBody),
  }).filter(([, item]) => item !== undefined)) as ImageProtocolOptions
}

const mapRow = (userId: string, row: Record<string, unknown> | null | undefined): ImageGenerationSettings => ({
  userId,
  enabled: Boolean(row?.enabled),
  providerId: typeof row?.provider_id === 'string' ? row.provider_id : null,
  modelId: typeof row?.model_id === 'string' ? row.model_id : '',
  protocol: row?.image_protocol === 'openrouter'
    || row?.image_protocol === 'openai'
    || row?.image_protocol === 'task'
    || row?.image_protocol === 'gemini'
    || row?.image_protocol === 'generic'
    ? row.image_protocol
    : 'auto',
  protocolOptions: normalizeImageProtocolOptions(row?.image_protocol_options),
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
    .select('user_id,enabled,provider_id,model_id,image_protocol,image_protocol_options,default_aspect_ratio,allow_auto_tool,max_reference_images')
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
    image_protocol: next.protocol,
    image_protocol_options: normalizeImageProtocolOptions(next.protocolOptions),
    default_aspect_ratio: next.defaultAspectRatio.trim() || '1:1',
    allow_auto_tool: Boolean(next.allowAutoTool),
    max_reference_images: Math.min(5, Math.max(0, Math.round(next.maxReferenceImages))),
  }
  const { data, error } = await db()
    .from('veyr_image_settings')
    .upsert(payload, { onConflict: 'user_id' })
    .select('user_id,enabled,provider_id,model_id,image_protocol,image_protocol_options,default_aspect_ratio,allow_auto_tool,max_reference_images')
    .single()
  if (error) throw error
  const value = mapRow(userId, data as Record<string, unknown>)
  cache.set(userId, { value, expiresAt: Date.now() + CACHE_TTL_MS })
  return value
}
