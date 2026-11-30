import type { RuntimeLlmProvider } from './llm-provider.ts'
import { getProviderApiRoot, normalizeModelIdForProvider } from './provider-protocol.ts'

export type EmbeddingRequestOptions = {
  dimensions?: number | null
  sendDimensions?: boolean
}

type EmbeddingResponse = {
  data?: unknown
  embeddings?: unknown
  embedding?: unknown
  vectors?: unknown
  vector?: unknown
  result?: unknown
  output?: unknown
  error?: { message?: unknown } | string
}

const isFiniteVector = (value: unknown): value is number[] =>
  Array.isArray(value)
  && value.length > 0
  && value.every((item) => typeof item === 'number' && Number.isFinite(item))

const rowsFromValue = (value: unknown): number[][] | null => {
  if (isFiniteVector(value)) return [value]
  if (!Array.isArray(value) || value.length === 0) return null
  if (value.every((item) => isFiniteVector(item))) return value as number[][]
  if (value.every((item) => item && typeof item === 'object' && !Array.isArray(item))) {
    const rows = [...value] as Array<Record<string, unknown>>
    rows.sort((a, b) => Number(a.index ?? 0) - Number(b.index ?? 0))
    const vectors = rows.map((row) => row.embedding ?? row.vector ?? row.values)
    return vectors.every((item) => isFiniteVector(item)) ? vectors as number[][] : null
  }
  return null
}

const extractEmbeddingRows = (payload: EmbeddingResponse): number[][] => {
  const containers: Array<Record<string, unknown>> = [payload as Record<string, unknown>]
  for (const nested of [payload.result, payload.output]) {
    if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
      containers.push(nested as Record<string, unknown>)
    }
  }

  for (const container of containers) {
    for (const key of ['data', 'embeddings', 'embedding', 'vectors', 'vector']) {
      const rows = rowsFromValue(container[key])
      if (rows) return rows
    }
  }
  return []
}

const buildEmbeddingEndpoints = (baseUrl: string): string[] => {
  const normalized = baseUrl.trim().replace(/\/+$/, '')
  if (/\/embeddings$/i.test(normalized)) return [normalized]

  const root = getProviderApiRoot(normalized)
  const candidates = [`${root}/embeddings`]
  if (!/\/v\d+(?:beta)?$/i.test(root) && !/\/api\/v\d+$/i.test(root)) {
    candidates.push(`${root}/v1/embeddings`)
  }
  return [...new Set(candidates)]
}

const shouldTryNextEmbeddingEndpoint = (status: number, body: string) => {
  if ([404, 405, 415, 501].includes(status)) return true
  if (status !== 400 && status !== 422) return false
  const text = body.toLowerCase()
  return ['not found', 'unknown endpoint', 'unsupported endpoint', 'route', '/v1/embeddings']
    .some((needle) => text.includes(needle))
}

export const callProviderEmbeddings = async (
  provider: RuntimeLlmProvider,
  modelId: string,
  input: string[],
  options: EmbeddingRequestOptions = {},
): Promise<number[][]> => {
  if (!input.length) return []
  if (!provider.apiKey) throw new Error(`Provider ${provider.displayName} 的 API Key 未配置。`)

  const model = normalizeModelIdForProvider(modelId, provider.name)
  const body: Record<string, unknown> = { model, input }
  if (options.sendDimensions && options.dimensions) body.dimensions = options.dimensions

  const endpoints = buildEmbeddingEndpoints(provider.baseUrl)
  let lastError = ''

  for (let endpointIndex = 0; endpointIndex < endpoints.length; endpointIndex += 1) {
    const url = endpoints[endpointIndex]
    const response = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${provider.apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://veyr.app',
        'X-Title': 'Veyr',
      },
      body: JSON.stringify(body),
    })
    const text = await response.text()
    let payload: EmbeddingResponse = {}
    try { payload = JSON.parse(text) as EmbeddingResponse } catch { /* surfaced below */ }

    if (!response.ok) {
      const remoteMessage = typeof payload.error === 'string'
        ? payload.error
        : typeof payload.error?.message === 'string' ? payload.error.message : ''
      lastError = remoteMessage || `Embedding Provider 请求失败（HTTP ${response.status}，${new URL(url).pathname}）`
      if (endpointIndex < endpoints.length - 1 && shouldTryNextEmbeddingEndpoint(response.status, text)) {
        continue
      }
      throw new Error(lastError)
    }

    const rows = extractEmbeddingRows(payload)
    if (rows.length !== input.length) {
      const detail = text && !rows.length ? ` 返回片段：${text.slice(0, 240)}` : ''
      throw new Error(`Embedding Provider 返回 ${rows.length} 个向量，但请求了 ${input.length} 个文本。${detail}`)
    }
    for (let index = 0; index < rows.length; index += 1) {
      if (!isFiniteVector(rows[index])) {
        throw new Error(`Embedding Provider 第 ${index + 1} 个向量格式无效。`)
      }
    }
    return rows
  }

  throw new Error(lastError || 'Embedding Provider 没有可用的 /embeddings 端点。')
}
