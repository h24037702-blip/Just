import type { McpToolCallResult } from './mcpTools'

const SCRAPLING_TOOL_PREFIX = 'ext_scrapling__'
const PREFILTER_NETWORK_FLOOR_CHARS = 12_000

type PrefilterResponse = {
  text?: unknown
  filtered?: unknown
  bypassed?: unknown
  reason?: unknown
  stop?: unknown
  error?: unknown
}

export const isScraplingExternalTool = (name: string) =>
  name.startsWith(SCRAPLING_TOOL_PREFIX)

export const maybePrefilterScraplingToolResult = async ({
  accessToken,
  anonKey,
  query,
  toolName,
  sourceText,
  signal,
}: {
  accessToken: string
  anonKey: string
  query: string
  toolName: string
  sourceText: string
  signal?: AbortSignal
}): Promise<McpToolCallResult> => {
  if (!isScraplingExternalTool(toolName) || sourceText.length < PREFILTER_NETWORK_FLOOR_CHARS) {
    return { ok: true, text: sourceText }
  }

  try {
    const response = await fetch(
      `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/veyr-scrapling-prefilter`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          apikey: anonKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          query,
          toolName,
          sourceText,
        }),
        signal,
      },
    )

    const payload = await response.json().catch(() => ({})) as PrefilterResponse
    if (response.ok) {
      return {
        ok: true,
        text: typeof payload.text === 'string' && payload.text.length > 0
          ? payload.text
          : sourceText,
      }
    }

    if (payload.stop === true) {
      const reason = typeof payload.error === 'string'
        ? payload.error
        : '预过滤模型全部不可用'
      return { ok: false, text: `Scrapling 预过滤停止：${reason}` }
    }

    console.warn('[Scrapling prefilter] 请求失败，按 bypass 继续使用原始结果', payload)
    return { ok: true, text: sourceText }
  } catch (error) {
    if (signal?.aborted) throw error
    console.warn('[Scrapling prefilter] 网络异常，按 bypass 继续使用原始结果', error)
    return { ok: true, text: sourceText }
  }
}
