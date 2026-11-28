import { getProviderApiRoot, normalizeModelIdForProvider } from './provider-protocol.ts'
import { parseSafeProviderBaseUrl } from './provider-security.ts'

type ImageReference = {
  type: 'image_url'
  image_url: { url: string }
}

export type ImageProtocolPreference = 'auto' | 'openrouter' | 'openai' | 'task'

export type ImageProviderRuntime = {
  providerName: string
  baseUrl: string
  apiKey: string
  modelId: string
  protocol?: ImageProtocolPreference
  taskPollIntervalMs?: number
  taskMaxPollAttempts?: number
}

export type ImageGenerationRequest = {
  prompt: string
  aspectRatio: string
  references: ImageReference[]
}

export type ImageGenerationResult = {
  bytes: Uint8Array
  mediaType: string
  usage: Record<string, unknown> | null
  upstream: 'openrouter-unified-images' | 'openai-compatible-images' | 'task-media'
  request: {
    endpoint: string
    status: number
    contentType: string
  }
}

const normalizeProviderName = (value: string) => value.trim().toLowerCase()

const getImageApiRoot = (baseUrl: string) => getProviderApiRoot(baseUrl)
  .replace(/\/images\/generations$/i, '')
  .replace(/\/images$/i, '')

const getTaskEndpoint = (baseUrl: string) => {
  const trimmed = baseUrl.trim().replace(/\/+$/u, '')
  if (/\/tasks$/iu.test(trimmed)) return trimmed
  return `${getProviderApiRoot(baseUrl).replace(/\/+$/u, '')}/tasks`
}

const compactBodyPreview = (value: string) =>
  value.replace(/\s+/gu, ' ').trim().slice(0, 800)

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

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error(
      `生图上游 JSON 结构无效 · status=${response.status} · endpoint=${endpoint} · content-type=${contentType} · body=${preview}`,
    )
  }
  return {
    payload: payload as Record<string, unknown>,
    request: {
      endpoint,
      status: response.status,
      contentType,
    },
  }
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


export type ImageProviderProtocol = 'openrouter-unified-images' | 'openai-compatible-images' | 'task-media'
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
  const modelId = normalizeModelIdForProvider(runtime.modelId, runtime.providerName)
  const autoTask = preference === 'auto' && /\/tasks\/?$/iu.test(runtime.baseUrl.trim())
  const protocol: ImageProviderProtocol = preference === 'task' || autoTask
    ? 'task-media'
    : preference === 'openrouter'
      ? 'openrouter-unified-images'
      : preference === 'openai'
        ? 'openai-compatible-images'
        : isOpenRouterRuntime(runtime)
          ? 'openrouter-unified-images'
          : 'openai-compatible-images'
  if (protocol === 'task-media') {
    return { endpoint: getTaskEndpoint(runtime.baseUrl), protocol, modelId }
  }
  const apiRoot = getImageApiRoot(runtime.baseUrl)
  const endpoint = protocol === 'openrouter-unified-images'
    ? `${apiRoot}/images`
    : `${apiRoot}/images/generations`
  return { endpoint, protocol, modelId }
}

