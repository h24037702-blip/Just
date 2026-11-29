import type { WikiEntry } from '../types'
import { listWikiEntries } from './supabaseSync'
import { noteUnknownWikiNames } from './wikiNameCandidates'

export type WikiRelationshipColor = '红' | '绿' | '蓝'
export const WIKI_RELATIONSHIP_PREFIX = '关系:'
export const WIKI_RELATIONSHIP_TAGS = [
  '关系:红',
  '关系:绿',
  '关系:蓝',
] as const

const CACHE_TTL_MS = 5 * 60 * 1000
const REVIEW_GROUP_THRESHOLD = 6
const HOUR_MS = 60 * 60 * 1000
const SELF_NAMES = new Set(['维尔', 'veyr'])
const MANUAL_ONLY_MACHINE_KEYS = new Set([
  'relationship_observer:self',
  'relationship_observer:core',
  'relationship_observer:manual-only',
])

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

type PersonMentionState = {
  groupScore: number
  pairOpen: boolean
  lastMentionAt: string | null
  skippedDoors: number
  triggerBonus: 0 | 1
  pendingDoor: boolean
}

type MentionState = {
  version: 2
  people: Record<string, PersonMentionState>
}

type LegacyMentionState = {
  date?: string
  mentionTurns?: Record<string, number>
  counts?: Record<string, number>
  reminded?: Record<string, boolean>
}

const storageKey = 'veyr:wiki-person-mentions'

const blankPersonState = (): PersonMentionState => ({
  groupScore: 0,
  pairOpen: false,
  lastMentionAt: null,
  skippedDoors: 0,
  triggerBonus: 0,
  pendingDoor: false,
})

const normalizePersonState = (value: Partial<PersonMentionState> | null | undefined): PersonMentionState => ({
  groupScore: Number.isFinite(value?.groupScore) ? Math.max(0, Number(value?.groupScore)) : 0,
  pairOpen: Boolean(value?.pairOpen),
  lastMentionAt: typeof value?.lastMentionAt === 'string' ? value.lastMentionAt : null,
  skippedDoors: Number.isFinite(value?.skippedDoors)
    ? Math.max(0, Math.min(1, Math.trunc(Number(value?.skippedDoors))))
    : 0,
  triggerBonus: value?.triggerBonus === 1 ? 1 : 0,
  pendingDoor: Boolean(value?.pendingDoor),
})

const loadState = (): MentionState => {
  try {
    const parsed = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as
      | MentionState
      | LegacyMentionState
      | null

    if (parsed && 'version' in parsed && parsed.version === 2 && parsed.people) {
      return {
        version: 2,
        people: Object.fromEntries(
          Object.entries(parsed.people).map(([id, value]) => [id, normalizePersonState(value)]),
        ),
      }
    }

    const legacy = parsed as LegacyMentionState | null
    const legacyTurns = legacy?.mentionTurns ?? legacy?.counts ?? {}
    const people: Record<string, PersonMentionState> = {}
    for (const [id, rawTurns] of Object.entries(legacyTurns)) {
      const turns = Math.max(0, Math.trunc(Number(rawTurns) || 0))
      people[id] = {
        ...blankPersonState(),
        groupScore: Math.ceil(turns / 2),
        pairOpen: turns % 2 === 1,
        pendingDoor: Boolean(legacy?.reminded?.[id]),
      }
    }
    return { version: 2, people }
  } catch {
    return { version: 2, people: {} }
  }
}

const saveState = (state: MentionState) => {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state))
  } catch {
    // Relationship review reminders are best-effort and must never block chat.
  }
}

const isAssistantSelfEntry = (entry: WikiEntry) =>
  [entry.title, ...entry.aliases]
    .map((name) => name.trim().toLocaleLowerCase())
    .some((name) => SELF_NAMES.has(name))

const isManualOnlyEntry = (entry: WikiEntry) =>
  entry.machineKeys
    .map((key) => key.trim().toLocaleLowerCase())
    .some((key) => MANUAL_ONLY_MACHINE_KEYS.has(key))

