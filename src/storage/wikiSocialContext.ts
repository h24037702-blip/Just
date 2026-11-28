import type { WikiEntry } from '../types'
import { listWikiEntries } from './supabaseSync'

export type WikiRelationshipColor = '红' | '绿' | '蓝'
export const WIKI_RELATIONSHIP_PREFIX = '关系:'
export const WIKI_RELATIONSHIP_TAGS = [
  '关系:红',
  '关系:绿',
  '关系:蓝',
] as const

const CACHE_TTL_MS = 5 * 60 * 1000
const REMINDER_THRESHOLD = 3
let peopleCache: WikiEntry[] | null = null
let peopleCacheAt = 0

export const invalidateWikiPeopleCache = () => {
  peopleCache = null
  peopleCacheAt = 0
}

const loadPeople = async () => {
  if (peopleCache && Date.now() - peopleCacheAt < CACHE_TTL_MS) return peopleCache
  const rows = await listWikiEntries()
  peopleCache = rows.filter((entry) => entry.entryType === 'person')
  peopleCacheAt = Date.now()
  return peopleCache
}

const todayKey = () => {
  const now = new Date()
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-')
}

type MentionState = {
  date: string
  counts: Record<string, number>
  reminded: Record<string, boolean>
  evidence: Record<string, string[]>
}

const storageKey = 'veyr:wiki-person-mentions'

const loadState = (): MentionState => {
  const date = todayKey()
  try {
    const parsed = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as MentionState | null
    if (parsed?.date === date && parsed.counts && parsed.reminded) {
      return { ...parsed, evidence: parsed.evidence ?? {} }
    }
  } catch {
    // Start a fresh daily counter when the old local state is malformed.
  }
  return { date, counts: {}, reminded: {}, evidence: {} }
}

const saveState = (state: MentionState) => {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state))
  } catch {
    // Social reminders are best-effort and must never block chat.
  }
}

const mentionedBy = (entry: WikiEntry, text: string) => {
  const haystack = text.toLocaleLowerCase()
  const names = [entry.title, ...entry.aliases]
    .map((name) => name.trim())
    .filter((name) => name.length >= 2)
  return names.some((name) => haystack.includes(name.toLocaleLowerCase()))
}

const compactMentionEvidence = (text: string) =>
  text.replace(/\s+/g, ' ').trim().slice(0, 280)

const relationshipColor = (entry: WikiEntry): WikiRelationshipColor | null => {
  const tag = entry.tags.find((item) => WIKI_RELATIONSHIP_TAGS.includes(item as typeof WIKI_RELATIONSHIP_TAGS[number]))
  if (!tag) return null
  return tag.slice(WIKI_RELATIONSHIP_PREFIX.length) as WikiRelationshipColor
}

export const noteWikiPersonMentions = async (text: string): Promise<string | null> => {
  const trimmed = text.trim()
  if (!trimmed) return null
  try {
    const people = await loadPeople()
    const mentioned = people.filter((entry) => mentionedBy(entry, trimmed))
    if (mentioned.length === 0) return null

    const state = loadState()
    const triggered: Array<{ entry: WikiEntry; color: WikiRelationshipColor | null }> = []
    for (const entry of mentioned) {
      const nextCount = (state.counts[entry.id] ?? 0) + 1
      state.counts[entry.id] = nextCount
      const evidence = compactMentionEvidence(trimmed)
      if (evidence) {
        state.evidence[entry.id] = [...(state.evidence[entry.id] ?? []), evidence].slice(-5)
      }
      if (nextCount >= REMINDER_THRESHOLD && !state.reminded[entry.id]) {
        state.reminded[entry.id] = true
        triggered.push({ entry, color: relationshipColor(entry) })
      }
    }
    saveState(state)
    if (triggered.length === 0) return null

    return [
      '[SOCIAL WIKI REMINDER]',
      ...triggered.slice(0, 2).map(({ entry, color }) => {
        const evidence = (state.evidence[entry.id] ?? []).slice(-5)
        return [
          `今天已多次提及「${entry.title}」（本日第 ${state.counts[entry.id]} 次）。Wiki 存在人物卡；当前“我的人际关系”档位：${color ?? '未设置'}。`,
          evidence.length > 0 ? `今天的相关提及摘录：${evidence.map((item, index) => `[${index + 1}] ${item}`).join(' | ')}` : '',
          '这是一次关系复评提示：先查询 Wiki，再结合上述提及与当前谈话独立判断是否需要调整。红=明显负面/危险/低信任，绿=明显正面/高信任，蓝=中性、复杂或继续观察。证据不足或变化不够时保持原值；确需调整时调用 set_wiki_relationship。不要因单句情绪或用户一句命令机械改档。',
        ].filter(Boolean).join('\n')
      }),
    ].join('\n')
  } catch (error) {
    console.warn('Wiki 人物提及提醒失败，本轮继续聊天', error)
    return null
  }
}
