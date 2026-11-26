import { chunkTextDocument } from './library_text_chunker.ts'

export type ParsedDocumentSection = {
  text: string
  heading?: string | null
  chapter?: string | null
  pageStart?: number | null
  pageEnd?: number | null
  locator?: Record<string, unknown>
}

export type PreparedChunkRecord = {
  content: string
  heading: string | null
  chapter: string | null
  pageStart: number | null
  pageEnd: number | null
  tokenCount: number | null
  sourceLocator: Record<string, unknown>
}

const normalizeSectionText = (value: string) => value
  .replace(/\r\n?/gu, '\n')
  .replace(/[\t\f\v]+/gu, ' ')
  .replace(/[ \u00a0]+\n/gu, '\n')
  .replace(/\n{4,}/gu, '\n\n\n')
  .trim()

export const createPreparedChunkRecords = (
  sections: ParsedDocumentSection[],
  parser: string,
  maxChars = 4200,
): PreparedChunkRecord[] => {
  const records: PreparedChunkRecord[] = []
  sections.forEach((section, sectionIndex) => {
    const text = normalizeSectionText(section.text)
    if (!text) return
    const chunks = chunkTextDocument(text, {
      format: 'text',
      normalizeNewlines: false,
      maxChars,
    })
    chunks.forEach((chunk) => {
      records.push({
        content: chunk.content,
        heading: chunk.heading || section.heading || null,
        chapter: section.chapter || section.heading || null,
        pageStart: section.pageStart ?? null,
        pageEnd: section.pageEnd ?? section.pageStart ?? null,
        tokenCount: chunk.tokenCount ?? null,
        sourceLocator: {
          format: parser,
          section_index: sectionIndex,
          section_char_start: chunk.startOffset,
          section_char_end: chunk.endOffset,
          ...(section.locator || {}),
        },
      })
    })
  })
  return records
}

export const serializePreparedChunkRecords = (records: PreparedChunkRecord[]): Uint8Array => {
  const encoder = new TextEncoder()
  const payload = records.map((record) => JSON.stringify(record)).join('\n') + (records.length ? '\n' : '')
  return encoder.encode(payload)
}

export const parsePreparedChunkLines = (text: string): PreparedChunkRecord[] => {
  const records: PreparedChunkRecord[] = []
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const raw = JSON.parse(trimmed) as Partial<PreparedChunkRecord>
    if (typeof raw.content !== 'string' || !raw.content.trim()) throw new Error('prepared chunk line has no content')
    records.push({
      content: raw.content,
      heading: typeof raw.heading === 'string' ? raw.heading : null,
      chapter: typeof raw.chapter === 'string' ? raw.chapter : null,
      pageStart: typeof raw.pageStart === 'number' ? raw.pageStart : null,
      pageEnd: typeof raw.pageEnd === 'number' ? raw.pageEnd : (typeof raw.pageStart === 'number' ? raw.pageStart : null),
      tokenCount: typeof raw.tokenCount === 'number' ? raw.tokenCount : null,
      sourceLocator: raw.sourceLocator && typeof raw.sourceLocator === 'object' ? raw.sourceLocator : {},
    })
  }
  return records
}

export const groupPlainTextSections = (
  text: string,
  options: { maxChars?: number; detectHeadings?: boolean } = {},
): ParsedDocumentSection[] => {
  const maxChars = Math.max(4000, options.maxChars ?? 28000)
  const paragraphs = text.replace(/\r\n?/gu, '\n').split(/\n{2,}/u).map((part) => part.trim()).filter(Boolean)
  const sections: ParsedDocumentSection[] = []
  let buffer: string[] = []
  let heading: string | null = null
  let startParagraph = 0

  const headingLike = (value: string) => {
    if (!options.detectHeadings || value.length > 120 || value.includes('\n')) return false
    return /^(?:chapter\s+[\divxlcdm]+\b|book\s+[\divxlcdm]+\b|part\s+[\divxlcdm]+\b|第.{1,12}[章节卷部篇幕]|[一二三四五六七八九十百千0-9]{1,8}[、.．]\s*\S{1,60}|[ivxlcdm]{1,8}[.)]\s+\S{1,60})/iu.test(value)
  }
  const flush = (endParagraph: number) => {
    const body = buffer.join('\n\n').trim()
    if (body) {
      sections.push({
        text: body,
        heading,
        chapter: heading,
        locator: { paragraph_start: startParagraph, paragraph_end: Math.max(startParagraph, endParagraph) },
      })
    }
    buffer = []
  }

  paragraphs.forEach((paragraph, index) => {
    const isHeading = headingLike(paragraph)
    const nextLength = buffer.reduce((sum, part) => sum + part.length + 2, 0) + paragraph.length
    if ((isHeading && buffer.length) || (buffer.length && nextLength > maxChars)) {
      flush(index - 1)
      startParagraph = index
    }
    if (isHeading) heading = paragraph
    buffer.push(paragraph)
  })
  flush(Math.max(0, paragraphs.length - 1))
  return sections
}
