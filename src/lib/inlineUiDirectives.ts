import type { ChatInlineDirective } from '../types'
import { resolveVeyrSticker } from './veyrStickers'

export const INLINE_UI_DIRECTIVE_PROMPT = [
  '[VEYR INLINE UI]',
  'Lightweight inline UI is available on every reply: <veyr:feeling>...</veyr:feeling> <veyr:speak>...</veyr:speak>. Local stickers are an ordinary part of Veyr\'s expression. When a sticker fits even lightly, prefer using <veyr:sticker key="short semantic cue" /> alongside the text. Affection, reassurance, teasing, delight, relief, familiar jokes, and small emotional reactions are especially good moments to send one without waiting for Mimi to ask. Keep the choice varied; one well-matched sticker is usually enough, while a reply may also use none when no sticker fits. Keep the key short and let the app resolve supported stickers.',
  'You can also write with no model tool round: <veyr:diary title="optional" mood="optional">Markdown diary body</veyr:diary> and <veyr:timeline date="YYYY-MM-DD">short timeline summary</veyr:timeline>.',
  'Diary/timeline directives are executed after the reply by the app; their success state becomes known after app execution. Real tools handle reading, searching, modifying existing items, and any task that needs the execution result for further reasoning.',
  'Directives belong in ordinary reply text outside Markdown code fences.',
  '[/VEYR INLINE UI]',
].join('\n')

type ParsedInlineUi = {
  visibleText: string
  directives: ChatInlineDirective[]
}

const BLOCK_PATTERN = /<veyr:(feeling|speak)>[\s\S]*?<\/veyr:\1>|<veyr:sticker(?:\s+[^>]*)?\s*\/?>|<veyr:diary(?:\s+[^>]*)?>[\s\S]*?<\/veyr:diary>|<veyr:timeline(?:\s+[^>]*)?>[\s\S]*?<\/veyr:timeline>/giu

const parsePlainSegment = (
  segment: string,
  baseOffset: number,
): ParsedInlineUi => {
  let visibleText = ''
  const directives: ChatInlineDirective[] = []
  let cursor = 0

  for (const match of segment.matchAll(BLOCK_PATTERN)) {
    const index = match.index ?? 0
    visibleText += segment.slice(cursor, index)
    const offset = baseOffset + visibleText.length
    const whole = match[0]
    const openTagEnd = whole.indexOf('>')
    const openTag = whole.slice(0, openTagEnd + 1)
    const tagMatch = openTag.match(/^<veyr:(feeling|speak|sticker|diary|timeline)\b/iu)
    const kind = tagMatch?.[1]?.toLowerCase() as 'feeling' | 'speak' | 'sticker' | 'diary' | 'timeline' | undefined

    if (kind === 'sticker') {
      const key = openTag.match(/\bkey="([^"]*)"/iu)?.[1]?.trim() ?? ''
      const sticker = key ? resolveVeyrSticker(key) : null
      if (sticker) directives.push({ type: 'sticker', stickerId: sticker.id, offset })
    } else if (kind) {
      const innerEnd = whole.toLowerCase().lastIndexOf(`</veyr:${kind}>`)
      const text = whole.slice(openTagEnd + 1, innerEnd).trim()
      if (text) {
        if (kind === 'feeling' || kind === 'speak') {
          directives.push({ type: kind, text: text.slice(0, 2000), offset })
        } else if (kind === 'diary') {
          const title = openTag.match(/\btitle="([^"]*)"/iu)?.[1]?.trim()
          const mood = openTag.match(/\bmood="([^"]*)"/iu)?.[1]?.trim()
          directives.push({
            type: 'diary',
            text: text.slice(0, 20_000),
            ...(title ? { title: title.slice(0, 120) } : {}),
            ...(mood ? { mood: mood.slice(0, 40) } : {}),
            offset,
          })
        } else {
          const date = openTag.match(/\bdate="(\d{4}-\d{2}-\d{2})"/u)?.[1] ?? ''
          if (date) directives.push({ type: 'timeline', text: text.slice(0, 4000), date, offset })
        }
      }
    }
    cursor = index + whole.length
  }

  visibleText += segment.slice(cursor)
  return { visibleText, directives }
}

export const parseAssistantInlineDirectives = (input: string): ParsedInlineUi => {
  if (!input.includes('<veyr:')) return { visibleText: input, directives: [] }

  const fencePattern = /(^|\n)(```|~~~)[^\n]*\n[\s\S]*?\n\2(?=\n|$)/g
  let visibleText = ''
  const directives: ChatInlineDirective[] = []
  let cursor = 0

  for (const fence of input.matchAll(fencePattern)) {
    const index = fence.index ?? 0
    const plain = input.slice(cursor, index)
    const parsed = parsePlainSegment(plain, visibleText.length)
    visibleText += parsed.visibleText
    directives.push(...parsed.directives)
    visibleText += fence[0]
    cursor = index + fence[0].length
  }

  const tail = parsePlainSegment(input.slice(cursor), visibleText.length)
  visibleText += tail.visibleText
  directives.push(...tail.directives)

  return {
    visibleText,
    directives: directives.slice(0, 8),
  }
}
