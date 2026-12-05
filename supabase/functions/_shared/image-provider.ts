import { getProviderApiRoot, normalizeModelIdForProvider } from './provider-protocol.ts'
import { parseSafeProviderBaseUrl } from './provider-security.ts'

type ImageReference = {
  type: 'image_url'
  image_url: { url: string }
}

export type ImageProtocolPreference = 'auto' | 'openrouter' | 'openai' | 'task' | 'gemini' | 'generic'
type ImageAuthMode = 'bearer' | 'x-api-key' | 'custom-header' | 'none'
type ReferenceShape = 'urls' | 'objects' | 'base64' | 'base64_strings' | 'data_urls' | 'files'
type PollMethod = 'GET' | 'POST'
type RequestMode = 'json' | 'multipart'
type ResponseMode = 'auto' | 'json' | 'binary' | 'sse'
type AspectRatioFormat = 'ratio' | 'openai_size'

type ImageProtocolOptions = {
  createPath?: string
  editPath?: string
  pollPathTemplate?: string
  resultPathTemplate?: string
  authMode?: ImageAuthMode
  authHeaderName?: string
  authPrefix?: string
  promptField?: string
  modelField?: string
  aspectRatioField?: string
  referenceField?: string
  referenceFieldTemplate?: string
  referenceShape?: ReferenceShape
  requestMode?: RequestMode
  responseMode?: ResponseMode
  binaryMediaType?: string
  aspectRatioFormat?: AspectRatioFormat
  widthField?: string
  heightField?: string
  pollMethod?: PollMethod
  pollTaskIdField?: string
  resultMethod?: PollMethod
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

export type ImageProviderRuntime = {
  providerName: string
  baseUrl: string
  apiKey: string
  modelId: string
  protocol?: ImageProtocolPreference
  protocolOptions?: Record<string, unknown> | null
  taskPollIntervalMs?: number
  taskMaxPollAttempts?: number
  callbackUrl?: string
  idempotencyKey?: string
  onTaskCreated?: (taskId: string, status: string) => void | Promise<void>
}

export type ImageGenerationRequest = {
  prompt: string
  aspectRatio: string
  references: ImageReference[]
}

export type ImageProviderProtocol =
  | 'openrouter-unified-images'
  | 'openai-compatible-images'
  | 'task-media'
  | 'gemini-native-image'
  | 'generic-json-image'

export type ImageGenerationResult = {
  bytes: Uint8Array
  mediaType: string
  usage: Record<string, unknown> | null
  upstream: ImageProviderProtocol
  request: {
    endpoint: string
    status: number
    contentType: string
  }
}

const normalizeProviderName = (value: string) => value.trim().toLowerCase()

const getImageApiRoot = (baseUrl: string) => getProviderApiRoot(baseUrl)
  .replace(/\/images\/generations$/i, '')
  .replace(/\/images\/edits$/i, '')
  .replace(/\/images$/i, '')

const compactBodyPreview = (value: string) =>
  value.replace(/\s+/gu, ' ').trim().slice(0, 800)

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null

const cleanString = (value: unknown, max = 500) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined

const cleanStringArray = (value: unknown) =>
  Array.isArray(value)
    ? value
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .slice(0, 16)
      .map((item) => item.trim().slice(0, 180))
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
  const row = asRecord(value)
  if (!row) return undefined
  const out: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(row).slice(0, 48)) {
    if (/key|token|secret|authorization|credential|password|cookie/iu.test(key)) continue
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue
    const sanitized = sanitizeStaticJson(item, depth + 1)
    if (sanitized !== undefined) out[key.slice(0, 100)] = sanitized
  }
  return out
}

const cleanStaticHeaders = (value: unknown): Record<string, string> | undefined => {
  const row = asRecord(value)
  if (!row) return undefined
  const out: Record<string, string> = {}
  for (const [rawName, rawValue] of Object.entries(row).slice(0, 24)) {
    const name = rawName.trim().slice(0, 80)
    if (!/^[A-Za-z0-9-]+$/u.test(name)) continue
    if (/authorization|api[-_]?key|token|secret|cookie|host|content-length|connection/iu.test(name)) continue
    if (typeof rawValue !== 'string') continue
    out[name] = rawValue.slice(0, 500)
  }
  return Object.keys(out).length ? out : undefined
}

const normalizeProtocolOptions = (value: unknown): ImageProtocolOptions => {
  const row = asRecord(value)
  if (!row) return {}
  const authMode: ImageAuthMode | undefined =
    row.authMode === 'bearer'
      || row.authMode === 'x-api-key'
      || row.authMode === 'custom-header'
      || row.authMode === 'none'
      ? row.authMode
      : undefined
  const referenceShape: ReferenceShape | undefined =
    row.referenceShape === 'urls'
      || row.referenceShape === 'objects'
      || row.referenceShape === 'base64'
      || row.referenceShape === 'base64_strings'
      || row.referenceShape === 'data_urls'
      || row.referenceShape === 'files'
      ? row.referenceShape
      : undefined
  const requestMode: RequestMode | undefined =
    row.requestMode === 'multipart' ? 'multipart' : row.requestMode === 'json' ? 'json' : undefined
  const responseMode: ResponseMode | undefined =
    row.responseMode === 'auto'
      || row.responseMode === 'json'
      || row.responseMode === 'binary'
      || row.responseMode === 'sse'
      ? row.responseMode
      : undefined
  const aspectRatioFormat: AspectRatioFormat | undefined =
    row.aspectRatioFormat === 'openai_size'
      ? 'openai_size'
      : row.aspectRatioFormat === 'ratio'
        ? 'ratio'
        : undefined
  const pollMethod: PollMethod | undefined =
    row.pollMethod === 'POST' ? 'POST' : row.pollMethod === 'GET' ? 'GET' : undefined
  const staticBodyRaw = sanitizeStaticJson(row.staticBody)
  const staticBody = staticBodyRaw && typeof staticBodyRaw === 'object' && !Array.isArray(staticBodyRaw)
    ? staticBodyRaw as Record<string, unknown>
    : undefined
  const requestTemplateRaw = sanitizeStaticJson(row.requestTemplate)
  const requestTemplate = requestTemplateRaw && typeof requestTemplateRaw === 'object' && !Array.isArray(requestTemplateRaw)
    ? requestTemplateRaw as Record<string, unknown>
    : undefined
  const resultMethod: PollMethod | undefined =
    row.resultMethod === 'POST' ? 'POST' : row.resultMethod === 'GET' ? 'GET' : undefined
  const authPrefixRaw = cleanString(row.authPrefix, 40)
  const authPrefix = authPrefixRaw && !/[\r\n]/u.test(authPrefixRaw) ? authPrefixRaw : undefined

  return Object.fromEntries(Object.entries({
    createPath: cleanString(row.createPath),
    editPath: cleanString(row.editPath),
    pollPathTemplate: cleanString(row.pollPathTemplate),
    resultPathTemplate: cleanString(row.resultPathTemplate),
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
    requestTemplate,
    staticBody,
    staticHeaders: cleanStaticHeaders(row.staticHeaders),
  }).filter(([, item]) => item !== undefined)) as ImageProtocolOptions
}

const isOpenRouterRuntime = (runtime: ImageProviderRuntime) => {
  try {
    const host = new URL(runtime.baseUrl).hostname.toLowerCase().replace(/\.$/, '')
    return normalizeProviderName(runtime.providerName) === 'openrouter'
      || host === 'openrouter.ai'
      || host.endsWith('.openrouter.ai')
  } catch {
    return normalizeProviderName(runtime.providerName) === 'openrouter'
  }
}

const isOfficialGeminiRuntime = (runtime: ImageProviderRuntime) => {
  try {
    const host = new URL(runtime.baseUrl).hostname.toLowerCase().replace(/\.$/, '')
    return host === 'generativelanguage.googleapis.com'
      || host.endsWith('.generativelanguage.googleapis.com')
  } catch {
    return false
  }
}

