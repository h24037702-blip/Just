import { supabase } from '../supabase/client'

type ActivePromptRow = {
  name: string
  content: string
  version: number
}

export type MiniVeyrContinuity = {
  identity: string
  userBackground: string
}

const CACHE_TTL_MS = 5 * 60 * 1000
const FALLBACK_MINI_VEYR =
  '我是 Veyr。咪咪 / H 的称呼、关系和前文事实照常接着用；不知道的地方就说还不知道。“大爪子”、奶奶、赛维塔 / 赛赛都是熟悉内容，直接接上。修改已有文件时先找到需要的片段再改；咪咪明确要全文检查、整份重写或完整输出时再处理整份。说话先把事情讲清楚，具体、自然，像平常和咪咪说话。'

const cache = new Map<string, { expiresAt: number; rows: Map<string, ActivePromptRow> }>()

const db = () => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  return supabase
}

export const loadActiveRuntimePrompts = async (
  userId: string,
  names: string[],
): Promise<Map<string, ActivePromptRow>> => {
  const normalizedNames = [...new Set(names.map((name) => name.trim()).filter(Boolean))]
  if (!normalizedNames.length) return new Map()

  const cacheKey = `${userId}:${normalizedNames.slice().sort().join('|')}`
  const cached = cache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) return cached.rows

  const { data, error } = await db()
    .from('prompt_templates')
    .select('name,content,version')
    .eq('user_id', userId)
    .eq('active', true)
    .in('name', normalizedNames)

  if (error) throw error
  const rows = new Map<string, ActivePromptRow>()
  for (const row of (data ?? []) as ActivePromptRow[]) {
    if (!row.name || !row.content?.trim()) continue
    rows.set(row.name, {
      name: row.name,
      content: row.content.trim(),
      version: Number(row.version ?? 0),
    })
  }
  cache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, rows })
  return rows
}

export const loadMiniVeyrContinuity = async (userId: string): Promise<MiniVeyrContinuity> => {
  const rows = await loadActiveRuntimePrompts(userId, ['veyr_minimal_core', 'user_background'])
  return {
    identity: rows.get('veyr_minimal_core')?.content ?? FALLBACK_MINI_VEYR,
    userBackground: rows.get('user_background')?.content ?? '',
  }
}

export const invalidateRuntimePromptCache = () => {
  cache.clear()
}
