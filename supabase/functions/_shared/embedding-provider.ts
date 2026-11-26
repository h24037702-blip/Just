import type { RuntimeLlmProvider } from './llm-provider.ts'
import { normalizeModelIdForProvider } from './llm-provider.ts'
import { getProviderApiRoot } from './provider-protocol.ts'

export type EmbeddingRequestOptions = {
  dimensions?: number | null
  sendDimensions?: boolean
}

type EmbeddingResponse = {
  data?: Array<{ embedding?: unknown; index?: number }>
  embeddings?: unknown
  error?: { message?: unknown } | string
}

export const callProviderEmbeddings = async (
  provider: RuntimeLlmProvider,
  modelId: string,
  input: string[],
  options: EmbeddingRequestOptions = {},
): Promise<number[][]> => {
  if (!input.length) return []
  if (!provider.apiKey) throw new Error(`Provider ${provider.displayName} 的 API Key 未配置。`)

  const url = `${getProviderApiRoot(provider.baseUrl)}/embeddings`
  const model = normalizeModelIdForProvider(modelId, provider.name)
  const body: Record<string, unknown> = { model, input }
  if (options.sendDimensions && options.dimensions) body.dimensions = options.dimensions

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
  try { payload = JSON.parse(text) as EmbeddingResponse } catch { /* handled below */ }
  if (!response.ok) {
    const remoteMessage = typeof payload.error === 'string'
      ? payload.error
      : typeof payload.error?.message === 'string' ? payload.error.message : ''
    throw new Error(remoteMessage || `Embedding Provider 请求失败（HTTP ${response.status}）`)
  }

  const rows = Array.isArray(payload.data)
    ? [...payload.data].sort((a, b) => Number(a.index ?? 0) - Number(b.index ?? 0)).map((row) => row.embedding)
    : Array.isArray(payload.embeddings) ? payload.embeddings : []
  if (rows.length !== input.length) {
    throw new Error(`Embedding Provider 返回 ${rows.length} 个向量，但请求了 ${input.length} 个文本。`)
  }
  return rows.map((raw, index) => {
    if (!Array.isArray(raw) || raw.length === 0 || raw.some((value) => typeof value !== 'number' || !Number.isFinite(value))) {
      throw new Error(`Embedding Provider 第 ${index + 1} 个向量格式无效。`)
    }
    return raw as number[]
  })
}
