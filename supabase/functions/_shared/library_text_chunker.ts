export type LibraryTextChunk = {
  chunkIndex: number
  content: string
  heading: string | null
  startOffset: number
  endOffset: number
  tokenCount: number
}

export type LibraryTextChunkOptions = {
  maxChars?: number
  minBreakChars?: number
  format?: 'text' | 'markdown'
  normalizeNewlines?: boolean
}

const DEFAULT_MAX_CHARS = 4200
const DEFAULT_MIN_BREAK_CHARS = 2200

const estimateTokens = (text: string): number => {
  let cjk = 0
  let other = 0
  for (const char of text) {
    if (/\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}|\p{Script=Hangul}/u.test(char)) cjk += 1
    else other += 1
  }
  return Math.max(1, cjk + Math.ceil(other / 4))
}

const headingAt = (text: string, offset: number): string | null => {
  const currentLineEnd = text.indexOf('\n', Math.max(0, offset))
  const currentLine = text.slice(Math.max(0, offset), currentLineEnd < 0 ? text.length : currentLineEnd)
  const currentMatch = currentLine.match(/^#{1,6}\s+(.+?)\s*$/u)
  if (currentMatch) return currentMatch[1].trim() || null

  const prefix = text.slice(0, Math.max(0, offset))
  const lines = prefix.split('\n')
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const match = lines[index].match(/^#{1,6}\s+(.+?)\s*$/u)
    if (match) return match[1].trim() || null
  }
  return null
}

const chooseBreak = (text: string, start: number, maxChars: number, minBreakChars: number): number => {
  const hardEnd = Math.min(text.length, start + maxChars)
  if (hardEnd >= text.length) return text.length

  const floor = Math.min(hardEnd, start + minBreakChars)
  const window = text.slice(floor, hardEnd)
  const candidates = [
    window.lastIndexOf('\n\n'),
    window.lastIndexOf('\n'),
    Math.max(window.lastIndexOf('。'), window.lastIndexOf('！'), window.lastIndexOf('？')),
    Math.max(window.lastIndexOf('. '), window.lastIndexOf('! '), window.lastIndexOf('? ')),
  ]
  const best = Math.max(...candidates)
  if (best >= 0) {
    const token = window.slice(best, best + 2)
    const advance = token === '\n\n' || token.endsWith(' ') ? 2 : 1
    return Math.min(hardEnd, floor + best + advance)
  }
  return hardEnd
}

export const chunkTextDocument = (
  rawText: string,
  options: LibraryTextChunkOptions = {},
): LibraryTextChunk[] => {
  const text = options.normalizeNewlines === false ? rawText : rawText.replace(/\r\n?/g, '\n')
  const maxChars = Math.max(800, Math.floor(options.maxChars || DEFAULT_MAX_CHARS))
  const minBreakChars = Math.max(200, Math.min(maxChars - 1, Math.floor(options.minBreakChars || DEFAULT_MIN_BREAK_CHARS)))
  const format = options.format || 'text'
  const chunks: LibraryTextChunk[] = []

  let start = 0
  while (start < text.length) {
    while (start < text.length && /\s/u.test(text[start])) start += 1
    if (start >= text.length) break

    let end = chooseBreak(text, start, maxChars, minBreakChars)
    if (end <= start) end = Math.min(text.length, start + maxChars)
    const rawSlice = text.slice(start, end)
    const content = rawSlice.trim()
    if (content) {
      chunks.push({
        chunkIndex: chunks.length,
        content,
        heading: format === 'markdown' ? headingAt(text, start) : null,
        startOffset: start,
        endOffset: end,
        tokenCount: estimateTokens(content),
      })
    }
    start = end
  }

  return chunks
}