const sameOriginEndpoint = (
  baseUrl: string,
  configuredPath: string | undefined,
  fallback: string,
) => {
  const safeBase = parseSafeProviderBaseUrl(baseUrl)
  if (!safeBase) throw new Error('生图 Provider Base URL 不是安全的公网 HTTPS 地址。')
  const base = safeBase.toString().replace(/\/+$/u, '')
  const raw = configuredPath?.trim() || fallback
  if (!raw) return base
  let resolved: URL
  if (/^https:\/\//iu.test(raw)) resolved = new URL(raw)
  else if (raw.startsWith('/')) resolved = new URL(raw, safeBase.origin)
  else resolved = new URL(`${base}/${raw.replace(/^\/+/, '')}`)
  const safeResolved = parseSafeProviderBaseUrl(resolved.toString())
  if (!safeResolved || safeResolved.origin !== safeBase.origin) {
    throw new Error('生图协议自定义端点必须与 Provider Base URL 同源。')
  }
  return safeResolved.toString().replace(/\/$/u, '')
}

const expandEndpointTemplate = (value: string | undefined, modelId: string, taskId?: string) => {
  if (!value) return value
  const encodedModel = encodeURIComponent(modelId)
  const encodedModelPath = modelId
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
  return value
    .replace(/\{model\}/gu, modelId)
    .replace(/\{model_encoded\}/gu, encodedModel)
    .replace(/\{model_path\}/gu, encodedModelPath)
    .replace(/\{task_id\}/gu, taskId ? encodeURIComponent(taskId) : '{task_id}')
}

const getTaskEndpoint = (baseUrl: string, options: ImageProtocolOptions, modelId: string) => {
  const trimmed = baseUrl.trim().replace(/\/+$/u, '')
  if (options.createPath) return sameOriginEndpoint(baseUrl, expandEndpointTemplate(options.createPath, modelId), '')
  if (/\/tasks$/iu.test(trimmed)) return trimmed
  return sameOriginEndpoint(baseUrl, undefined, 'tasks')
}

const getGeminiEndpoint = (baseUrl: string, modelId: string) => {
  const safeBase = parseSafeProviderBaseUrl(baseUrl)
  if (!safeBase) throw new Error('Gemini Provider Base URL 不是安全的公网 HTTPS 地址。')
  const trimmed = safeBase.toString().replace(/\/+$/u, '')
  const nativeModelId = modelId
    .replace(/^google\//iu, '')
    .replace(/^models\//iu, '')
    .trim()
  if (/:generateContent$/iu.test(trimmed)) return trimmed
  if (/\/models\/[A-Za-z0-9._:-]+$/u.test(trimmed)) return `${trimmed}:generateContent`
  if (/\/models$/iu.test(trimmed)) return `${trimmed}/${encodeURIComponent(nativeModelId)}:generateContent`
  return `${trimmed}/models/${encodeURIComponent(nativeModelId)}:generateContent`
}

export type ImageProviderProbeResult = {
  ok: boolean
  attempted: boolean
  endpoint: string
  protocol: ImageProviderProtocol
  modelId: string
  status: number | null
  contentType: string | null
  parse: 'json' | 'text' | 'empty' | 'unexpected-success' | 'network-error' | 'routing-only'
  bodyPreview: string | null
  error: string | null
}

export const resolveImageProviderTarget = (runtime: ImageProviderRuntime) => {
  const preference = runtime.protocol ?? 'auto'
  const options = normalizeProtocolOptions(runtime.protocolOptions)
  const modelId = normalizeModelIdForProvider(runtime.modelId, runtime.providerName)
  const autoTask = preference === 'auto' && /\/tasks\/?$/iu.test(runtime.baseUrl.trim())
  const autoGemini = preference === 'auto' && isOfficialGeminiRuntime(runtime)
  const protocol: ImageProviderProtocol = preference === 'task' || autoTask
    ? 'task-media'
    : preference === 'gemini' || autoGemini
      ? 'gemini-native-image'
      : preference === 'generic'
        ? 'generic-json-image'
        : preference === 'openrouter'
          ? 'openrouter-unified-images'
          : preference === 'openai'
            ? 'openai-compatible-images'
            : isOpenRouterRuntime(runtime)
              ? 'openrouter-unified-images'
              : 'openai-compatible-images'

  if (protocol === 'task-media') {
    return { endpoint: getTaskEndpoint(runtime.baseUrl, options, modelId), protocol, modelId, options }
  }
  if (protocol === 'gemini-native-image') {
    return { endpoint: getGeminiEndpoint(runtime.baseUrl, modelId), protocol, modelId, options }
  }
  if (protocol === 'generic-json-image') {
    return {
      endpoint: sameOriginEndpoint(runtime.baseUrl, expandEndpointTemplate(options.createPath, modelId), ''),
      protocol,
      modelId,
      options,
    }
  }

  const apiRoot = getImageApiRoot(runtime.baseUrl)
  const endpoint = protocol === 'openrouter-unified-images'
    ? `${apiRoot}/images`
    : `${apiRoot}/images/generations`
  return { endpoint, protocol, modelId, options }
}

const readImageJsonResponse = async (
  response: Response,
  endpoint: string,
): Promise<{
  payload: Record<string, unknown>
  request: ImageGenerationResult['request']
}> => {
  const contentType = response.headers.get('content-type')?.trim() || 'unknown'
  const text = await response.text()
  const preview = compactBodyPreview(text) || '(empty)'

  if (!response.ok) {
    throw new Error(
      `生图上游错误 ${response.status} · endpoint=${endpoint} · content-type=${contentType} · body=${preview}`,
    )
  }
  if (!text.trim()) {
    throw new Error(
      `生图上游返回空响应 · status=${response.status} · endpoint=${endpoint} · content-type=${contentType}`,
    )
  }

  let payload: unknown
  try {
    payload = JSON.parse(text)
  } catch {
    throw new Error(
      `生图上游返回非 JSON 成功响应 · status=${response.status} · endpoint=${endpoint} · content-type=${contentType} · body=${preview}`,
    )
  }

  const record = asRecord(payload)
  if (!record) {
    throw new Error(
      `生图上游 JSON 结构无效 · status=${response.status} · endpoint=${endpoint} · content-type=${contentType} · body=${preview}`,
    )
  }
  return {
    payload: record,
    request: {
      endpoint,
      status: response.status,
      contentType,
    },
  }
}

const probeErrorMessage = (payload: Record<string, unknown> | null): string => {
  if (!payload) return ''
  const error = payload.error
  if (typeof error === 'string') return error.trim()
  const errorRow = asRecord(error)
  if (typeof errorRow?.message === 'string') return errorRow.message.trim()
  for (const key of ['message', 'detail', 'error_description']) {
    const value = payload[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return ''
}

export const probeImageProvider = async (
  runtime: ImageProviderRuntime,
): Promise<ImageProviderProbeResult> => {
  const target = resolveImageProviderTarget(runtime)

  if (
    target.protocol === 'task-media'
    || target.protocol === 'gemini-native-image'
    || target.protocol === 'generic-json-image'
  ) {
    return {
      ok: true,
      attempted: false,
      ...target,
      status: null,
      contentType: null,
      parse: 'routing-only',
      bodyPreview: `${target.protocol} 路由已解析；为避免验证请求意外创建或计费图片任务，本次未向上游发送 POST。`,
      error: null,
    }
  }

  let response: Response
  try {
    response = await fetch(target.endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${runtime.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ model: target.modelId }),
      signal: AbortSignal.timeout(20 * 1000),
      redirect: 'error',
    })
  } catch (error) {
    return {
      ok: false,
      attempted: true,
      ...target,
      status: null,
      contentType: null,
      parse: 'network-error',
      bodyPreview: null,
      error: error instanceof Error ? error.message : String(error),
    }
  }

  const contentType = response.headers.get('content-type')?.trim() || 'unknown'
  if (response.ok) {
    try { await response.body?.cancel() } catch { /* best effort */ }
    return {
      ok: false,
      attempted: true,
      ...target,
      status: response.status,
      contentType,
      parse: 'unexpected-success',
      bodyPreview: null,
      error: '上游意外接受了缺少 prompt 的验证请求；响应体已立即丢弃，未写入图库。为避免测试本身触发生图，本次不判定为通过。',
    }
  }

  const text = (await response.text()).trim()
  const bodyPreview = compactBodyPreview(text) || null
  let payload: Record<string, unknown> | null = null
  if (text) {
    try {
      payload = asRecord(JSON.parse(text))
    } catch {
      payload = null
    }
  }
  const message = probeErrorMessage(payload)
  const evidence = `${message} ${bodyPreview ?? ''}`.toLowerCase()
  const authRejected = response.status === 401 || response.status === 403
    || /(?:api[ _-]?key|authentication|authorization|unauthori[sz]ed|forbidden|鉴权|认证|密钥).{0,80}(?:invalid|missing|failed|expired|无效|缺失|失败|过期)/iu.test(evidence)
  const endpointRejected = response.status === 404 || response.status === 405
  const rateLimited = response.status === 429
  const serverFailed = response.status >= 500
  const modelRejected =
    /(?:model|模型).{0,80}(?:not found|does not exist|unknown|invalid|unsupported|unavailable|不存在|未知|无效|不支持|不可用)/iu.test(evidence)
    || /(?:invalid|unknown|unsupported|unavailable)\s+model/iu.test(evidence)
  const validationResponse = (response.status === 400 || response.status === 422) && payload !== null
  const ok = validationResponse && !authRejected && !endpointRejected && !rateLimited && !serverFailed && !modelRejected

  return {
    ok,
    attempted: true,
    ...target,
    status: response.status,
    contentType,
    parse: payload ? 'json' : text ? 'text' : 'empty',
    bodyPreview,
    error: ok ? null : message || bodyPreview || `生图验证请求返回 HTTP ${response.status}`,
  }
}

const aspectRatioToOpenAiSize = (value: string) => {
  const [rawW, rawH] = value.split(':')
  const width = Number(rawW)
  const height = Number(rawH)
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return '1024x1024'
  const ratio = width / height
  if (ratio > 1.15) return '1536x1024'
  if (ratio < 0.87) return '1024x1536'
  return '1024x1024'
}

const decodeBase64 = (value: string) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0))
const encodeBase64 = (bytes: Uint8Array) => {
  let binary = ''
  const chunk = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(bytes.length, offset + chunk)))
  }
  return btoa(binary)
}

