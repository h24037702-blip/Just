export type BilibiliCommentSort = 'hot' | 'time'

export type BilibiliPurificationSettings = {
  commentSort: BilibiliCommentSort
  commentBlockedKeywords: string[]
  danmakuBlockedKeywords: string[]
  blockedAccounts: string[]
}

export type BilibiliPurificationResult = {
  text: string
  changed: boolean
  warning: string | null
}

const STORAGE_KEY = 'veyr.bilibili.purification.v1'
const MAX_FILTER_ITEMS = 120
const MAX_FILTER_ITEM_LENGTH = 96

export const DEFAULT_BILIBILI_PURIFICATION_SETTINGS: BilibiliPurificationSettings = {
  commentSort: 'hot',
  commentBlockedKeywords: [],
  danmakuBlockedKeywords: [],
  blockedAccounts: [],
}

const normalizeItem = (value: unknown) =>
  typeof value === 'string'
    ? value.trim().replace(/\s+/gu, ' ').slice(0, MAX_FILTER_ITEM_LENGTH)
    : ''

export const normalizeBilibiliFilterList = (value: unknown): string[] => {
  const source = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(/[\n,，]+/gu)
      : []
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of source) {
    const item = normalizeItem(raw)
    if (!item) continue
    const key = item.toLocaleLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(item)
    if (result.length >= MAX_FILTER_ITEMS) break
  }
  return result
}

export const normalizeBilibiliPurificationSettings = (
  value: Partial<BilibiliPurificationSettings> | null | undefined,
): BilibiliPurificationSettings => ({
  commentSort: value?.commentSort === 'time' ? 'time' : 'hot',
  commentBlockedKeywords: normalizeBilibiliFilterList(value?.commentBlockedKeywords),
  danmakuBlockedKeywords: normalizeBilibiliFilterList(value?.danmakuBlockedKeywords),
  blockedAccounts: normalizeBilibiliFilterList(value?.blockedAccounts),
})

export const loadBilibiliPurificationSettings = (): BilibiliPurificationSettings => {
  if (typeof window === 'undefined') return DEFAULT_BILIBILI_PURIFICATION_SETTINGS
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_BILIBILI_PURIFICATION_SETTINGS
    return normalizeBilibiliPurificationSettings(
      JSON.parse(raw) as Partial<BilibiliPurificationSettings>,
    )
  } catch {
    return DEFAULT_BILIBILI_PURIFICATION_SETTINGS
  }
}

export const saveBilibiliPurificationSettings = (
  settings: BilibiliPurificationSettings,
) => {
  const normalized = normalizeBilibiliPurificationSettings(settings)
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized))
    } catch (error) {
      console.warn('保存 B 站净化设置失败；当前调用继续使用本次设置', error)
    }
  }
  return normalized
}

const containsBlockedKeyword = (text: unknown, keywords: string[]) => {
  if (typeof text !== 'string' || keywords.length === 0) return false
  const haystack = text.toLocaleLowerCase()
  return keywords.some((keyword) => haystack.includes(keyword.toLocaleLowerCase()))
}

const blockedAccount = (
  user: unknown,
  mid: unknown,
  blockedAccounts: string[],
) => {
  if (blockedAccounts.length === 0) return false
  const userKey = typeof user === 'string' ? user.trim().toLocaleLowerCase() : ''
  const midKey = typeof mid === 'string' || typeof mid === 'number' ? String(mid).trim().toLocaleLowerCase() : ''
  return blockedAccounts.some((raw) => {
    const key = raw.trim().toLocaleLowerCase().replace(/^uid\s*[:：]\s*/u, '')
    return Boolean(key && (key === userKey || key === midKey))
  })
}

const filterNestedReplies = (
  replies: unknown,
  settings: BilibiliPurificationSettings,
) => {
  if (!Array.isArray(replies)) return { replies, removed: 0 }
  const kept = replies.filter((reply) => {
    if (!reply || typeof reply !== 'object') return true
    const item = reply as Record<string, unknown>
    if (blockedAccount(item.user, item.mid, settings.blockedAccounts)) return false
    return !containsBlockedKeyword(item.content, settings.commentBlockedKeywords)
  })
  return { replies: kept, removed: replies.length - kept.length }
}

const filterCommentArray = (
  value: unknown,
  settings: BilibiliPurificationSettings,
) => {
  if (!Array.isArray(value)) return { items: value, removedComments: 0, removedReplies: 0 }
  let removedComments = 0
  let removedReplies = 0
  const items = value.flatMap((raw) => {
    if (!raw || typeof raw !== 'object') return [raw]
    const item = raw as Record<string, unknown>
    if (
      blockedAccount(item.user, item.mid, settings.blockedAccounts)
      || containsBlockedKeyword(item.content, settings.commentBlockedKeywords)
    ) {
      removedComments += 1
      return []
    }
    const nested = filterNestedReplies(item.replies, settings)
    removedReplies += nested.removed
    return [{ ...item, replies: nested.replies }]
  })
  return { items, removedComments, removedReplies }
}

