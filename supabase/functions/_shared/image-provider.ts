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
  const apiRoot = getImageApiRoot(runtime.baseUrl)
  const modelId = normalizeModelIdForProvider(runtime.modelId, runtime.providerName)
  if (isOpenRouterRuntime(runtime)) {
    const body: Record<string, unknown> = {
      model: modelId,
      prompt: request.prompt,
      aspect_ratio: request.aspectRatio,
    }
    if (request.references.length > 0) body.input_references = request.references
    const endpoint = `${apiRoot}/images`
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
  const endpoint = `${apiRoot}/images/generations`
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
