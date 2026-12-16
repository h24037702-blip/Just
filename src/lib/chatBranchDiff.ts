import type { ChatMessage } from '../types'

export type ChatBranchTip = {
  id: string
  createdAt: string
  role: ChatMessage['role']
  preview: string
  depth: number
}

export type ChatBranchDiff = {
  commonAncestor: ChatMessage | null
  leftPath: ChatMessage[]
  rightPath: ChatMessage[]
  leftOnly: ChatMessage[]
  rightOnly: ChatMessage[]
}

const cleanPreview = (content: string, max = 72) => {
  const compact = content.replace(/\s+/gu, ' ').trim()
  if (compact.length <= max) return compact
  return `${compact.slice(0, max)}…`
}

export const buildChatBranchPath = (
  messages: ChatMessage[],
  tipId: string | null | undefined,
): ChatMessage[] => {
  if (!tipId) return []
  const byId = new Map(
    messages
      .filter((message) => !message.pending)
      .map((message) => [message.id, message] as const),
  )
  const reversed: ChatMessage[] = []
  const seen = new Set<string>()
  let cursor = byId.get(tipId)

  while (cursor && !seen.has(cursor.id)) {
    reversed.push(cursor)
    seen.add(cursor.id)
    cursor = cursor.parentMessageId ? byId.get(cursor.parentMessageId) : undefined
  }

  return reversed.reverse()
}

export const listChatBranchTips = (messages: ChatMessage[]): ChatBranchTip[] => {
  const persisted = messages.filter((message) => !message.pending)
  const parentIds = new Set(
    persisted
      .map((message) => message.parentMessageId)
      .filter((value): value is string => Boolean(value)),
  )

  return persisted
    .filter((message) => !parentIds.has(message.id))
    .map((message) => ({
      id: message.id,
      createdAt: message.createdAt,
      role: message.role,
      preview: cleanPreview(message.content),
      depth: buildChatBranchPath(persisted, message.id).length,
    }))
    .sort((left, right) =>
      left.createdAt.localeCompare(right.createdAt)
      || left.id.localeCompare(right.id),
    )
}

export const diffChatBranches = (
  messages: ChatMessage[],
  leftTipId: string | null | undefined,
  rightTipId: string | null | undefined,
): ChatBranchDiff => {
  const leftPath = buildChatBranchPath(messages, leftTipId)
  const rightPath = buildChatBranchPath(messages, rightTipId)

  let sharedLength = 0
  while (
    sharedLength < leftPath.length
    && sharedLength < rightPath.length
    && leftPath[sharedLength]?.id === rightPath[sharedLength]?.id
  ) {
    sharedLength += 1
  }

  return {
    commonAncestor: sharedLength > 0 ? leftPath[sharedLength - 1] ?? null : null,
    leftPath,
    rightPath,
    leftOnly: leftPath.slice(sharedLength),
    rightOnly: rightPath.slice(sharedLength),
  }
}

export const chatBranchTipLabel = (tip: ChatBranchTip, index: number) => {
  const role = tip.role === 'user' ? '咪咪' : '维尔'
  const timestamp = Number.isNaN(Date.parse(tip.createdAt))
    ? ''
    : new Date(tip.createdAt).toLocaleString([], {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
  const preview = tip.preview || '空消息'
  return `分支 ${index + 1} · ${role}${timestamp ? ` · ${timestamp}` : ''} · ${preview}`
}
