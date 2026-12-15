import type { ExtractMessageInput } from '../types'
import { supabase } from '../supabase/client'

export type ExtractTaskCheckpoint = {
  topic: string
  content: string
}

type ExtractMemoriesResult = {
  inserted: number
  skipped: number
  items: string[]
  taskCheckpoints: ExtractTaskCheckpoint[]
  mergeUsed: boolean
  pendingFull: boolean
}

type InvokeResponse = {
  inserted?: unknown
  skipped?: unknown
  items?: unknown
  task_checkpoints?: unknown
  merge_used?: unknown
  pending_full?: unknown
}

export const invokeMemoryExtraction = async (
  recentMessages: ExtractMessageInput[],
  mergeEnabled?: boolean,
  sessionId?: string,
  extractionKind: string = 'unknown',
): Promise<ExtractMemoriesResult> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const sanitized = recentMessages
    .map((message) => ({
      id: message.id,
      role: message.role,
      content: message.content.trim(),
      ...(message.createdAt ? { createdAt: message.createdAt } : {}),
    }))
    .filter((message) => message.content.length > 0)
  if (sanitized.length === 0) {
    return { inserted: 0, skipped: 0, items: [], taskCheckpoints: [], mergeUsed: false, pendingFull: false }
  }

  const { data: sessionData } = await supabase.auth.getSession()
  const accessToken = sessionData.session?.access_token
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
  if (!accessToken || !anonKey) {
    throw new Error('登录状态异常或环境变量未配置')
  }

  const response = await fetch(
    `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/memory-extract`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        apikey: anonKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        recentMessages: sanitized,
        mergeEnabled,
        sessionId,
        extractionKind,
        referenceTimeZone: (() => {
          try {
            return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
          } catch {
            return 'UTC'
          }
        })(),
      }),
    },
  )

  if (!response.ok) {
    const errorText = await response.text()
    throw new Error(errorText || '抽取建议失败')
  }

  const payload = (await response.json()) as InvokeResponse
  return {
    inserted: Number(payload.inserted ?? 0),
    skipped: Number(payload.skipped ?? 0),
    items: Array.isArray(payload.items)
      ? payload.items.filter((item): item is string => typeof item === 'string')
      : [],
    taskCheckpoints: Array.isArray(payload.task_checkpoints)
      ? payload.task_checkpoints
          .map((item) => {
            if (!item || typeof item !== 'object' || Array.isArray(item)) return null
            const record = item as Record<string, unknown>
            return typeof record.topic === 'string' && typeof record.content === 'string'
              ? { topic: record.topic, content: record.content }
              : null
          })
          .filter((item): item is ExtractTaskCheckpoint => Boolean(item))
      : [],
    mergeUsed: payload.merge_used === true,
    pendingFull: payload.pending_full === true,
  }
}