const probeErrorMessage = (payload: Record<string, unknown> | null): string => {
  if (!payload) return ''
  const error = payload.error
  if (typeof error === 'string') return error.trim()
  if (error && typeof error === 'object' && !Array.isArray(error)) {
    const row = error as Record<string, unknown>
    if (typeof row.message === 'string') return row.message.trim()
  }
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
  if (target.protocol === 'task-media') {
    return {
      ok: true,
      attempted: false,
      ...target,
      status: null,
      contentType: null,
      parse: 'routing-only',
      bodyPreview: 'Task 协议已解析；为避免验证请求意外创建或计费任务，本次未向上游发送 POST。',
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
      // Deliberately omit prompt. A compatible image endpoint should reject this
      // before generation, letting us validate routing/auth/protocol without making an image.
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
    try { await response.body?.cancel() } catch { /* best effort: never buffer an unexpected image */ }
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
      const parsed = JSON.parse(text) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        payload = parsed as Record<string, unknown>
      }
    } catch {
      // A text/HTML error is still useful diagnostics, but not a protocol-level pass.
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
    error: ok
      ? null
      : message || bodyPreview || `生图验证请求返回 HTTP ${response.status}`,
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

const fetchImageUrl = async (url: string): Promise<{ bytes: Uint8Array; mediaType: string }> => {
  const parsed = parseSafeProviderBaseUrl(url)
  if (!parsed) throw new Error('生图 Provider 返回了不安全或不可公开访问的图片地址。')
  const response = await fetch(parsed, { redirect: 'error', signal: AbortSignal.timeout(45 * 1000) })
  if (!response.ok) throw new Error(`读取生图结果失败 ${response.status}`)
  const mediaType = response.headers.get('content-type')?.split(';')[0]?.trim() || 'image/png'
  if (!mediaType.startsWith('image/')) throw new Error('生图 Provider 返回的 URL 不是图片。')
  return { bytes: new Uint8Array(await response.arrayBuffer()), mediaType }
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null

const collectTaskRecords = (payload: Record<string, unknown>) => {
  const records: Record<string, unknown>[] = [payload]
  for (const key of ['data', 'result', 'output', 'response', 'task']) {
    const record = asRecord(payload[key])
    if (record) records.push(record)
  }
  return records
}

const readTaskId = (payload: Record<string, unknown>) => {
  for (const record of collectTaskRecords(payload)) {
    for (const key of ['task_id', 'taskId', 'id']) {
      const value = record[key]
      if ((typeof value === 'string' || typeof value === 'number') && String(value).trim()) {
        return String(value).trim()
      }
    }
  }
  return ''
}

const readTaskStatus = (payload: Record<string, unknown>) => {
  for (const record of collectTaskRecords(payload)) {
    for (const key of ['status', 'state']) {
      const value = record[key]
      if (typeof value === 'string' && value.trim()) return value.trim().toLowerCase()
    }
  }
  return ''
}

const readTaskPollUrl = (payload: Record<string, unknown>, taskEndpoint: string) => {
  const taskOrigin = new URL(taskEndpoint).origin
  for (const record of collectTaskRecords(payload)) {
    for (const key of ['status_url', 'statusUrl', 'poll_url', 'pollUrl', 'task_url', 'taskUrl']) {
      const value = record[key]
      if (typeof value !== 'string' || !value.trim()) continue
      const parsed = parseSafeProviderBaseUrl(value.trim())
      if (parsed && parsed.origin === taskOrigin) return parsed.toString()
    }
  }
  return ''
}

const TASK_SUCCESS_STATES = new Set(['success', 'succeeded', 'completed', 'complete', 'done', 'finished'])
const TASK_FAILURE_STATES = new Set(['failed', 'failure', 'error', 'cancelled', 'canceled', 'rejected', 'expired'])

const decodeDataUri = (value: string): { bytes: Uint8Array; mediaType: string } | null => {
  const match = value.match(/^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=\s]+)$/iu)
  if (!match) return null
  return {
    mediaType: match[1].toLowerCase(),
    bytes: decodeBase64(match[2].replace(/\s+/gu, '')),
  }
}

const findTaskImageValue = (
  value: unknown,
  depth = 0,
): { kind: 'base64' | 'url' | 'data-uri'; value: string; mediaType?: string } | null => {
  if (depth > 5 || value == null) return null
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (/^data:image\//iu.test(trimmed)) return { kind: 'data-uri', value: trimmed }
    if (/^https:\/\//iu.test(trimmed)) return { kind: 'url', value: trimmed }
    return null
  }
  if (Array.isArray(value)) {
    for (const item of value.slice(0, 20)) {
      const found = findTaskImageValue(item, depth + 1)
      if (found) return found
    }
    return null
  }
  const record = asRecord(value)
  if (!record) return null

  for (const key of ['b64_json', 'image_base64', 'base64', 'b64']) {
    const raw = record[key]
    if (typeof raw === 'string' && raw.trim()) {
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
  for (const key of ['image_url', 'output_url', 'result_url', 'url']) {
    const raw = record[key]
    if (typeof raw === 'string' && raw.trim()) {
      const trimmed = raw.trim()
      if (/^data:image\//iu.test(trimmed)) return { kind: 'data-uri', value: trimmed }
      if (/^https:\/\//iu.test(trimmed)) return { kind: 'url', value: trimmed }
    }
  }
  for (const key of ['data', 'result', 'output', 'response', 'images', 'image', 'artifacts', 'files']) {
    const found = findTaskImageValue(record[key], depth + 1)
    if (found) return found
  }
  return null
}

const parseTaskImagePayload = async (
  payload: Record<string, unknown>,
  request: ImageGenerationResult['request'],
): Promise<ImageGenerationResult | null> => {
  const found = findTaskImageValue(payload)
  if (!found) return null
  const usage = payload.usage && typeof payload.usage === 'object'
    ? payload.usage as Record<string, unknown>
    : null
  if (found.kind === 'url') {
    const fetched = await fetchImageUrl(found.value)
    return { ...fetched, usage, upstream: 'task-media', request }
  }
  if (found.kind === 'data-uri') {
    const decoded = decodeDataUri(found.value)
    if (!decoded) throw new Error('Task 生图返回了无法解析的 data URI。')
    return { ...decoded, usage, upstream: 'task-media', request }
  }
  return {
    bytes: decodeBase64(found.value),
    mediaType: found.mediaType?.startsWith('image/') ? found.mediaType : 'image/png',
    usage,
    upstream: 'task-media',
    request,
  }
}

const taskPayloadPreview = (payload: Record<string, unknown>) => {
  try {
    return compactBodyPreview(JSON.stringify(payload))
  } catch {
    return '(unserializable task payload)'
  }
}

const callTaskImageProvider = async (
  runtime: ImageProviderRuntime,
  target: ReturnType<typeof resolveImageProviderTarget>,
  request: ImageGenerationRequest,
): Promise<ImageGenerationResult> => {
  if (request.references.length > 0) {
    throw new Error('当前 Task 生图 adapter 尚未确认参考图字段；为避免静默丢图，已停止本次请求。')
  }
  const response = await fetch(target.endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${runtime.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: target.modelId,
      prompt: request.prompt,
      aspect_ratio: request.aspectRatio,
    }),
    signal: AbortSignal.timeout(30 * 1000),
    redirect: 'error',
  })
  const created = await readImageJsonResponse(response, target.endpoint)
  const taskId = readTaskId(created.payload)
  const initialStatus = readTaskStatus(created.payload)
  if (!taskId || TASK_SUCCESS_STATES.has(initialStatus)) {
    const immediate = await parseTaskImagePayload(created.payload, created.request)
    if (immediate) return immediate
  }
  if (!taskId) {
    throw new Error(`Task 生图创建响应没有 task id，也没有图片结果 · body=${taskPayloadPreview(created.payload)}`)
  }
  if (TASK_FAILURE_STATES.has(initialStatus)) {
    throw new Error(`Task 生图任务创建后立即失败 · task=${taskId} · status=${initialStatus} · body=${taskPayloadPreview(created.payload)}`)
  }

  const pollEndpoint = readTaskPollUrl(created.payload, target.endpoint)
    || `${target.endpoint.replace(/\/+$/u, '')}/${encodeURIComponent(taskId)}`
  const pollIntervalMs = Number.isFinite(runtime.taskPollIntervalMs)
    ? Math.max(0, Math.min(10_000, Number(runtime.taskPollIntervalMs)))
    : 1500
  const maxPollAttempts = Number.isFinite(runtime.taskMaxPollAttempts)
    ? Math.max(1, Math.min(120, Math.trunc(Number(runtime.taskMaxPollAttempts))))
    : 40
  let lastStatus = initialStatus || 'submitted'
  for (let attempt = 0; attempt < maxPollAttempts; attempt += 1) {
    if (pollIntervalMs > 0) await new Promise((resolve) => setTimeout(resolve, pollIntervalMs))
    const pollResponse = await fetch(pollEndpoint, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${runtime.apiKey}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(20 * 1000),
      redirect: 'error',
    })
    const polled = await readImageJsonResponse(pollResponse, pollEndpoint)
    lastStatus = readTaskStatus(polled.payload) || lastStatus
    if (TASK_SUCCESS_STATES.has(lastStatus) || !readTaskStatus(polled.payload)) {
      const image = await parseTaskImagePayload(polled.payload, polled.request)
      if (image) return image
    }
    if (TASK_FAILURE_STATES.has(lastStatus)) {
      throw new Error(`Task 生图失败 · task=${taskId} · status=${lastStatus} · body=${taskPayloadPreview(polled.payload)}`)
    }
    if (TASK_SUCCESS_STATES.has(lastStatus)) {
      throw new Error(`Task 生图已完成但响应里没有可读取图片 · task=${taskId} · body=${taskPayloadPreview(polled.payload)}`)
    }
  }
  const waitedSeconds = Math.round((maxPollAttempts * pollIntervalMs) / 1000)
  throw new Error(`Task 生图轮询超时 · task=${taskId} · last_status=${lastStatus} · waited≈${waitedSeconds}s`)
}

const parseImagePayload = async (
  payload: Record<string, unknown>,
  upstream: ImageGenerationResult['upstream'],
  request: ImageGenerationResult['request'],
): Promise<ImageGenerationResult> => {
  const data = Array.isArray(payload.data) ? payload.data as Array<Record<string, unknown>> : []
  const first = data[0]
  if (!first) throw new Error('生图成功响应里没有 data[0]。')
  const usage = payload.usage && typeof payload.usage === 'object'
    ? payload.usage as Record<string, unknown>
    : null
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

export const callImageProvider = async (
  runtime: ImageProviderRuntime,
  request: ImageGenerationRequest,
): Promise<ImageGenerationResult> => {
  const target = resolveImageProviderTarget(runtime)
  const modelId = target.modelId
  if (target.protocol === 'task-media') {
    return callTaskImageProvider(runtime, target, request)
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
    throw new Error('当前 Provider 已支持独立生图，但参考图编辑仍需要对应 Provider 的 image-edit adapter；请暂时改用 OpenRouter 生图 Provider。')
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
