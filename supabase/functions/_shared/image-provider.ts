import { getProviderApiRoot, normalizeModelIdForProvider } from './provider-protocol.ts'
import { parseSafeProviderBaseUrl } from './provider-security.ts'

type ImageReference = {
  type: 'image_url'
  image_url: { url: string }
}

export type ImageMediaProtocol = 'auto' | 'openrouter' | 'openai_compatible' | 'task'

export type ImageProviderRuntime = {
  providerName: string
  baseUrl: string
  apiKey: string
  modelId: string
  mediaProtocol?: string | null
  taskPollIntervalMs?: number
  taskMaxPollAttempts?: number
}

export type ImageGenerationRequest = {
  prompt: string
  aspectRatio: string
  references: ImageReference[]
}

export type ImageProviderProtocol = 'openrouter-unified-images' | 'openai-compatible-images' | 'task-media'

export type ImageGenerationResult = {
  bytes: Uint8Array
  mediaType: string
  usage: Record<string, unknown> | null
  upstream: ImageProviderProtocol
  request: {
    endpoint: string
    status: number
    contentType: string
    taskId?: string | null
    taskStatus?: string | null
  }
}

const normalizeProviderName = (value: string) => value.trim().toLowerCase()

const normalizeMediaProtocol = (value: string | null | undefined): ImageMediaProtocol => {
  const normalized = String(value ?? '').trim().toLowerCase()
  if (normalized === 'openrouter') return 'openrouter'
  if (normalized === 'openai_compatible' || normalized === 'openai-compatible' || normalized === 'openai') {
    return 'openai_compatible'
  }
  if (normalized === 'task' || normalized === 'tasks') return 'task'
  return 'auto'
}

const getImageApiRoot = (baseUrl: string) => getProviderApiRoot(baseUrl)
  .replace(/\/images\/generations$/i, '')
  .replace(/\/images$/i, '')