const hasCommentFilters = (settings: BilibiliPurificationSettings) =>
  settings.commentBlockedKeywords.length > 0 || settings.blockedAccounts.length > 0

const filterBilibiliComments = (
  text: string,
  settings: BilibiliPurificationSettings,
): BilibiliPurificationResult => {
  if (!hasCommentFilters(settings)) return { text, changed: false, warning: null }
  let parsed: Record<string, unknown>
  try {
    parsed = JSON.parse(text) as Record<string, unknown>
  } catch {
    return {
      text: JSON.stringify({
        purification: {
          status: 'blocked-unparsed',
          message: 'Bilibili 评论净化已开启，但上游返回格式无法安全识别；本轮未把未净化评论正文交给模型。',
        },
        comments: [],
        pinned: [],
      }),
      changed: true,
      warning: '评论净化无法解析上游结构，已按硬过滤规则隐藏未净化正文。',
    }
  }

  const comments = filterCommentArray(parsed.comments, settings)
  const pinned = filterCommentArray(parsed.pinned, settings)
  const removedComments = comments.removedComments + pinned.removedComments
  const removedReplies = comments.removedReplies + pinned.removedReplies
  const keptComments = Array.isArray(comments.items) ? comments.items.length : 0
  const keptPinned = Array.isArray(pinned.items) ? pinned.items.length : 0

  const next = {
    ...parsed,
    comments: comments.items,
    pinned: pinned.items,
    purification: {
      status: 'filtered',
      policy: 'hard-delete',
      removedComments,
      removedReplies,
      keptComments,
      keptPinned,
      partial: removedComments > 0 || removedReplies > 0,
      note: removedComments > 0 || removedReplies > 0
        ? '命中的评论/回复已直接从结果删除；结果不足原请求数量时保持少量返回，不自动追加翻页。'
        : '本轮没有命中过滤规则。',
    },
  }
  return {
    text: JSON.stringify(next),
    changed: removedComments > 0 || removedReplies > 0,
    warning: null,
  }
}

const filterBilibiliDanmaku = (
  text: string,
  settings: BilibiliPurificationSettings,
): BilibiliPurificationResult => {
  const keywords = settings.danmakuBlockedKeywords
  if (keywords.length === 0) return { text, changed: false, warning: null }

  try {
    const parsed = JSON.parse(text) as Record<string, unknown>
    if (!Array.isArray(parsed.lines)) {
      return { text, changed: false, warning: null }
    }
    const lines = parsed.lines.filter((line) =>
      typeof line !== 'string' || !containsBlockedKeyword(line, keywords),
    )
    const removedDanmaku = parsed.lines.length - lines.length
    return {
      text: JSON.stringify({
        ...parsed,
        lines,
        returned: lines.length,
        purification: {
          status: 'filtered',
          policy: 'hard-delete',
          removedDanmaku,
          partial: removedDanmaku > 0,
          note: removedDanmaku > 0
            ? '命中关键词的弹幕已直接删除；不会用额外请求补齐数量。'
            : '本轮没有命中过滤规则。',
        },
      }),
      changed: removedDanmaku > 0,
      warning: null,
    }
  } catch {
    const sourceLines = text.split(/\r?\n/gu)
    const lines = sourceLines.filter((line) => !containsBlockedKeyword(line, keywords))
    const removedDanmaku = sourceLines.length - lines.length
    if (removedDanmaku === 0) return { text, changed: false, warning: null }
    return {
      text: lines.join('\n'),
      changed: true,
      warning: '上游返回了纯文本弹幕；已按关键词逐行硬过滤。',
    }
  }
}

export const applyBilibiliPreferencesToArguments = (
  toolName: string,
  args: Record<string, unknown>,
  settings = loadBilibiliPurificationSettings(),
) => {
  if (toolName !== 'bili_comments' || typeof args.sort === 'string') return args
  return { ...args, sort: settings.commentSort }
}

export const purifyBilibiliToolResult = (
  toolName: string,
  text: string,
  settings = loadBilibiliPurificationSettings(),
): BilibiliPurificationResult => {
  if (toolName === 'bili_comments') return filterBilibiliComments(text, settings)
  if (toolName === 'bili_danmaku') return filterBilibiliDanmaku(text, settings)
  return { text, changed: false, warning: null }
}