const fetchImageUrl = async (url: string): Promise<{ bytes: Uint8Array; mediaType: string }> => {
  const parsed = parseSafeProviderBaseUrl(url)
  if (!parsed) throw new Error('生图 Provider 返回了不安全或不可公开访问的图片地址。')
  const response = await fetch(parsed, { redirect: 'error', signal: AbortSignal.timeout(45 * 1000) })
  if (!response.ok) throw new Error(`读取生图结果失败 ${response.status}`)
  const mediaType = response.headers.get('content-type')?.split(';')[0]?.trim() || 'image/png'
  if (!mediaType.startsWith('image/')) throw new Error('生图 Provider 返回的 URL 不是图片。')
  return { bytes: new Uint8Array(await response.arrayBuffer()), mediaType }
}

const fetchReferenceImage = async (reference: ImageReference) => {
  const url = reference.image_url.url
  const parsed = parseSafeProviderBaseUrl(url)
  if (!parsed) throw new Error('参考图地址不是安全的公网 HTTPS 地址。')
  const response = await fetch(parsed, { redirect: 'error', signal: AbortSignal.timeout(45 * 1000) })
  if (!response.ok) throw new Error(`读取参考图失败 ${response.status}`)
  const mediaType = response.headers.get('content-type')?.split(';')[0]?.trim() || 'image/png'
  if (!mediaType.startsWith('image/')) throw new Error('参考图地址返回的内容不是图片。')
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (bytes.byteLength > 12 * 1024 * 1024) throw new Error('单张参考图超过 12MB 安全上限。')
  return { bytes, mediaType }
}

const parseImagePayload = async (
  payload: Record<string, unknown>,
  upstream: ImageProviderProtocol,
  request: ImageGenerationResult['request'],
): Promise<ImageGenerationResult> => {
  const data = Array.isArray(payload.data) ? payload.data as Array<Record<string, unknown>> : []
  const first = data[0]
  if (!first) throw new Error('生图成功响应里没有 data[0]。')
  const usage = asRecord(payload.usage)
  const b64 = typeof first.b64_json === 'string' ? first.b64_json : ''
  if (b64) {
    return {
      bytes: decodeBase64(b64),
      mediaType: typeof first.media_type === 'string' ? first.media_type : 'image/png',
      usage,
      upstream,
      request,
    }
  }
  const url = typeof first.url === 'string' ? first.url : ''
  if (url) {
    const fetched = await fetchImageUrl(url)
    return { ...fetched, usage, upstream, request }
  }
  throw new Error('生图响应既没有 b64_json，也没有可读取的图片 URL。')
}

const decodeDataUri = (value: string): { bytes: Uint8Array; mediaType: string } | null => {
  const match = value.match(/^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=\s]+)$/iu)
  if (!match) return null
  return {
    mediaType: match[1].toLowerCase(),
    bytes: decodeBase64(match[2].replace(/\s+/gu, '')),
  }
}

const looksLikeBase64Image = (value: string) => {
  const compact = value.replace(/\s+/gu, '')
  return compact.length >= 64
    && compact.length % 4 === 0
    && /^[A-Za-z0-9+/]+={0,2}$/u.test(compact)
}