const getTaskEndpoint = (baseUrl: string) => {
  const apiRoot = getImageApiRoot(baseUrl).replace(/\/$/u, '')
  return /\/tasks$/iu.test(apiRoot) ? apiRoot : `${apiRoot}/tasks`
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

export type ImageProviderProbeResult = {
  ok: boolean
  endpoint: string
  protocol: ImageProviderProtocol
  modelId: string
  status: number | null
  contentType: string | null
  parse: 'json' | 'text' | 'empty' | 'unexpected-success' | 'network-error'
  bodyPreview: string | null
  taskId: string | null
  taskStatus: string | null
  error: string | null
}

export const resolveImageProviderTarget = (runtime: ImageProviderRuntime) => {
  const apiRoot = getImageApiRoot(runtime.baseUrl)
  const modelId = normalizeModelIdForProvider(runtime.modelId, runtime.providerName)
  const configured = normalizeMediaProtocol(runtime.mediaProtocol)
  const protocol: ImageProviderProtocol = configured === 'task'
    ? 'task-media'
    : configured === 'openrouter'
      ? 'openrouter-unified-images'
      : configured === 'openai_compatible'
        ? 'openai-compatible-images'
        : isOpenRouterRuntime(runtime)
          ? 'openrouter-unified-images'
          : 'openai-compatible-images'
  const endpoint = protocol === 'task-media'
    ? getTaskEndpoint(runtime.baseUrl)
    : protocol === 'openrouter-unified-images'
      ? `${apiRoot}/images`
      : `${apiRoot}/images/generations`
  return { endpoint, protocol, modelId }
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null

const nestedRecord = (payload: Record<string, unknown>, key: string) => asRecord(payload[key])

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

const extractTaskId = (payload: Record<string, unknown>): string | null => {
  const candidates = [
    payload.id,
    payload.task_id,
    payload.taskId,
    nestedRecord(payload, 'data')?.id,
    nestedRecord(payload, 'data')?.task_id,
    nestedRecord(payload, 'data')?.taskId,
    nestedRecord(payload, 'result')?.id,
    nestedRecord(payload, 'result')?.task_id,
  ]
  const found = candidates.find((value) =>
    (typeof value === 'string' && value.trim().length > 0)
    || (typeof value === 'number' && Number.isFinite(value))
  )
  return found == null ? null : String(found).trim()
}

const extractTaskStatus = (payload: Record<string, unknown>): string | null => {
  const candidates = [
    payload.status,
    payload.state,
    nestedRecord(payload, 'data')?.status,
    nestedRecord(payload, 'data')?.state,
    nestedRecord(payload, 'result')?.status,
    nestedRecord(payload, 'result')?.state,
  ]
  const found = candidates.find((value) => typeof value === 'string' && value.trim().length > 0)
  return typeof found === 'string' ? found.trim() : null
}

const normalizeTaskStatus = (value: string | null): 'pending' | 'success' | 'failed' | 'unknown' => {
  const normalized = String(value ?? '').trim().toLowerCase().replace(/[\s_-]+/gu, '')
  if (!normalized) return 'unknown'
  if ([
    'queued', 'queue', 'pending', 'submitted', 'created', 'waiting', 'wait',
    'processing', 'process', 'running', 'inprogress', 'notstart', 'notstarted',
  ].includes(normalized)) return 'pending'
  if (['success', 'succeeded', 'completed', 'complete', 'done', 'finished', 'finish'].includes(normalized)) {
    return 'success'
  }
  if ([
    'failed', 'failure', 'error', 'errored', 'cancelled', 'canceled',
    'rejected', 'expired', 'timeout', 'timedout',
  ].includes(normalized)) return 'failed'
  return 'unknown'
}

const extractTaskError = (payload: Record<string, unknown>): string => {
  const direct = probeErrorMessage(payload)
  if (direct) return direct
  for (const containerKey of ['data', 'result', 'output']) {
    const container = nestedRecord(payload, containerKey)
    const nested = probeErrorMessage(container)
    if (nested) return nested
  }
  return ''
}

const extractTaskPollUrl = (payload: Record<string, unknown>, taskEndpoint: string): string | null => {
  const data = nestedRecord(payload, 'data')
  const result = nestedRecord(payload, 'result')
  const candidates = [
    payload.status_url,
    payload.poll_url,
    payload.url,
    data?.status_url,
    data?.poll_url,
    result?.status_url,
    result?.poll_url,
  ]
  const endpointUrl = new URL(taskEndpoint)
  for (const value of candidates) {
    if (typeof value !== 'string' || !value.trim()) continue
    const parsed = parseSafeProviderBaseUrl(value.trim())
    if (parsed && parsed.origin === endpointUrl.origin) return parsed.toString()
  }
  return null
}

export const probeImageProvider = async (
  runtime: ImageProviderRuntime,
): Promise<ImageProviderProbeResult> => {
  const target = resolveImageProviderTarget(runtime)
  let response: Response
  try {
    const validationOnlyTaskProbe = target.protocol === 'task-media'
    response = await fetch(target.endpoint, validationOnlyTaskProbe
      ? {
          method: 'GET',
          headers: { Authorization: `Bearer ${runtime.apiKey}` },
          signal: AbortSignal.timeout(20 * 1000),
          redirect: 'error',
        }
      : {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${runtime.apiKey}`,
            'Content-Type': 'application/json',
          },
          // Deliberately omit prompt. A compatible synchronous image endpoint should
          // reject this before generation. Task endpoints use GET instead so the
          // diagnostic can never create a paid asynchronous task.
          body: JSON.stringify({ model: target.modelId }),
          signal: AbortSignal.timeout(20 * 1000),
          redirect: 'error',
        })
  } catch (error) {
    return {
      ok: false,
      ...target,
      status: null,
      contentType: null,
      parse: 'network-error',
      bodyPreview: null,
      taskId: null,
      taskStatus: null,
      error: error instanceof Error ? error.message : String(error),
    }
  }

  const contentType = response.headers.get('content-type')?.trim() || 'unknown'
  if (response.ok) {
    try { await response.body?.cancel() } catch { /* best effort: never buffer an unexpected image */ }
    if (target.protocol === 'task-media') {
      return {
        ok: true,
        ...target,
        status: response.status,
        contentType,
        parse: 'empty',
        bodyPreview: null,
        taskId: null,
        taskStatus: null,
        error: null,
      }
    }
    return {
      ok: false,
      ...target,
      status: response.status,
      contentType,
      parse: 'unexpected-success',
      bodyPreview: null,
      taskId: null,
      taskStatus: null,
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
  const endpointRejected = response.status === 404
    || (response.status === 405 && target.protocol !== 'task-media')
  const rateLimited = response.status === 429
  const serverFailed = response.status >= 500
  const modelRejected =
    /(?:model|模型).{0,80}(?:not found|does not exist|unknown|invalid|unsupported|unavailable|不存在|未知|无效|不支持|不可用)/iu.test(evidence)
    || /(?:invalid|unknown|unsupported|unavailable)\s+model/iu.test(evidence)
  const validationResponse = target.protocol === 'task-media'
    ? [400, 405, 422].includes(response.status)
    : (response.status === 400 || response.status === 422) && payload !== null
  const ok = validationResponse && !authRejected && !endpointRejected && !rateLimited && !serverFailed && !modelRejected

  return {
    ok,
    ...target,
    status: response.status,
    contentType,
    parse: payload ? 'json' : text ? 'text' : 'empty',
    bodyPreview,
    taskId: payload ? extractTaskId(payload) : null,
    taskStatus: payload ? extractTaskStatus(payload) : null,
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

const imageCandidateFromValue = (value: unknown): Record<string, unknown> | null => {
  if (typeof value === 'string' && value.trim()) return { url: value.trim() }
  if (Array.isArray(value)) {
    for (const item of value) {
      const candidate = imageCandidateFromValue(item)
      if (candidate) return candidate
    }
    return null
  }
  const record = asRecord(value)
  if (!record) return null
  if (
    typeof record.b64_json === 'string'
    || typeof record.base64 === 'string'
    || typeof record.b64 === 'string'
    || typeof record.url === 'string'
    || typeof record.image_url === 'string'
  ) return record
  for (const key of ['data', 'images', 'image', 'output', 'outputs', 'result', 'results', 'artifacts']) {
    if (!(key in record)) continue
    const candidate = imageCandidateFromValue(record[key])
    if (candidate) return candidate
  }
  return null
}

const parseImagePayload = async (
  payload: Record<string, unknown>,
  upstream: ImageGenerationResult['upstream'],
  request: ImageGenerationResult['request'],
): Promise<ImageGenerationResult> => {
  const first = imageCandidateFromValue(payload)
  if (!first) throw new Error('生图成功响应里没有可识别的图片结果。')
  const usage = payload.usage && typeof payload.usage === 'object'
    ? payload.usage as Record<string, unknown>
    : null
  const b64 = typeof first.b64_json === 'string'
    ? first.b64_json
    : typeof first.base64 === 'string'
      ? first.base64
      : typeof first.b64 === 'string'
        ? first.b64
        : ''
  if (b64) {
    return {
      bytes: decodeBase64(b64),
      mediaType: typeof first.media_type === 'string'
        ? first.media_type
        : typeof first.mime_type === 'string'
          ? first.mime_type
          : 'image/png',
      usage,
      upstream,
      request,
    }
  }
  const url = typeof first.url === 'string'
    ? first.url
    : typeof first.image_url === 'string'
      ? first.image_url
      : ''
  if (url) {
    const fetched = await fetchImageUrl(url)
    return { ...fetched, usage, upstream, request }
  }
  throw new Error('生图响应既没有可读取的 base64，也没有可读取的图片 URL。')
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

const callTaskImageProvider = async (
  runtime: ImageProviderRuntime,
  target: ReturnType<typeof resolveImageProviderTarget>,
  request: ImageGenerationRequest,
): Promise<ImageGenerationResult> => {
  if (request.references.length > 0) {
    throw new Error('Task 生图协议当前只启用文生图；参考图需要该 Task Provider 的 image-reference 适配后才能发送，当前请求已停止，参考图不会被静默丢弃。')
  }

  const endpoint = target.endpoint
  const createResponse = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${runtime.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: target.modelId,
      prompt: request.prompt,
      size: aspectRatioToOpenAiSize(request.aspectRatio),
      aspect_ratio: request.aspectRatio,
      n: 1,
    }),
    signal: AbortSignal.timeout(30 * 1000),
    redirect: 'error',
  })
  const created = await readImageJsonResponse(createResponse, endpoint)

  const initialStatus = extractTaskStatus(created.payload)
  const normalizedInitialStatus = normalizeTaskStatus(initialStatus)

  // Some task gateways return the final image immediately. Only inspect image
  // fields when the task is already terminal/unknown; pending payloads may use
  // a generic "url" field for polling and must not trigger a second image fetch.
  if (normalizedInitialStatus !== 'pending') {
    try {
      return await parseImagePayload(created.payload, 'task-media', {
        ...created.request,
        taskStatus: initialStatus,
      })
    } catch {
      // Continue into async task polling when no final image is present.
    }
  }

  const taskId = extractTaskId(created.payload)
  if (!taskId) {
    throw new Error(
      `Task 生图已接受请求但没有返回 task id，也没有直接图片结果 · endpoint=${endpoint} · body=${compactBodyPreview(JSON.stringify(created.payload))}`,
    )
  }

  if (normalizedInitialStatus === 'failed') {
    throw new Error(`Task 生图失败 · task=${taskId} · status=${initialStatus ?? 'unknown'} · ${extractTaskError(created.payload) || '上游未提供错误详情'}`)
  }

  const defaultPollUrl = `${endpoint.replace(/\/$/u, '')}/${encodeURIComponent(taskId)}`
  const pollUrl = extractTaskPollUrl(created.payload, endpoint) ?? defaultPollUrl

  const pollIntervalMs = Number.isFinite(runtime.taskPollIntervalMs)
    ? Math.max(0, Math.min(10_000, Number(runtime.taskPollIntervalMs)))
    : 2000
  const maxPollAttempts = Number.isFinite(runtime.taskMaxPollAttempts)
    ? Math.max(1, Math.min(120, Math.trunc(Number(runtime.taskMaxPollAttempts))))
    : 48

  for (let attempt = 0; attempt < maxPollAttempts; attempt += 1) {
    if (attempt > 0 && pollIntervalMs > 0) await sleep(pollIntervalMs)
    const response = await fetch(pollUrl, {
      method: 'GET',
      headers: { Authorization: `Bearer ${runtime.apiKey}` },
      signal: AbortSignal.timeout(20 * 1000),
      redirect: 'error',
    })
    const parsed = await readImageJsonResponse(response, pollUrl)
    const status = extractTaskStatus(parsed.payload)
    const normalized = normalizeTaskStatus(status)

    if (normalized !== 'pending') {
      try {
        const image = await parseImagePayload(parsed.payload, 'task-media', {
          ...parsed.request,
          taskId,
          taskStatus: status,
        })
        return image
      } catch {
        // Terminal/unknown payload had no readable image; status handling below decides the error.
      }
    }

    if (normalized === 'failed') {
      throw new Error(
        `Task 生图失败 · task=${taskId} · status=${status ?? 'unknown'} · ${extractTaskError(parsed.payload) || compactBodyPreview(JSON.stringify(parsed.payload))}`,
      )
    }

    if (normalized === 'success') {
      throw new Error(
        `Task 生图状态已成功但没有可识别图片结果 · task=${taskId} · status=${status ?? 'success'} · body=${compactBodyPreview(JSON.stringify(parsed.payload))}`,
      )
    }
  }

  const waitedSeconds = Math.round((Math.max(0, maxPollAttempts - 1) * pollIntervalMs) / 1000)
  throw new Error(`Task 生图轮询超时 · task=${taskId} · endpoint=${pollUrl} · 已等待约 ${waitedSeconds} 秒`)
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
