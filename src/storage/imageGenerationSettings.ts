import { supabase } from '../supabase/client'

export type ImageProtocolPreference = 'auto' | 'openrouter' | 'openai' | 'task' | 'gemini' | 'generic'
export type ImageProtocolAuthMode = 'bearer' | 'x-api-key' | 'custom-header' | 'none'
export type ImageProtocolReferenceShape = 'urls' | 'objects' | 'base64' | 'base64_strings' | 'data_urls' | 'files'
export type ImageProtocolPollMethod = 'GET' | 'POST'
export type ImageProtocolRequestMode = 'json' | 'multipart'
export type ImageProtocolResponseMode = 'auto' | 'json' | 'binary' | 'sse'
export type ImageProtocolAspectFormat = 'ratio' | 'openai_size'

export type ImageProtocolOptions = {
  createPath?: string
  editPath?: string
  pollPathTemplate?: string
  resultPathTemplate?: string
  authMode?: ImageProtocolAuthMode
  authHeaderName?: string
  authPrefix?: string
  promptField?: string
  modelField?: string
  aspectRatioField?: string
  referenceField?: string
  referenceFieldTemplate?: string
  referenceShape?: ImageProtocolReferenceShape
  requestMode?: ImageProtocolRequestMode
  responseMode?: ImageProtocolResponseMode
  binaryMediaType?: string
  aspectRatioFormat?: ImageProtocolAspectFormat
  widthField?: string
  heightField?: string
  pollMethod?: ImageProtocolPollMethod
  pollTaskIdField?: string
  resultMethod?: ImageProtocolPollMethod
  taskIdPaths?: string[]
  statusPaths?: string[]
  pollUrlPaths?: string[]
  resultUrlPaths?: string[]
  resultPaths?: string[]
  successStates?: string[]
  failureStates?: string[]
  requestTemplate?: Record<string, unknown>
  staticBody?: Record<string, unknown>
  staticHeaders?: Record<string, string>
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

const sanitizeStaticJson = (value: unknown, depth = 0): unknown => {
  if (depth > 4) return undefined
  if (value === null || typeof value === 'boolean' || typeof value === 'number') return value
  if (typeof value === 'string') return value.slice(0, 2000)
  if (Array.isArray(value)) {
    return value.slice(0, 32)
      .map((item) => sanitizeStaticJson(item, depth + 1))
      .filter((item) => item !== undefined)
  }
  if (!value || typeof value !== 'object') return undefined
  const out: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value as Record<string, unknown>).slice(0, 48)) {
    if (/key|token|secret|authorization|credential|password|cookie/i.test(key)) continue
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue
    const sanitized = sanitizeStaticJson(item, depth + 1)
    if (sanitized !== undefined) out[key.slice(0, 100)] = sanitized
  }
  return out
}

const cleanStaticBody = (value: unknown): Record<string, unknown> | undefined => {
  const sanitized = sanitizeStaticJson(value)
  return sanitized && typeof sanitized === 'object' && !Array.isArray(sanitized)
    ? sanitized as Record<string, unknown>
    : undefined
}

const cleanStaticHeaders = (value: unknown): Record<string, string> | undefined => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const out: Record<string, string> = {}
  for (const [rawName, rawValue] of Object.entries(value as Record<string, unknown>).slice(0, 24)) {
    const name = rawName.trim().slice(0, 80)
    if (!/^[A-Za-z0-9-]+$/u.test(name)) continue
    if (/authorization|api[-_]?key|token|secret|cookie|host|content-length|connection/iu.test(name)) continue
    if (typeof rawValue !== 'string') continue
    out[name] = rawValue.slice(0, 500)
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
    row.referenceShape === 'urls'
      || row.referenceShape === 'objects'
      || row.referenceShape === 'base64'
      || row.referenceShape === 'base64_strings'
      || row.referenceShape === 'data_urls'
      || row.referenceShape === 'files'
      ? row.referenceShape
      : undefined
  const requestMode: ImageProtocolRequestMode | undefined =
    row.requestMode === 'multipart' ? 'multipart' : row.requestMode === 'json' ? 'json' : undefined
  const responseMode: ImageProtocolResponseMode | undefined =
    row.responseMode === 'json'
      || row.responseMode === 'binary'
      || row.responseMode === 'sse'
      || row.responseMode === 'auto'
      ? row.responseMode
      : undefined
  const aspectRatioFormat: ImageProtocolAspectFormat | undefined =
    row.aspectRatioFormat === 'openai_size' ? 'openai_size' : row.aspectRatioFormat === 'ratio' ? 'ratio' : undefined
  const pollMethod: ImageProtocolPollMethod | undefined =
    row.pollMethod === 'GET' || row.pollMethod === 'POST'
      ? row.pollMethod
      : undefined
  const resultMethod: ImageProtocolPollMethod | undefined =
    row.resultMethod === 'GET' || row.resultMethod === 'POST'
      ? row.resultMethod
      : undefined
  const authPrefixRaw = cleanString(row.authPrefix, 40)
  const authPrefix = authPrefixRaw && !/[\r\n]/u.test(authPrefixRaw) ? authPrefixRaw : undefined

  return Object.fromEntries(Object.entries({
    createPath: cleanString(row.createPath, 500),
    editPath: cleanString(row.editPath, 500),
    pollPathTemplate: cleanString(row.pollPathTemplate, 500),
    resultPathTemplate: cleanString(row.resultPathTemplate, 500),
    authMode,
    authHeaderName: cleanString(row.authHeaderName, 120),
    authPrefix,
    promptField: cleanString(row.promptField, 160),
    modelField: cleanString(row.modelField, 160),
    aspectRatioField: cleanString(row.aspectRatioField, 160),
    referenceField: cleanString(row.referenceField, 160),
    referenceFieldTemplate: cleanString(row.referenceFieldTemplate, 160),
    referenceShape,
    requestMode,
    responseMode,
    binaryMediaType: cleanString(row.binaryMediaType, 120),
    aspectRatioFormat,
    widthField: cleanString(row.widthField, 160),
    heightField: cleanString(row.heightField, 160),
    pollMethod,
    pollTaskIdField: cleanString(row.pollTaskIdField, 160),
    resultMethod,
    taskIdPaths: cleanStringArray(row.taskIdPaths),
    statusPaths: cleanStringArray(row.statusPaths),
    pollUrlPaths: cleanStringArray(row.pollUrlPaths),
    resultUrlPaths: cleanStringArray(row.resultUrlPaths),
    resultPaths: cleanStringArray(row.resultPaths),
    successStates: cleanStringArray(row.successStates),
    failureStates: cleanStringArray(row.failureStates),
    requestTemplate: cleanStaticBody(row.requestTemplate),
    staticBody: cleanStaticBody(row.staticBody),
    staticHeaders: cleanStaticHeaders(row.staticHeaders),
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
