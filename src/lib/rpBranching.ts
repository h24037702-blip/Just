import type { RpMessage } from '../types'

const compareRpMessages = (left: RpMessage, right: RpMessage) => {
  const leftPosition = left.branchPosition ?? Number.MAX_SAFE_INTEGER
  const rightPosition = right.branchPosition ?? Number.MAX_SAFE_INTEGER
  if (leftPosition !== rightPosition) return leftPosition - rightPosition
  const created = left.createdAt.localeCompare(right.createdAt)
  if (created !== 0) return created
  return left.id.localeCompare(right.id)
}

export const selectRpBranchPath = (
  allMessages: RpMessage[],
  tipMessageId: string | null | undefined,
): RpMessage[] => {
  if (allMessages.length === 0) return []

  const hasBranchMetadata = allMessages.some(
    (message) => message.parentMessageId !== null || message.branchPosition !== null,
  )
  if (!hasBranchMetadata) {
    return [...allMessages].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
  }

  const byId = new Map(allMessages.map((message) => [message.id, message]))
  let tip = tipMessageId ? byId.get(tipMessageId) : undefined
  if (!tip) {
    const parentIds = new Set(allMessages.map((message) => message.parentMessageId).filter(Boolean))
    const leaves = allMessages.filter((message) => !parentIds.has(message.id))
    tip = [...(leaves.length ? leaves : allMessages)]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))[0]
  }
  if (!tip) return []

  const reversed: RpMessage[] = []
  const visited = new Set<string>()
  let current: RpMessage | undefined = tip
  while (current && !visited.has(current.id)) {
    reversed.push(current)
    visited.add(current.id)
    current = current.parentMessageId ? byId.get(current.parentMessageId) : undefined
  }
  return reversed.reverse()
}

export const getRpSiblingState = (allMessages: RpMessage[], messageId: string) => {
  const current = allMessages.find((message) => message.id === messageId)
  if (!current) return { index: 0, count: 1, canPrevious: false, canNext: false }
  const siblings = allMessages
    .filter((message) => message.parentMessageId === current.parentMessageId)
    .sort(compareRpMessages)
  const index = Math.max(0, siblings.findIndex((message) => message.id === messageId))
  return {
    index,
    count: siblings.length,
    canPrevious: index > 0,
    canNext: index >= 0 && index < siblings.length - 1,
  }
}
