import type { ChatInlineDirective } from '../types'

export const INLINE_UI_DIRECTIVE_PROMPT = [
  '[VEYR INLINE UI]',
  'Optional display-only tags, use sparingly: <veyr:feeling>...</veyr:feeling> <veyr:speak>...</veyr:speak>.',
  'Never use them inside code fences or instead of a real tool/action.',
  '[/VEYR INLINE UI]',
].join('\n')

type ParsedInlineUi = {
  visibleText: string
  directives: ChatInlineDirective[]
}

const BLOCK_PATTERN = /<veyr:(feeling|speak)>[\s\S]*?<\/veyr:\1>/giu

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
    const kind = match[1]?.toLowerCase() as 'feeling' | 'speak' | undefined

    if (kind) {
      const innerStart = whole.indexOf('>') + 1
      const innerEnd = whole.toLowerCase().lastIndexOf(`</veyr:${kind}>`)
      const text = whole.slice(innerStart, innerEnd).trim()
      if (text) directives.push({ type: kind, text: text.slice(0, 2000), offset })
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
