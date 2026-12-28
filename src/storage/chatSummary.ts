import { supabase, supabasePublicConfig } from '../supabase/client'

export type ChatSummaryStatus = {
  mode: 'chat_summary'
  ok: boolean
  summaryText: string
  compressedUpToMessageId: string | null
  paused: boolean
  branchPaused: boolean
  pausedByCadence: boolean
  historyMessageCount: number
  updated: boolean
  note: string | null
  previousAvailable: boolean
  previousSavedAt: string | null
  refreshMessages: number
  coveredMessageCount?: number
  uncoveredMessageCount?: number
  uncoveredTokens?: number
  protectedMessages?: Array<{ id: string; role: string; preview: string; compressed: boolean }>
}

type ChatSummaryAction = 'status' | 'save' | 'summarize' | 'restore' | 'pause' | 'resume'

const invokeChatSummary = async (
  sessionId: string,
  action: ChatSummaryAction,
  branchTipMessageId?: string | null,
  summaryText?: string,
  summaryBoundaryMessageId?: string | null,
): Promise<ChatSummaryStatus> => {
  if (!supabase || !supabasePublicConfig) throw new Error('Supabase 客户端未配置')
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
      mode: 'chat_summary',
      conversationId: sessionId,
      ...(branchTipMessageId ? { branchTipMessageId } : {}),
      messages: [],
      stream: false,
      extra: {
        action,
        ...(typeof summaryText === 'string' ? { summaryText } : {}),
        ...(summaryBoundaryMessageId ? { summaryBoundaryMessageId } : {}),
      },
    }),
  })

  const bodyText = await response.text()
  let payload: Record<string, unknown> = {}
  try {
    payload = bodyText ? JSON.parse(bodyText) as Record<string, unknown> : {}
  } catch {
    throw new Error(bodyText || `Chat 摘要请求失败（HTTP ${response.status}）`)
  }
  if (!response.ok || payload.ok === false) {
    const message = typeof payload.error === 'string' && payload.error.trim()
      ? payload.error
      : `Chat 摘要请求失败（HTTP ${response.status}）`
    throw new Error(message)
  }
  return payload as unknown as ChatSummaryStatus
}

export const fetchChatSummaryStatus = (sessionId: string, branchTipMessageId?: string | null) =>
  invokeChatSummary(sessionId, 'status', branchTipMessageId)

export const saveChatSummaryText = (
  sessionId: string,
  summaryText: string,
  branchTipMessageId?: string | null,
) => invokeChatSummary(sessionId, 'save', branchTipMessageId, summaryText)

export const summarizeChatNow = (
  sessionId: string,
  branchTipMessageId?: string | null,
  summaryBoundaryMessageId?: string | null,
) => invokeChatSummary(sessionId, 'summarize', branchTipMessageId, undefined, summaryBoundaryMessageId)

export const restoreChatSummary = (sessionId: string, branchTipMessageId?: string | null) =>
  invokeChatSummary(sessionId, 'restore', branchTipMessageId)

export const setChatSummaryPaused = (
  sessionId: string,
  paused: boolean,
  branchTipMessageId?: string | null,
) => invokeChatSummary(sessionId, paused ? 'pause' : 'resume', branchTipMessageId)
