import type { ChatMessage, ChatTimelineItem, LetterEntry } from '../types'

export type TimelineReconcileMetrics = {
  rebuilt: boolean
  sorted: boolean
  patchedRows: number
}
export type ChatTimelineCache = {
  key: string
  items: ChatTimelineItem[]
  messageCount: number
  letterCount: number
  lettersReference: LetterEntry[]
  streamingMessageId: string | null
  streamingItemIndex: number
}

const sortTimeline = (items: ChatTimelineItem[]) => items.sort((left, right) => {
  const primary = new Date(left.sortTime).getTime() - new Date(right.sortTime).getTime()
  if (primary !== 0) return primary
  if (left.type === 'message' && right.type === 'message') {
    return new Date(left.message.createdAt).getTime() - new Date(right.message.createdAt).getTime()
  }
  if (left.type === 'letter' && right.type === 'letter') {
    return new Date(left.letter.createdAt).getTime() - new Date(right.letter.createdAt).getTime()
  }
  return left.type === 'message' ? -1 : 1
})

const structureKey = (messages: ChatMessage[], letters: LetterEntry[]) => [
  ...messages.map((message) => `m:${message.id}:${message.createdAt}`),
  ...letters.map((letter) => `l:${letter.id}:${letter.createdAt}`),
].join('|')

export const reconcileChatTimeline = (
  previous: ChatTimelineCache | null,
  messages: ChatMessage[],
  letters: LetterEntry[],
): ChatTimelineCache & { metrics: TimelineReconcileMetrics } => {
  const streamingMessage = messages.at(-1)
  // Streaming only replaces the current assistant object. When timeline shape
  // and letters are unchanged, patch its known row directly without scanning,
  // mapping, or sorting the historical branch.
  if (
    previous
    && streamingMessage?.pending === true
    && previous.messageCount === messages.length
    && previous.letterCount === letters.length
    && previous.lettersReference === letters
    && previous.streamingMessageId === streamingMessage.id
    && previous.streamingItemIndex >= 0
  ) {
    const previousItem = previous.items[previous.streamingItemIndex]
    if (previousItem?.type === 'message' && previousItem.message !== streamingMessage) {
      const items = [...previous.items]
      items[previous.streamingItemIndex] = { ...previousItem, message: streamingMessage }
      return { ...previous, items, metrics: { rebuilt: false, sorted: false, patchedRows: 1 } }
    }
    return { ...previous, metrics: { rebuilt: false, sorted: false, patchedRows: 0 } }
  }

  const key = structureKey(messages, letters)
  if (previous?.key === key) {
    const currentMessages = new Map(messages.map((message) => [message.id, message]))
    let patchedRows = 0
    const items = previous.items.map((item) => {
      if (item.type !== 'message') return item
      const message = currentMessages.get(item.id)
      if (!message || message === item.message) return item
      patchedRows += 1
      return { ...item, message }
    })
    const streamingMessageId = streamingMessage?.pending ? streamingMessage.id : null
    return {
      key,
      items,
      messageCount: messages.length,
      letterCount: letters.length,
      lettersReference: letters,
      streamingMessageId,
      streamingItemIndex: streamingMessageId ? items.findIndex((item) => item.type === 'message' && item.id === streamingMessageId) : -1,
      metrics: { rebuilt: false, sorted: false, patchedRows },
    }
  }

  const items = sortTimeline([
    ...messages.map((message): ChatTimelineItem => ({
      type: 'message',
      id: message.id,
      sortTime: message.clientCreatedAt ?? message.createdAt,
      message,
    })),
    ...letters.map((letter): ChatTimelineItem => ({
      type: 'letter',
      id: letter.id,
      sortTime: letter.createdAt,
      letter,
    })),
  ])
  const streamingMessageId = streamingMessage?.pending ? streamingMessage.id : null
  return {
    key,
    items,
    messageCount: messages.length,
    letterCount: letters.length,
    lettersReference: letters,
    streamingMessageId,
    streamingItemIndex: streamingMessageId ? items.findIndex((item) => item.type === 'message' && item.id === streamingMessageId) : -1,
    metrics: { rebuilt: true, sorted: true, patchedRows: 0 },
  }
}