const findImageValue = (
  value: unknown,
  resultPaths: string[] = [],
  depth = 0,
): { kind: 'base64' | 'url' | 'data-uri'; value: string; mediaType?: string } | null => {
  if (depth === 0) {
    for (const path of resultPaths) {
      const candidate = getPath(value, path)
      const found = findImageValue(candidate, [], 1)
      if (found) return found
    }
  }
  if (depth > 6 || value == null) return null
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (/^data:image\//iu.test(trimmed)) return { kind: 'data-uri', value: trimmed }
    if (/^https:\/\//iu.test(trimmed)) return { kind: 'url', value: trimmed }
    return null
  }
  if (Array.isArray(value)) {
    for (const item of value.slice(0, 30)) {
      const found = findImageValue(item, [], depth + 1)
      if (found) return found
    }
    return null
  }
  const record = asRecord(value)
  if (!record) return null
  for (const key of ['b64_json', 'image_base64', 'base64', 'b64', 'data', 'dataB64']) {
    const raw = record[key]
    if (typeof raw === 'string' && raw.trim() && !/^https?:\/\//iu.test(raw.trim())) {
      return {
        kind: 'base64',
        value: raw.trim(),
        mediaType: typeof record.media_type === 'string'
          ? record.media_type
          : typeof record.mime_type === 'string'
            ? record.mime_type
            : undefined,
      }
    }
  }
  const imageRaw = record.image
  if (typeof imageRaw === 'string' && looksLikeBase64Image(imageRaw)) {
    return {
      kind: 'base64',
      value: imageRaw.replace(/\s+/gu, ''),
      mediaType: typeof record.media_type === 'string'
        ? record.media_type
        : typeof record.mime_type === 'string'
          ? record.mime_type
          : undefined,
    }
  }
  for (const key of ['image_url', 'output_url', 'result_url', 'url', 'uri']) {
    const raw = record[key]
    if (typeof raw === 'string' && raw.trim()) {
      const trimmed = raw.trim()
      if (/^data:image\//iu.test(trimmed)) return { kind: 'data-uri', value: trimmed }
      if (/^https:\/\//iu.test(trimmed)) return { kind: 'url', value: trimmed }
    }
  }
  for (const key of ['data', 'result', 'output', 'outputs', 'response', 'results', 'images', 'generated_images', 'generations_by_pk', 'image', 'artifacts', 'files', 'prediction']) {
    const found = findImageValue(record[key], [], depth + 1)
    if (found) return found
  }
  return null
}

const parseFlexibleImagePayload = async (
  payload: Record<string, unknown>,
  upstream: ImageProviderProtocol,
  request: ImageGenerationResult['request'],
  resultPaths: string[] = [],
): Promise<ImageGenerationResult | null> => {
  const found = findImageValue(payload, resultPaths)
  if (!found) return null
  const usage = asRecord(payload.usage) || asRecord(payload.usageMetadata)
  if (found.kind === 'url') {
    const fetched = await fetchImageUrl(found.value)
    return { ...fetched, usage, upstream, request }
  }
  if (found.kind === 'data-uri') {
    const decoded = decodeDataUri(found.value)
    if (!decoded) throw new Error('生图返回了无法解析的 data URI。')
    return { ...decoded, usage, upstream, request }
  }
  return {
    bytes: decodeBase64(found.value),
    mediaType: found.mediaType?.startsWith('image/') ? found.mediaType : 'image/png',
    usage,
    upstream,
    request,
  }
}

export const materializeImageTaskPayload = async (
  payload: Record<string, unknown>,
): Promise<ImageGenerationResult | null> => parseFlexibleImagePayload(
  payload,
  'task-media',
  {
    endpoint: 'provider-callback',
    status: 200,
    contentType: 'application/json',
  },
)

const safePathSegments = (path: string) => path
  .split('.')
  .map((segment) => segment.trim())
  .filter(Boolean)
  .slice(0, 10)

const getPath = (value: unknown, path: string): unknown => {
  let current: unknown = value
  for (const segment of safePathSegments(path)) {
    if (!current || typeof current !== 'object' || Array.isArray(current)) return undefined
    current = (current as Record<string, unknown>)[segment]
  }
  return current
}

const setPath = (target: Record<string, unknown>, path: string, value: unknown) => {
  const segments = safePathSegments(path)
  if (!segments.length) return
  let current = target
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index]
    if (segment === '__proto__' || segment === 'constructor' || segment === 'prototype') {
      throw new Error('Generic image 字段路径包含不安全段。')
    }
    if (index === segments.length - 1) {
      current[segment] = value
      return
    }
    const next = asRecord(current[segment]) ?? {}
    current[segment] = next
    current = next
  }
}

const readFirstPath = (payload: Record<string, unknown>, paths: string[], fallbackKeys: string[]) => {
  for (const path of paths) {
    const value = getPath(payload, path)
    if ((typeof value === 'string' || typeof value === 'number') && String(value).trim()) return String(value).trim()
  }
  const records = [payload]
  for (const key of ['data', 'result', 'output', 'response', 'task']) {
    const record = asRecord(payload[key])
    if (record) records.push(record)
  }
  for (const record of records) {
    for (const key of fallbackKeys) {
      const value = record[key]
      if ((typeof value === 'string' || typeof value === 'number') && String(value).trim()) return String(value).trim()
    }
  }
  return ''
}

const DEFAULT_TASK_SUCCESS_STATES = ['success', 'succeeded', 'completed', 'complete', 'done', 'finished']
const DEFAULT_TASK_FAILURE_STATES = ['fail', 'failed', 'failure', 'error', 'cancelled', 'canceled', 'rejected', 'expired']

const configuredTaskStates = (configured: string[] | undefined, fallback: string[]) =>
  new Set((configured?.length ? configured : fallback).map((value) => value.trim().toLowerCase()).filter(Boolean))

const buildAuthHeaders = (
  runtime: ImageProviderRuntime,
  options: ImageProtocolOptions,
  defaultMode: ImageAuthMode = 'bearer',
) => {
  const headers: Record<string, string> = {
    ...(options.staticHeaders ?? {}),
    Accept: options.responseMode === 'sse'
      ? 'text/event-stream, application/json'
      : options.responseMode === 'binary'
        ? 'image/*, application/octet-stream'
        : 'application/json, image/*',
  }
  const mode = options.authMode ?? defaultMode
  if (mode === 'none') return headers
  if (mode === 'x-api-key') {
    headers['x-api-key'] = runtime.apiKey
    return headers
  }
  if (mode === 'custom-header') {
    const name = options.authHeaderName?.trim() || ''
    if (
      !/^[A-Za-z0-9-]{1,80}$/u.test(name)
      || /^(?:host|content-length|connection|cookie|set-cookie|transfer-encoding)$/iu.test(name)
    ) {
      throw new Error('Generic image 自定义鉴权 Header 名无效或不安全。')
    }
    const prefix = options.authPrefix?.trim()
    headers[name] = prefix ? `${prefix} ${runtime.apiKey}` : runtime.apiKey
    return headers
  }
  const prefix = options.authPrefix?.trim() || 'Bearer'
  headers.Authorization = `${prefix} ${runtime.apiKey}`
  return headers
}

const aspectRatioDimensions = (value: string) => {
  const size = aspectRatioToOpenAiSize(value)
  const match = /^(\d+)x(\d+)$/u.exec(size)
  return {
    size,
    width: match ? Number(match[1]) : 1024,
    height: match ? Number(match[2]) : 1024,
  }
}

const buildReferenceValue = async (
  references: ImageReference[],
  shape: ReferenceShape,
) => {
  if (shape === 'objects') return references
  if (shape === 'urls' || shape === 'files') {
    return references.map((reference) => reference.image_url.url)
  }
  const encoded: Array<{ data: string; media_type: string }> = []
  for (const reference of references) {
    const image = await fetchReferenceImage(reference)
    encoded.push({
      data: encodeBase64(image.bytes),
      media_type: image.mediaType,
    })
  }
  if (shape === 'base64_strings') return encoded.map((item) => item.data)
  if (shape === 'data_urls') return encoded.map((item) => `data:${item.media_type};base64,${item.data}`)
  return encoded
}

const applyAspectFields = (
  target: Record<string, unknown>,
  options: ImageProtocolOptions,
  aspectRatio: string,
) => {
  const dimensions = aspectRatioDimensions(aspectRatio)
  if (options.aspectRatioField) {
    setPath(
      target,
      options.aspectRatioField,
      options.aspectRatioFormat === 'openai_size' ? dimensions.size : aspectRatio,
    )
  }
  if (options.widthField) setPath(target, options.widthField, dimensions.width)
  if (options.heightField) setPath(target, options.heightField, dimensions.height)
}

const hydrateImageRequestTemplate = async (
  value: unknown,
  target: ReturnType<typeof resolveImageProviderTarget>,
  request: ImageGenerationRequest,
): Promise<unknown> => {
  if (Array.isArray(value)) {
    return Promise.all(value.map((item) => hydrateImageRequestTemplate(item, target, request)))
  }
  const record = asRecord(value)
  if (record) {
    const out: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(record)) {
      out[key] = await hydrateImageRequestTemplate(item, target, request)
    }
    return out
  }
  if (typeof value !== 'string') return value

  const dimensions = aspectRatioDimensions(request.aspectRatio)
  const exact: Record<string, unknown> = {
    '{{model}}': target.modelId,
    '{{prompt}}': request.prompt,
    '{{aspect_ratio}}': request.aspectRatio,
    '{{size}}': dimensions.size,
    '{{width}}': dimensions.width,
    '{{height}}': dimensions.height,
    '{{reference_urls}}': request.references.map((reference) => reference.image_url.url),
    '{{reference_objects}}': request.references,
  }
  if (Object.prototype.hasOwnProperty.call(exact, value)) return exact[value]
  if (value === '{{reference_data_urls}}') {
    return buildReferenceValue(request.references, 'data_urls')
  }
  if (value === '{{reference_base64}}') {
    return buildReferenceValue(request.references, 'base64_strings')
  }

  return value
    .replace(/\{\{model\}\}/gu, target.modelId)
    .replace(/\{\{prompt\}\}/gu, request.prompt)
    .replace(/\{\{aspect_ratio\}\}/gu, request.aspectRatio)
    .replace(/\{\{size\}\}/gu, dimensions.size)
    .replace(/\{\{width\}\}/gu, String(dimensions.width))
    .replace(/\{\{height\}\}/gu, String(dimensions.height))
}


