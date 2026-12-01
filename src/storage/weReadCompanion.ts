import { buildEdgeAuthHeaders } from '../lib/edgeAuth'

export type WeReadCompanionBook = {
  id: string
  bookId: string
  kind: 'book' | 'album'
  title: string
  author: string
  readUpdateTime: number | null
  finishReading: boolean | null
  lastCheckedAt: string | null
  lastProgress: number | null
  lastDiscussedAt: string | null
  discussionCount: number
  updatedAt: string
}

const endpoint = () => `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/veyr-weread-mcp`

const request = async (body: Record<string, unknown>) => {
  const authHeaders = await buildEdgeAuthHeaders()
  if (!authHeaders) throw new Error('微信读书陪读状态不可用：登录状态或 Supabase API Key 不可用')
  const response = await fetch(endpoint(), {
    method: 'POST',
    headers: { ...authHeaders, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  })
  const payload = await response.json().catch(() => null) as Record<string, unknown> | null
  if (!response.ok) throw new Error(typeof payload?.error === 'string' ? payload.error : `微信读书陪读请求失败（HTTP ${response.status}）`)
  return payload ?? {}
}

const mapBook = (raw: unknown): WeReadCompanionBook => {
  const row = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  return {
    id: String(row.id ?? ''),
    bookId: String(row.book_id ?? ''),
    kind: row.kind === 'album' ? 'album' : 'book',
    title: String(row.title ?? ''),
    author: String(row.author ?? ''),
    readUpdateTime: typeof row.read_update_time === 'number' ? row.read_update_time : null,
    finishReading: typeof row.finish_reading === 'boolean' ? row.finish_reading : null,
    lastCheckedAt: typeof row.last_checked_at === 'string' ? row.last_checked_at : null,
    lastProgress: typeof row.last_progress === 'number' ? row.last_progress : null,
    lastDiscussedAt: typeof row.last_discussed_at === 'string' ? row.last_discussed_at : null,
    discussionCount: Number(row.discussion_count ?? 0) || 0,
    updatedAt: String(row.updated_at ?? ''),
  }
}

export const listWeReadCompanionBooks = async () => {
  const payload = await request({ action: 'companion_list' })
  return (Array.isArray(payload.books) ? payload.books : []).map(mapBook)
}

export const syncWeReadCompanionShelf = async () => {
  const payload = await request({ action: 'companion_sync_shelf' })
  return { synced: Number(payload.synced ?? 0) || 0 }
}

export const deleteWeReadCompanionBooks = async (bookIds: string[]) => {
  if (bookIds.length === 0) return
  await request({ action: 'companion_delete', book_ids: bookIds })
}

export const clearWeReadCompanionBooks = async () => {
  await request({ action: 'companion_clear' })
}

export const mergeWeReadCompanionBooks = async (sourceBookId: string, targetBookId: string) => {
  await request({ action: 'companion_merge', source_book_id: sourceBookId, target_book_id: targetBookId })
}