const mentionedBy = (entry: WikiEntry, text: string) => {
  if (isAssistantSelfEntry(entry) || isManualOnlyEntry(entry)) return false
  const haystack = text.toLocaleLowerCase()
  const names = [entry.title, ...entry.aliases]
    .map((name) => name.trim())
    .filter((name) => name.length >= 2)
  return names.some((name) => haystack.includes(name.toLocaleLowerCase()))
}

const decayAcrossInactivity = (state: PersonMentionState, nowMs: number) => {
  if (!state.lastMentionAt) return
  const previous = new Date(state.lastMentionAt).getTime()
  if (!Number.isFinite(previous) || nowMs <= previous) return

  const elapsedHours = (nowMs - previous) / HOUR_MS
  if (elapsedHours >= 72) {
    state.groupScore = 0
    state.pairOpen = false
    state.skippedDoors = 0
    state.triggerBonus = 0
    state.pendingDoor = false
    return
  }
  if (elapsedHours >= 48) {
    state.groupScore *= 0.25
    state.pairOpen = false
    return
  }
  if (elapsedHours >= 24) {
    state.groupScore *= 0.5
    state.pairOpen = false
  }
}

const finalizeSkippedDoors = (state: MentionState) => {
  let changed = false
  for (const person of Object.values(state.people)) {
    if (!person.pendingDoor) continue
    person.pendingDoor = false
    changed = true

    if (person.triggerBonus === 0) {
      person.skippedDoors += 1
      if (person.skippedDoors >= 2) {
        person.triggerBonus = 1
        person.skippedDoors = 0
      }
    } else {
      person.skippedDoors += 1
      if (person.skippedDoors >= 2) {
        person.triggerBonus = 0
        person.skippedDoors = 0
      }
    }
  }
  return changed
}

export const noteWikiRelationshipReviewOpened = (entryId: string) => {
  const id = entryId.trim()
  if (!id) return
  const state = loadState()
  const person = state.people[id]
  if (!person) return
  person.pendingDoor = false
  person.skippedDoors = 0
  person.triggerBonus = 0
  saveState(state)
}

export const noteWikiPersonMentions = async (text: string): Promise<string | null> => {
  const trimmed = text.trim()
  if (!trimmed) return null

  try {
    const state = loadState()
    const skippedChanged = finalizeSkippedDoors(state)
    const people = await loadPeople()
    try {
      await noteUnknownWikiNames(trimmed, people)
    } catch (error) {
      console.warn('Wiki 未知名字候选记录失败，本轮继续聊天', error)
    }
    const mentioned = people.filter((entry) => mentionedBy(entry, trimmed))

    if (mentioned.length === 0) {
      if (skippedChanged) saveState(state)
      return null
    }

    const now = new Date()
    const nowMs = now.getTime()
    const triggered: WikiEntry[] = []

    for (const entry of mentioned) {
      const person = state.people[entry.id] ?? blankPersonState()
      state.people[entry.id] = person
      decayAcrossInactivity(person, nowMs)

      // K's agreed compression unit: related user turns are paired.
      // 1–2 turns = one group, 3–4 = two groups, and repeated names in one message count once.
      if (person.pairOpen) {
        person.pairOpen = false
      } else {
        person.groupScore += 1
        person.pairOpen = true
      }
      person.lastMentionAt = now.toISOString()

      if (
        !person.pendingDoor
        && person.groupScore + person.triggerBonus >= REVIEW_GROUP_THRESHOLD
      ) {
        person.groupScore = 0
        person.pairOpen = false
        person.pendingDoor = true
        triggered.push(entry)
      }
    }

    saveState(state)
    if (triggered.length === 0) return null

    return [
      '[SOCIAL WIKI REVIEW DOOR]',
      ...triggered.slice(0, 2).map((entry) => [
        `「${entry.title}」的相关用户回合已经达到一次关系复评门槛。这个门槛只反映讨论频率，频率本身没有正面或负面意义。`,
        `这是独立关系观察器的可选入口。只有当你认为当前整段互动值得做一次长期现实关系判断时，才调用 open_wiki_relationship_review，参数 id="${entry.id}"；否则忽略入口并正常回复。`,
        '第一层故意不展示当前颜色、累计票数、评分定义或历史证据。',
      ].join('\n')),
    ].join('\n')
  } catch (error) {
    console.warn('Wiki 人物关系复评候选失败，本轮继续聊天', error)
    return null
  }
}