type HiapiNijiPromptConfig = {
  prompt: string
  aspectRatio: string
  version?: 'niji 7' | 'niji 8'
  speed?: 'relax' | 'fast'
  stylize?: number
  chaos?: number
  weird?: number
}

const isHiapiNijiRuntime = (
  runtime: ImageProviderRuntime,
  target: ReturnType<typeof resolveImageProviderTarget>,
) => {
  if (target.protocol !== 'task-media' || target.modelId.trim().toLowerCase() !== 'midjourney/niji') return false
  const providerName = normalizeProviderName(runtime.providerName)
  try {
    const host = new URL(runtime.baseUrl).hostname.toLowerCase()
    return providerName.includes('hiapi')
      || host === 'api.hiapi.ai'
      || host === 'api.hiapi.sh'
  } catch {
    return providerName.includes('hiapi')
  }
}

const parseHiapiNijiPrompt = (
  prompt: string,
  fallbackAspectRatio: string,
): HiapiNijiPromptConfig => {
  let cleaned = prompt
  const config: HiapiNijiPromptConfig = {
    prompt: '',
    aspectRatio: fallbackAspectRatio,
  }

  const takeNumber = (
    pattern: RegExp,
    key: 'stylize' | 'chaos' | 'weird',
    min: number,
    max: number,
  ) => {
    cleaned = cleaned.replace(pattern, (_match, rawValue: string) => {
      const value = Number(rawValue)
      if (!Number.isInteger(value) || value < min || value > max) {
        throw new Error(`HiAPI Niji 参数 ${key} 必须是 ${min}–${max} 的整数，请求已在本地停止。`)
      }
      config[key] = value
      return ' '
    })
  }

  takeNumber(/(?:^|\s)--(?:s|stylize)\s+(\d{1,4})(?=\s|$)/giu, 'stylize', 0, 1000)
  takeNumber(/(?:^|\s)--(?:c|chaos)\s+(\d{1,3})(?=\s|$)/giu, 'chaos', 0, 100)
  takeNumber(/(?:^|\s)--(?:w|weird)\s+(\d{1,4})(?=\s|$)/giu, 'weird', 0, 3000)

  cleaned = cleaned.replace(/(?:^|\s)--niji\s+([78])(?=\s|$)/giu, (_match, version: string) => {
    config.version = version === '7' ? 'niji 7' : 'niji 8'
    return ' '
  })
  cleaned = cleaned.replace(/(?:^|\s)--(fast|relax)(?=\s|$)/giu, (_match, speed: string) => {
    config.speed = speed.toLowerCase() === 'fast' ? 'fast' : 'relax'
    return ' '
  })
  cleaned = cleaned.replace(/(?:^|\s)--ar\s+(\d+:\d+)(?=\s|$)/giu, (_match, ratio: string) => {
    config.aspectRatio = ratio
    return ' '
  })
  // HiAPI's Niji task API has no Raw-mode field. Strip the native flag instead of
  // forwarding an invalid "--" sequence inside prompt.
  cleaned = cleaned.replace(/(?:^|\s)--raw(?=\s|$)/giu, ' ')

  const unknownNativeFlag = cleaned.match(/(?:^|\s)(--[a-z0-9-]+)/iu)?.[1]
  if (unknownNativeFlag) {
    throw new Error(`HiAPI Niji 不接受 prompt 内原生参数 ${unknownNativeFlag}；请使用结构化参数，请求已在本地停止。`)
  }

  const allowedRatios = new Set(['1:1', '16:9', '9:16'])
  if (!allowedRatios.has(config.aspectRatio)) {
    throw new Error(`HiAPI Niji 只支持 1:1、16:9、9:16；当前是 ${config.aspectRatio}，请求已在本地停止。`)
  }

  config.prompt = cleaned
    .replace(/[ \t]{2,}/gu, ' ')
    .replace(/[ \t]+\n/gu, '\n')
    .trim()

  if (!config.prompt) throw new Error('HiAPI Niji 的 prompt 不能为空。')
  if (config.prompt.length > 2000) throw new Error('HiAPI Niji 的 prompt 不能超过 2000 字符。')
  return config
}

const buildHiapiNijiTaskBody = async (
  target: ReturnType<typeof resolveImageProviderTarget>,
  request: ImageGenerationRequest,
  runtime: ImageProviderRuntime,
) => {
  const options = target.options
  const parsed = parseHiapiNijiPrompt(request.prompt, request.aspectRatio)
  const body: Record<string, unknown> = structuredClone(options.staticBody ?? {})

  setPath(body, options.modelField ?? 'model', target.modelId)
  setPath(body, options.promptField ?? 'input.prompt', parsed.prompt)
  setPath(body, options.aspectRatioField ?? 'input.size', parsed.aspectRatio)

  if (parsed.version) setPath(body, 'input.version', parsed.version)
  if (parsed.speed) setPath(body, 'input.speed', parsed.speed)
  if (parsed.stylize !== undefined) setPath(body, 'input.stylize', parsed.stylize)
  if (parsed.chaos !== undefined) setPath(body, 'input.chaos', parsed.chaos)
  if (parsed.weird !== undefined) setPath(body, 'input.weird', parsed.weird)

  if (request.references.length > 4) {
    throw new Error('HiAPI Niji 最多接受 4 张参考图，请求已在本地停止。')
  }
  if (request.references.length > 0) {
    const referenceUrls = await buildReferenceValue(request.references, 'urls')
    setPath(body, options.referenceField?.trim() || 'input.image_urls', referenceUrls)
  }

  if (runtime.callbackUrl && !Object.prototype.hasOwnProperty.call(body, 'callback')) {
    body.callback = { url: runtime.callbackUrl, when: 'final' }
  }
  return body
}

const buildJsonImageBody = async (
  target: ReturnType<typeof resolveImageProviderTarget>,
  request: ImageGenerationRequest,
  runtime?: ImageProviderRuntime,
) => {
  const options = target.options
  if (runtime && isHiapiNijiRuntime(runtime, target) && !options.requestTemplate) {
    return buildHiapiNijiTaskBody(target, request, runtime)
  }
  const templated = options.requestTemplate
    ? await hydrateImageRequestTemplate(structuredClone(options.requestTemplate), target, request)
    : null
  const body: Record<string, unknown> = asRecord(templated) ?? structuredClone(options.staticBody ?? {})

  if (!options.requestTemplate) {
    setPath(body, options.modelField ?? 'model', target.modelId)
    setPath(body, options.promptField ?? 'prompt', request.prompt)
    if (options.aspectRatioField || options.widthField || options.heightField) {
      applyAspectFields(body, options, request.aspectRatio)
    } else {
      setPath(body, 'aspect_ratio', request.aspectRatio)
    }
  } else {
    if (options.modelField) setPath(body, options.modelField, target.modelId)
    if (options.promptField) setPath(body, options.promptField, request.prompt)
    if (options.aspectRatioField || options.widthField || options.heightField) {
      applyAspectFields(body, options, request.aspectRatio)
    }
  }

  if (
    target.protocol === 'task-media'
    && runtime?.callbackUrl
    && !Object.prototype.hasOwnProperty.call(body, 'callback')
  ) {
    body.callback = { url: runtime.callbackUrl, when: 'final' }
  }

  if (request.references.length > 0 && !options.requestTemplate) {
    const shape = options.referenceShape ?? 'urls'
    const referenceValue = await buildReferenceValue(request.references, shape)
    if (options.referenceFieldTemplate) {
      const values = Array.isArray(referenceValue) ? referenceValue : [referenceValue]
      for (let index = 0; index < values.length; index += 1) {
        setPath(body, options.referenceFieldTemplate.replace(/\{index\}/gu, String(index)), values[index])
      }
    } else {
      const referenceField = options.referenceField?.trim() || (target.protocol === 'task-media' ? 'image_urls' : '')
      if (!referenceField) {
        throw new Error('当前 Generic HTTP 生图有参考图，但尚未配置 referenceField；请求已停止，参考图不会被静默丢弃。')
      }
      setPath(body, referenceField, referenceValue)
    }
  }
  return body
}

