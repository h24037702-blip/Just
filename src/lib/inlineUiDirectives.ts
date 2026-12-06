import type { ChatInlineDirective } from '../types'

export const INLINE_UI_DIRECTIVE_PROMPT = [
  '[VEYR INLINE UI]',
  'For lightweight presentation only, you may optionally emit these inline directives as part of the normal reply:',
  '<veyr:feeling>short feeling text</veyr:feeling>',
  '<veyr:speak>text you specifically want available as an on-demand voice line</veyr:speak>',
  '<veyr:sticker name="hug|happy|thinking|annoyed|sleepy|cry|proud|heart"/>',
  'Use them only when they genuinely improve the reply. They are UI hints, not tools, and must never replace search, files, MCP, image generation, database writes, or any action whose result affects later reasoning.',
  'Do not put directives inside Markdown code fences. Do not invent other veyr: directive names. Keep total directives per reply small.',
  '[/VEYR INLINE UI]',
].join('\n')

type ParsedInlineUi = {
  visibleText: string
  directives: ChatInlineDirective[]
}

const BLOCK_PATTERN = /(<veyr:(feeling|speak)>[\s\S]*?<\/veyr:\2>|<veyr:sticker\s+name="([^"]+)"\s*\/>)/giu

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
    const kind = match[2]?.toLowerCase()

    if (kind === 'feeling' || kind === 'speak') {
      const innerStart = whole.indexOf('>') + 1
      const innerEnd = whole.toLowerCase().lastIndexOf(`</veyr:${kind}>`)
      const text = whole.slice(innerStart, innerEnd).trim()
      if (text) directives.push({ type: kind, text: text.slice(0, 2000), offset })
    } else {
      const name = (match[3] ?? '').trim().toLowerCase()
      if (name) directives.push({ type: 'sticker', name: name.slice(0, 40), offset })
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
    visibleText: visibleText.replace(/\n{3,}/g, '\n\n').trim(),
    directives: directives.slice(0, 8),
  }
}
