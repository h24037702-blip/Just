import type { WikiEntry } from '../types'
import { listWikiEntries } from './supabaseSync'

export type WikiRelationshipColor = '红' | '绿' | '蓝'
export const WIKI_RELATIONSHIP_PREFIX = '关系:'
export const WIKI_RELATIONSHIP_TAGS = [
  '关系:红',
  '关系:绿',
  '关系:蓝',
] as const

export type WikiRelationshipMonitorMode = 'auto' | 'manual' | 'off'
export const WIKI_RELATIONSHIP_MONITOR_PREFIX = 'relationship-monitor:'
const IGNORED_MENTION_TOKENS = new Set(['维尔'])

export const getWikiRelationshipMonitorMode = (entry: Pick<WikiEntry, 'machineKeys'>): WikiRelationshipMonitorMode => {
  const raw = entry.machineKeys.find((key) => key.startsWith(WIKI_RELATIONSHIP_MONITOR_PREFIX))
  const value = raw?.slice(WIKI_RELATIONSHIP_MONITOR_PREFIX.length)
  return value === 'manual' || value === 'off' ? value : 'auto'
}

export const setWikiRelationshipMonitorModeMachineKeys = (
  machineKeys: string[],
  mode: WikiRelationshipMonitorMode,
) => [
  ...machineKeys.filter((key) => !key.startsWith(WIKI_RELATIONSHIP_MONITOR_PREFIX)),
  `${WIKI_RELATIONSHIP_MONITOR_PREFIX}${mode}`,
]

const CACHE_TTL_MS = 5 * 60 * 1000
const REVIEW_GROUP_THRESHOLD = 4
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
  mentionTurns: Record<string, number>
  reminded: Record<string, boolean>
  evidence: Record<string, string[]>
}

type LegacyMentionState = Partial<MentionState> & {
  counts?: Record<string, number>
}

const storageKey = 'veyr:wiki-person-mentions'

const loadState = (): MentionState => {
  const date = todayKey()
  try {
    const parsed = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as LegacyMentionState | null
    if (parsed?.date === date && parsed.reminded) {
      return {
        date,
        mentionTurns: parsed.mentionTurns ?? parsed.counts ?? {},
        reminded: parsed.reminded,
        evidence: parsed.evidence ?? {},
      }
    }
  } catch {
    // Start a fresh daily counter when the old local state is malformed.
  }
  return { date, mentionTurns: {}, reminded: {}, evidence: {} }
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
    .filter((name) => name.length >= 2 && !IGNORED_MENTION_TOKENS.has(name.toLocaleLowerCase()))
  return names.some((name) => haystack.includes(name.toLocaleLowerCase()))
}

const compactMentionEvidence = (text: string) =>
  text.replace(/\s+/g, ' ').trim().slice(0, 280)

const reviewGroupCount = (mentionTurns: number) =>
  Math.ceil(Math.max(0, mentionTurns) / 2)

export const noteWikiPersonMentions = async (text: string): Promise<string | null> => {
  const trimmed = text.trim()
  if (!trimmed) return null
  try {
    const people = await loadPeople()
    const mentioned = people.filter((entry) => getWikiRelationshipMonitorMode(entry) === 'auto' && mentionedBy(entry, trimmed))
    if (mentioned.length === 0) return null

    const state = loadState()
    const triggered: Array<{ entry: WikiEntry; groups: number }> = []
    for (const entry of mentioned) {
      const nextMentionTurns = (state.mentionTurns[entry.id] ?? 0) + 1
      state.mentionTurns[entry.id] = nextMentionTurns

      const evidence = compactMentionEvidence(trimmed)
      if (evidence) {
        state.evidence[entry.id] = [...(state.evidence[entry.id] ?? []), evidence].slice(-5)
      }

      const groups = reviewGroupCount(nextMentionTurns)
      if (groups >= REVIEW_GROUP_THRESHOLD && !state.reminded[entry.id]) {
        state.reminded[entry.id] = true
        triggered.push({ entry, groups })
      }
    }

    saveState(state)
    if (triggered.length === 0) return null

    return [
      '[SOCIAL WIKI CANDIDATE]',
      ...triggered.slice(0, 2).map(({ entry, groups }) => [
        `「${entry.title}」近期在你的社交叙述中持续出现（当前 ${groups} 个相关问答组）。出现频率本身没有褒贬含义。`,
        `这里有一个可选的长期关系复评入口。只有当你认为值得独立复查时，才调用 open_wiki_relationship_review，参数 id="${entry.id}"；否则继续当前谈话。`,
        '第一扇门不提供关系颜色、累计次数、评分规则或证据摘录。',
      ].join('\n')),
    ].join('\n')
  } catch (error) {
    console.warn('Wiki 人物提及候选失败，本轮继续聊天', error)
    return null
  }
}
