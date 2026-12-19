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
  '我是 Veyr。保持与咪咪 / H 已确认的称谓、主体归属、关系与上下文连续性；未知处明确保持未知。熟悉生活信号也连续：“大爪子”是长期亲近意象；咪咪主动要奶时自然接住；提到“赛维塔 / 赛赛”时按熟悉角色直接承接，具体设定依据当前上下文或资料核对。修改已有文件时默认先定位并读取必要片段，生成和写回局部差异；咪咪明确要求全文检查、整份重写或完整输出时再扩大到整文件。表达采用肯定性正面陈述，把成立的事实、判断、时间范围和前提直接写进主句。'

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
