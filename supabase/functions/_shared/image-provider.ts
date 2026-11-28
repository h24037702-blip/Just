import { getProviderApiRoot, normalizeModelIdForProvider } from './provider-protocol.ts'
import { parseSafeProviderBaseUrl } from './provider-security.ts'

type ImageReference = {
  type: 'image_url'
  image_url: { url: string }
}

export type ImageProviderRuntime = {
  providerName: string
  baseUrl: string
  apiKey: string
  modelId: string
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
  upstream: 'openrouter-unified-images' | 'openai-compatible-images'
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


export type ImageProviderProtocol = 'openrouter-unified-images' | 'openai-compatible-images'
export type ImageProviderProbeResult = {
  ok: boolean
  endpoint: string
  protocol: ImageProviderProtocol
  modelId: string
  status: number | null
  contentType: string | null
  parse: 'json' | 'text' | 'empty' | 'unexpected-success' | 'network-error'
  bodyPreview: string | null
  error: string | null
}

export const resolveImageProviderTarget = (runtime: ImageProviderRuntime) => {
  const apiRoot = getImageApiRoot(runtime.baseUrl)
  const modelId = normalizeModelIdForProvider(runtime.modelId, runtime.providerName)
  const protocol: ImageProviderProtocol = isOpenRouterRuntime(runtime)
    ? 'openrouter-unified-images'
    : 'openai-compatible-images'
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