const appendFormValue = (form: FormData, key: string, value: unknown) => {
  if (!key) return
  if (value === null) {
    form.append(key, '')
    return
  }
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    form.append(key, String(value))
    return
  }
  form.append(key, JSON.stringify(value))
}

const buildMultipartImageBody = async (
  target: ReturnType<typeof resolveImageProviderTarget>,
  request: ImageGenerationRequest,
) => {
  const options = target.options
  const form = new FormData()
  for (const [key, value] of Object.entries(options.staticBody ?? {})) {
    appendFormValue(form, key, value)
  }
  appendFormValue(form, options.modelField ?? 'model', target.modelId)
  appendFormValue(form, options.promptField ?? 'prompt', request.prompt)

  const dimensions = aspectRatioDimensions(request.aspectRatio)
  if (options.aspectRatioField) {
    appendFormValue(
      form,
      options.aspectRatioField,
      options.aspectRatioFormat === 'openai_size' ? dimensions.size : request.aspectRatio,
    )
  }
  if (options.widthField) appendFormValue(form, options.widthField, dimensions.width)
  if (options.heightField) appendFormValue(form, options.heightField, dimensions.height)

  if (request.references.length > 0) {
    const referenceField = options.referenceField?.trim() || 'image'
    const shape = options.referenceShape ?? 'files'
    if (shape === 'files') {
      for (let index = 0; index < request.references.length; index += 1) {
        const image = await fetchReferenceImage(request.references[index])
        const extension = image.mediaType.split('/')[1]?.replace(/[^a-z0-9.+-]/giu, '') || 'png'
        const fieldName = options.referenceFieldTemplate
          ? options.referenceFieldTemplate.replace(/\{index\}/gu, String(index))
          : referenceField
        form.append(
          fieldName,
          new Blob([image.bytes], { type: image.mediaType }),
          `reference-${index + 1}.${extension}`,
        )
      }
    } else {
      const value = await buildReferenceValue(request.references, shape)
      appendFormValue(form, referenceField, value)
    }
  }
  return form
}

type FlexibleUpstreamResponse =
  | {
    kind: 'image'
    result: ImageGenerationResult
  }
  | {
    kind: 'json'
    payload: Record<string, unknown>
    request: ImageGenerationResult['request']
  }

const MAX_DIRECT_IMAGE_BYTES = 40 * 1024 * 1024

const parseSsePayload = (text: string) => {
  let lastPayload: Record<string, unknown> | null = null
  let imagePayload: Record<string, unknown> | null = null
  for (const line of text.split(/\r?\n/u)) {
    if (!line.startsWith('data:')) continue
    const raw = line.slice(5).trim()
    if (!raw || raw === '[DONE]') continue
    try {
      const parsed = asRecord(JSON.parse(raw))
      if (!parsed) continue
      lastPayload = parsed
      if (findImageValue(parsed)) imagePayload = parsed
    } catch {
      // Ignore non-JSON SSE keepalive/message lines.
    }
  }
  return imagePayload ?? lastPayload
}

const readFlexibleImageResponse = async (
  response: Response,
  endpoint: string,
  upstream: ImageProviderProtocol,
  options: ImageProtocolOptions,
): Promise<FlexibleUpstreamResponse> => {
  const contentType = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() || 'unknown'
  const request = {
    endpoint,
    status: response.status,
    contentType,
  }

  if (!response.ok) {
    const text = (await response.text()).trim()
    throw new Error(
      `生图上游错误 ${response.status} · endpoint=${endpoint} · content-type=${contentType} · body=${compactBodyPreview(text) || '(empty)'}`,
    )
  }

  const binaryMode =
    options.responseMode === 'binary'
    || contentType.startsWith('image/')
    || (contentType === 'application/octet-stream' && typeof options.binaryMediaType === 'string')

  if (binaryMode) {
    const declaredLength = Number(response.headers.get('content-length') ?? '')
    if (Number.isFinite(declaredLength) && declaredLength > MAX_DIRECT_IMAGE_BYTES) {
      throw new Error('生图上游图片响应超过 40MB 安全上限。')
    }
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.byteLength > MAX_DIRECT_IMAGE_BYTES) throw new Error('生图上游图片响应超过 40MB 安全上限。')
    const mediaType = contentType.startsWith('image/')
      ? contentType
      : options.binaryMediaType?.trim() || ''
    if (!mediaType.startsWith('image/')) {
      throw new Error('Generic HTTP 二进制响应缺少有效的 binaryMediaType=image/* 配置。')
    }
    return {
      kind: 'image',
      result: {
        bytes,
        mediaType,
        usage: null,
        upstream,
        request,
      },
    }
  }

  const sseMode = options.responseMode === 'sse' || contentType === 'text/event-stream'
  if (sseMode) {
    const text = await response.text()
    const payload = parseSsePayload(text)
    if (!payload) throw new Error('Generic HTTP SSE 响应没有可解析的 JSON data 事件。')
    return { kind: 'json', payload, request }
  }

  const text = await response.text()
  if (!text.trim()) {
    throw new Error(
      `生图上游返回空响应 · status=${response.status} · endpoint=${endpoint} · content-type=${contentType}`,
    )
  }
  let payload: unknown
  try {
    payload = JSON.parse(text)
  } catch {
    throw new Error(
      `生图上游返回非 JSON 成功响应 · status=${response.status} · endpoint=${endpoint} · content-type=${contentType} · body=${compactBodyPreview(text)}`,
    )
  }
  const record = asRecord(payload)
  if (!record) throw new Error('生图上游 JSON 结构无效。')
  return { kind: 'json', payload: record, request }
}

const buildGenericRequestBody = async (
  target: ReturnType<typeof resolveImageProviderTarget>,
  request: ImageGenerationRequest,
  runtime?: ImageProviderRuntime,
) => {
  if (target.options.requestMode === 'multipart') {
    return {
      body: await buildMultipartImageBody(target, request) as BodyInit,
      multipart: true,
    }
  }
  return {
    body: JSON.stringify(await buildJsonImageBody(target, request, runtime)) as BodyInit,
    multipart: false,
  }
}

const resolveSameOriginResponseEndpoint = (
  target: ReturnType<typeof resolveImageProviderTarget>,
  payload: Record<string, unknown>,
  paths: string[],
) => {
  const baseOrigin = new URL(target.endpoint).origin
  for (const path of paths) {
    const value = readFirstPath(payload, [path, `data.${path}`, `result.${path}`], [])
    if (!value) continue
    const parsed = parseSafeProviderBaseUrl(value)
    if (parsed && parsed.origin === baseOrigin) return parsed.toString()
  }
  return ''
}

