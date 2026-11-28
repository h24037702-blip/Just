import { supabase, supabasePublicConfig } from '../supabase/client'

export type RpSummaryStatus = {
  mode: 'rp_summary'
  ok: boolean
  summaryText: string
  compressedUpToMessageId: string | null
  paused: boolean
  customPrompt: string
  canonState: string
  historyMessageCount: number
  updated: boolean
  note: string | null
  previousAvailable: boolean
  previousSavedAt: string | null
}

type RpSummaryAction = 'status' | 'save' | 'summarize' | 'restore'

const invokeRpSummary = async (
  sessionId: string,
  action: RpSummaryAction,
  summaryText?: string,
  branchTipMessageId?: string | null,
): Promise<RpSummaryStatus> => {
  if (!supabase || !supabasePublicConfig) {
    throw new Error('Supabase 客户端未配置')
  }
  const { data, error } = await supabase.auth.getSession()
  if (error) throw error
  const accessToken = data.session?.access_token
  if (!accessToken) throw new Error('登录状态异常，请重新登录')

  const response = await fetch(`${supabasePublicConfig.url}/functions/v1/openrouter-chat`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      apikey: supabasePublicConfig.publishableKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      mode: 'rp_summary',
      module: 'rp-room',
      conversationId: sessionId,
      ...(branchTipMessageId ? { branchTipMessageId } : {}),
      messages: [],
      stream: false,
      extra: {
        action,
        ...(typeof summaryText === 'string' ? { summaryText } : {}),
      },
    }),
  })

  const bodyText = await response.text()
  let payload: Record<string, unknown> = {}
  try {
    payload = bodyText ? JSON.parse(bodyText) as Record<string, unknown> : {}
  } catch {
    throw new Error(bodyText || `RP 摘要请求失败（HTTP ${response.status}）`)
  }

  if (!response.ok || payload.ok === false) {
    const message = typeof payload.error === 'string' && payload.error.trim()
      ? payload.error
      : `RP 摘要请求失败（HTTP ${response.status}）`
    throw new Error(message)
  }

  return payload as unknown as RpSummaryStatus
}

export const fetchRpSummaryStatus = async (sessionId: string, branchTipMessageId?: string | null) =>
  invokeRpSummary(sessionId, 'status', undefined, branchTipMessageId)

export const saveRpSummaryText = async (
  sessionId: string,
  summaryText: string,
  branchTipMessageId?: string | null,
) => invokeRpSummary(sessionId, 'save', summaryText, branchTipMessageId)

export const summarizeRpNow = async (sessionId: string, branchTipMessageId?: string | null) =>
  invokeRpSummary(sessionId, 'summarize', undefined, branchTipMessageId)

export const restoreRpSummary = async (sessionId: string, branchTipMessageId?: string | null) =>
  invokeRpSummary(sessionId, 'restore', undefined, branchTipMessageId)
