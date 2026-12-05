import type { McpToolCallResult } from './mcpTools'

const SCRAPLING_TOOL_PREFIX = 'ext_scrapling__'
const PREFILTER_NETWORK_FLOOR_CHARS = 12_000
const TRACKING_QUERY_PARAM_RE = /^(?:utm_.+|spm|fbclid|gclid|dclid|msclkid|igshid|mc_cid|mc_eid|share_(?:source|medium|token)|tracking(?:_id)?|track(?:ing)?_id)$/iu
const SCRAPLING_NOISE_LINE_RE = /^(?:打开\s*App\s*查看更多|打开应用查看更多|登录后查看更多|登录后查看全文|评论区加载中|加载更多评论|ICP备案号[:：]?\s*\S*|京ICP备\S*|沪ICP备\S*|粤ICP备\S*)$/iu

const stripTrackingParamsFromUrl = (rawUrl: string) => {
  try {
    const url = new URL(rawUrl)
    let changed = false
    for (const key of [...url.searchParams.keys()]) {
      if (TRACKING_QUERY_PARAM_RE.test(key)) {
        url.searchParams.delete(key)
        changed = true
      }
    }
    return changed ? url.toString() : rawUrl
  } catch {
    return rawUrl
  }
}

export const dehydrateScraplingText = (sourceText: string) => {
  const withoutTracking = sourceText.replace(/https?:\/\/[^\s<>"'\]\)]+/giu, (url) =>
    stripTrackingParamsFromUrl(url)
  )
  const lines = withoutTracking
    .split(/\r?\n/u)
    .filter((line) => {
      const trimmed = line.trim()
      return !trimmed || trimmed.length > 100 || !SCRAPLING_NOISE_LINE_RE.test(trimmed)
    })

  return lines
    .join('\n')
    .replace(/[ \t]+\n/gu, '\n')
    .replace(/\n{3,}/gu, '\n\n')
    .trim()
}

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
  if (!isScraplingExternalTool(toolName)) {
    return { ok: true, text: sourceText }
  }

  const dehydratedText = dehydrateScraplingText(sourceText)
  if (dehydratedText.length < PREFILTER_NETWORK_FLOOR_CHARS) {
    return { ok: true, text: dehydratedText }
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
          sourceText: dehydratedText,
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
          : dehydratedText,
      }
    }

    if (payload.stop === true) {
      const reason = typeof payload.error === 'string'
        ? payload.error
        : '预过滤模型全部不可用'
      return { ok: false, text: `Scrapling 预过滤停止：${reason}` }
    }

    console.warn('[Scrapling prefilter] 请求失败，按 bypass 继续使用本地脱水结果', payload)
    return { ok: true, text: dehydratedText }
  } catch (error) {
    if (signal?.aborted) throw error
    console.warn('[Scrapling prefilter] 网络异常，按 bypass 继续使用本地脱水结果', error)
    return { ok: true, text: dehydratedText }
  }
}