const resolvePollEndpoint = (
  target: ReturnType<typeof resolveImageProviderTarget>,
  payload: Record<string, unknown>,
  taskId: string,
) => {
  const responsePaths = [
    ...(target.options.pollUrlPaths ?? []),
    'status_url', 'statusUrl', 'poll_url', 'pollUrl', 'task_url', 'taskUrl',
  ]
  const responseEndpoint = resolveSameOriginResponseEndpoint(target, payload, responsePaths)
  if (responseEndpoint) return responseEndpoint
  if (target.options.pollPathTemplate) {
    return sameOriginEndpoint(
      target.endpoint,
      expandEndpointTemplate(target.options.pollPathTemplate, target.modelId, taskId),
      '',
    )
  }
  return `${target.endpoint.replace(/\/+$/u, '')}/${encodeURIComponent(taskId)}`
}

const resolveResultEndpoint = (
  target: ReturnType<typeof resolveImageProviderTarget>,
  payload: Record<string, unknown>,
  taskId: string,
) => {
  const responsePaths = [
    ...(target.options.resultUrlPaths ?? []),
    'response_url', 'responseUrl', 'result_url', 'resultUrl',
  ]
  const responseEndpoint = resolveSameOriginResponseEndpoint(target, payload, responsePaths)
  if (responseEndpoint) return responseEndpoint
  if (target.options.resultPathTemplate) {
    return sameOriginEndpoint(
      target.endpoint,
      expandEndpointTemplate(target.options.resultPathTemplate, target.modelId, taskId),
      '',
    )
  }

  // Some queue APIs return only a status URL such as /jobs/{id}/status.
  // Once that task reports success, the parent task resource is a useful
  // same-origin fallback for providers that expose the final image there.
  const statusEndpoint = resolveSameOriginResponseEndpoint(
    target,
    payload,
    [
      ...(target.options.pollUrlPaths ?? []),
      'status_url', 'statusUrl', 'poll_url', 'pollUrl',
    ],
  )
  if (statusEndpoint) {
    const parsed = new URL(statusEndpoint)
    const resultPath = parsed.pathname.replace(/\/status\/?$/iu, '')
    if (resultPath !== parsed.pathname && resultPath) {
      parsed.pathname = resultPath
      return parsed.toString()
    }
  }

  return ''
}

const callJsonTaskProvider = async (
  runtime: ImageProviderRuntime,
  target: ReturnType<typeof resolveImageProviderTarget>,
  request: ImageGenerationRequest,
): Promise<ImageGenerationResult> => {
  let effectiveTarget = target
  let requestBody = await buildGenericRequestBody(effectiveTarget, request, runtime)
  const createHeaders = buildAuthHeaders(runtime, effectiveTarget.options)
  if (!requestBody.multipart) createHeaders['Content-Type'] = 'application/json'
  if (runtime.idempotencyKey) createHeaders['Idempotency-Key'] = runtime.idempotencyKey.slice(0, 255)

  let createResponse = await fetch(effectiveTarget.endpoint, {
    method: 'POST',
    headers: createHeaders,
    body: requestBody.body,
    signal: AbortSignal.timeout(30 * 1000),
    redirect: 'error',
  })

  // Many async image APIs use { model, input: { ... } } while others use a flat body.
  // Only retry after an explicit 400/422 schema rejection saying input must be an object,
  // so a successfully-created (billable) task is never submitted twice.
  if (
    effectiveTarget.protocol === 'task-media'
    && !effectiveTarget.options.requestTemplate
    && !effectiveTarget.options.promptField
    && (createResponse.status === 400 || createResponse.status === 422)
  ) {
    const rejectionText = await createResponse.clone().text()
    if (/\binput\b.{0,100}(?:must|should|expected|required).{0,60}(?:object|json)/iu.test(rejectionText)) {
      effectiveTarget = {
        ...effectiveTarget,
        options: {
          ...effectiveTarget.options,
          promptField: 'input.prompt',
          aspectRatioField: 'input.aspect_ratio',
          referenceField: 'input.image_urls',
        },
      }
      requestBody = await buildGenericRequestBody(effectiveTarget, request, runtime)
      const retryHeaders = buildAuthHeaders(runtime, effectiveTarget.options)
      if (!requestBody.multipart) retryHeaders['Content-Type'] = 'application/json'
      if (runtime.idempotencyKey) retryHeaders['Idempotency-Key'] = runtime.idempotencyKey.slice(0, 255)
      createResponse = await fetch(effectiveTarget.endpoint, {
        method: 'POST',
        headers: retryHeaders,
        body: requestBody.body,
        signal: AbortSignal.timeout(30 * 1000),
        redirect: 'error',
      })
    }
  }

  const created = await readFlexibleImageResponse(
    createResponse,
    effectiveTarget.endpoint,
    effectiveTarget.protocol,
    effectiveTarget.options,
  )
  if (created.kind === 'image') return created.result

  const successStates = configuredTaskStates(effectiveTarget.options.successStates, DEFAULT_TASK_SUCCESS_STATES)
  const failureStates = configuredTaskStates(effectiveTarget.options.failureStates, DEFAULT_TASK_FAILURE_STATES)
  const taskId = readFirstPath(
    created.payload,
    effectiveTarget.options.taskIdPaths ?? [],
    ['task_id', 'taskId', 'id', 'prediction_id', 'request_id'],
  )
  const initialStatus = readFirstPath(
    created.payload,
    effectiveTarget.options.statusPaths ?? [],
    ['status', 'state'],
  ).toLowerCase()

  if (taskId && runtime.onTaskCreated) {
    await runtime.onTaskCreated(taskId, initialStatus || 'submitted')
  }

  if (!taskId || successStates.has(initialStatus) || !initialStatus) {
    const immediate = await parseFlexibleImagePayload(
      created.payload,
      effectiveTarget.protocol,
      created.request,
      effectiveTarget.options.resultPaths ?? [],
    )
    if (immediate) return immediate
  }

  if (!taskId) {
    throw new Error(`${effectiveTarget.protocol} 创建响应没有 task id，也没有图片结果 · body=${compactBodyPreview(JSON.stringify(created.payload))}`)
  }
  if (failureStates.has(initialStatus)) {
    throw new Error(`${effectiveTarget.protocol} 任务创建后立即失败 · task=${taskId} · status=${initialStatus}`)
  }

  const createdResultEndpoint = resolveResultEndpoint(effectiveTarget, created.payload, taskId)
  const pollEndpoint = resolvePollEndpoint(effectiveTarget, created.payload, taskId)
  const pollIntervalMs = Number.isFinite(runtime.taskPollIntervalMs)
    ? Math.max(0, Math.min(10_000, Number(runtime.taskPollIntervalMs)))
    : 1500
  const maxPollAttempts = Number.isFinite(runtime.taskMaxPollAttempts)
    ? Math.max(1, Math.min(120, Math.trunc(Number(runtime.taskMaxPollAttempts))))
    : 40
  let lastStatus = initialStatus || 'submitted'

  for (let attempt = 0; attempt < maxPollAttempts; attempt += 1) {
    if (pollIntervalMs > 0) await new Promise((resolve) => setTimeout(resolve, pollIntervalMs))
    const pollHeaders = buildAuthHeaders(runtime, effectiveTarget.options)
    const pollMethod = effectiveTarget.options.pollMethod ?? 'GET'
    const pollInit: RequestInit = {
      method: pollMethod,
      headers: pollHeaders,
      signal: AbortSignal.timeout(20 * 1000),
      redirect: 'error',
    }
    if (pollMethod === 'POST') {
      pollHeaders['Content-Type'] = 'application/json'
      const pollBody: Record<string, unknown> = {}
      setPath(pollBody, effectiveTarget.options.pollTaskIdField ?? 'task_id', taskId)
      pollInit.body = JSON.stringify(pollBody)
    }

    const pollResponse = await fetch(pollEndpoint, pollInit)
    const polled = await readFlexibleImageResponse(
      pollResponse,
      pollEndpoint,
      effectiveTarget.protocol,
      effectiveTarget.options,
    )
    if (polled.kind === 'image') return polled.result

    lastStatus = readFirstPath(
      polled.payload,
      effectiveTarget.options.statusPaths ?? [],
      ['status', 'state'],
    ).toLowerCase() || lastStatus

    const image = await parseFlexibleImagePayload(
      polled.payload,
      effectiveTarget.protocol,
      polled.request,
      effectiveTarget.options.resultPaths ?? [],
    )
    if (image) return image

    if (failureStates.has(lastStatus)) {
      throw new Error(`${effectiveTarget.protocol} 生图失败 · task=${taskId} · status=${lastStatus} · body=${compactBodyPreview(JSON.stringify(polled.payload))}`)
    }
    if (successStates.has(lastStatus)) {
      const taskError = probeErrorMessage(polled.payload)
      if (taskError) {
        throw new Error(`${effectiveTarget.protocol} 生图完成状态包含错误 · task=${taskId} · error=${taskError}`)
      }
      const resultEndpoint = resolveResultEndpoint(effectiveTarget, polled.payload, taskId)
        || createdResultEndpoint
      if (resultEndpoint) {
        const resultHeaders = buildAuthHeaders(runtime, effectiveTarget.options)
        const resultMethod = effectiveTarget.options.resultMethod ?? 'GET'
        const resultResponse = await fetch(resultEndpoint, {
          method: resultMethod,
          headers: resultHeaders,
          signal: AbortSignal.timeout(20 * 1000),
          redirect: 'error',
        })
        const resultPayload = await readFlexibleImageResponse(
          resultResponse,
          resultEndpoint,
          effectiveTarget.protocol,
          effectiveTarget.options,
        )
        if (resultPayload.kind === 'image') return resultPayload.result
        const resultImage = await parseFlexibleImagePayload(
          resultPayload.payload,
          effectiveTarget.protocol,
          resultPayload.request,
          effectiveTarget.options.resultPaths ?? [],
        )
        if (resultImage) return resultImage
        throw new Error(`${effectiveTarget.protocol} result endpoint 已返回但没有可读取图片 · task=${taskId} · body=${compactBodyPreview(JSON.stringify(resultPayload.payload))}`)
      }
      throw new Error(`${effectiveTarget.protocol} 已完成但响应里没有可读取图片 · task=${taskId} · body=${compactBodyPreview(JSON.stringify(polled.payload))}`)
    }
  }

  const waitedSeconds = Math.round((maxPollAttempts * pollIntervalMs) / 1000)
  throw new Error(`${effectiveTarget.protocol} 轮询超时 · task=${taskId} · last_status=${lastStatus} · waited≈${waitedSeconds}s`)
}

const parseGeminiImageResponse = (
  payload: Record<string, unknown>,
  request: ImageGenerationResult['request'],
): ImageGenerationResult => {
  const candidates = Array.isArray(payload.candidates) ? payload.candidates : []
  for (const candidate of candidates) {
    const content = asRecord(asRecord(candidate)?.content)
    const parts = Array.isArray(content?.parts) ? content.parts : []
    for (const part of parts) {
      const row = asRecord(part)
      const inline = asRecord(row?.inlineData) || asRecord(row?.inline_data)
      const data = typeof inline?.data === 'string' ? inline.data : ''
      const mediaType = typeof inline?.mimeType === 'string'
        ? inline.mimeType
        : typeof inline?.mime_type === 'string'
          ? inline.mime_type
          : 'image/png'
      if (data && mediaType.startsWith('image/')) {
        return {
          bytes: decodeBase64(data),
          mediaType,
          usage: asRecord(payload.usageMetadata),
          upstream: 'gemini-native-image',
          request,
        }
      }
    }
  }
  throw new Error(`Gemini 生图响应没有图片 inlineData · body=${compactBodyPreview(JSON.stringify(payload))}`)
}

const callGeminiImageProvider = async (
  runtime: ImageProviderRuntime,
  target: ReturnType<typeof resolveImageProviderTarget>,
  request: ImageGenerationRequest,
): Promise<ImageGenerationResult> => {
  const parts: Array<Record<string, unknown>> = [{ text: request.prompt }]
  for (const reference of request.references) {
    const image = await fetchReferenceImage(reference)
    parts.push({
      inlineData: {
        mimeType: image.mediaType,
        data: encodeBase64(image.bytes),
      },
    })
  }
  const response = await fetch(target.endpoint, {
    method: 'POST',
    headers: {
      'x-goog-api-key': runtime.apiKey,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: {
        responseModalities: ['TEXT', 'IMAGE'],
        imageConfig: { aspectRatio: request.aspectRatio },
      },
    }),
    signal: AbortSignal.timeout(110 * 1000),
    redirect: 'error',
  })
  const parsed = await readImageJsonResponse(response, target.endpoint)
  return parseGeminiImageResponse(parsed.payload, parsed.request)
}

const callOpenAiImageEdit = async (
  runtime: ImageProviderRuntime,
  target: ReturnType<typeof resolveImageProviderTarget>,
  request: ImageGenerationRequest,
): Promise<ImageGenerationResult> => {
  const endpoint = sameOriginEndpoint(getImageApiRoot(runtime.baseUrl), target.options.editPath, 'images/edits')
  const form = new FormData()
  form.append('model', target.modelId)
  form.append('prompt', request.prompt)
  form.append('size', aspectRatioToOpenAiSize(request.aspectRatio))
  form.append('n', '1')
  const multiple = request.references.length > 1
  for (let index = 0; index < request.references.length; index += 1) {
    const image = await fetchReferenceImage(request.references[index])
    const extension = image.mediaType.split('/')[1]?.replace(/[^a-z0-9.+-]/giu, '') || 'png'
    const blob = new Blob([image.bytes], { type: image.mediaType })
    form.append(multiple ? 'image[]' : 'image', blob, `reference-${index + 1}.${extension}`)
  }
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${runtime.apiKey}` },
    body: form,
    signal: AbortSignal.timeout(110 * 1000),
    redirect: 'error',
  })
  const parsed = await readImageJsonResponse(response, endpoint)
  return parseImagePayload(parsed.payload, 'openai-compatible-images', parsed.request)
}

export const callImageProvider = async (
  runtime: ImageProviderRuntime,
  request: ImageGenerationRequest,
): Promise<ImageGenerationResult> => {
  const target = resolveImageProviderTarget(runtime)
  const modelId = target.modelId

  if (target.protocol === 'task-media' || target.protocol === 'generic-json-image') {
    return callJsonTaskProvider(runtime, target, request)
  }
  if (target.protocol === 'gemini-native-image') {
    return callGeminiImageProvider(runtime, target, request)
  }
  if (target.protocol === 'openrouter-unified-images') {
    const body: Record<string, unknown> = {
      model: modelId,
      prompt: request.prompt,
      aspect_ratio: request.aspectRatio,
    }
    if (request.references.length > 0) body.input_references = request.references
    const endpoint = target.endpoint
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${runtime.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(110 * 1000),
      redirect: 'error',
    })
    const parsed = await readImageJsonResponse(response, endpoint)
    return parseImagePayload(
      parsed.payload,
      'openrouter-unified-images',
      parsed.request,
    )
  }

  if (request.references.length > 0) {
    return callOpenAiImageEdit(runtime, target, request)
  }

  const endpoint = target.endpoint
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${runtime.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: modelId,
      prompt: request.prompt,
      size: aspectRatioToOpenAiSize(request.aspectRatio),
      n: 1,
    }),
    signal: AbortSignal.timeout(110 * 1000),
    redirect: 'error',
  })
  const parsed = await readImageJsonResponse(response, endpoint)
  return parseImagePayload(
    parsed.payload,
    'openai-compatible-images',
    parsed.request,
  )
}
