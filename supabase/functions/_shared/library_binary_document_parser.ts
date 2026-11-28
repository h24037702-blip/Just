import { groupPlainTextSections, type ParsedDocumentSection } from './library_prepared_chunks.ts'

export type BinaryParserName = 'pdf' | 'docx' | 'epub'

export type LibraryFetchDescriptor = {
  url: string
  headers?: Record<string, string>
}

export type ParsedBinaryDocument = {
  title: string | null
  sections: ParsedDocumentSection[]
  pageCount: number | null
  warnings: string[]
}

const MAX_ARCHIVE_SOURCE_BYTES = 48 * 1024 * 1024
const MAX_EXTRACTED_TEXT_CHARS = 80 * 1024 * 1024
const MAX_EPUB_ENTRIES = 5000
const MAX_PDF_PAGES = 5000
const PDF_MAX_IMAGE_PIXELS = 16_777_216

const exactArrayBuffer = (bytes: Uint8Array): ArrayBuffer =>
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer

const decodeEntities = (value: string) => value
  .replace(/&#(\d+);/gu, (_, raw: string) => String.fromCodePoint(Number(raw)))
  .replace(/&#x([0-9a-f]+);/giu, (_, raw: string) => String.fromCodePoint(Number.parseInt(raw, 16)))
  .replace(/&nbsp;/giu, ' ')
  .replace(/&amp;/giu, '&')
  .replace(/&lt;/giu, '<')
  .replace(/&gt;/giu, '>')
  .replace(/&quot;/giu, '"')
  .replace(/&apos;/giu, "'")

const htmlToText = (html: string) => decodeEntities(
  html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/giu, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/giu, ' ')
    .replace(/<(?:br|hr)\b[^>]*\/?\s*>/giu, '\n')
    .replace(/<\/(?:p|div|section|article|li|h[1-6]|blockquote|tr)>/giu, '\n')
    .replace(/<[^>]+>/gu, ' '),
)
  .replace(/[ \t\u00a0]+/gu, ' ')
  .replace(/ *\n */gu, '\n')
  .replace(/\n{3,}/gu, '\n\n')
  .trim()

const firstHeading = (html: string): string | null => {
  const match = html.match(/<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/iu)
  return match ? htmlToText(match[1]) || null : null
}

const xmlAttributes = (fragment: string): Record<string, string> => {
  const attrs: Record<string, string> = {}
  for (const match of fragment.matchAll(/([:\w-]+)\s*=\s*(["'])([\s\S]*?)\2/gu)) {
    attrs[match[1]] = decodeEntities(match[3])
  }
  return attrs
}

const resolveZipPath = (baseFile: string, href: string): string => {
  const hrefPath = href.split('#')[0].split('?')[0]
  const decoded = (() => {
    try { return decodeURIComponent(hrefPath) } catch { return hrefPath }
  })()
  const base = baseFile.includes('/') ? baseFile.slice(0, baseFile.lastIndexOf('/') + 1) : ''
  const parts = `${base}${decoded}`.replace(/\\/gu, '/').split('/')
  const stack: string[] = []
  for (const part of parts) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (!stack.length) throw new Error('EPUB contains a path outside the archive root')
      stack.pop()
      continue
    }
    stack.push(part)
  }
  return stack.join('/')
}

const assertArchiveSize = (bytes: Uint8Array, parser: string) => {
  if (bytes.byteLength > MAX_ARCHIVE_SOURCE_BYTES) {
    throw new Error(`${parser.toUpperCase()} 文件超过 48MB；请等待大文件专用 worker，当前 Edge parser 不会整包载入。`)
  }
}

export const parseDocxDocument = async (bytes: Uint8Array): Promise<ParsedBinaryDocument> => {
  assertArchiveSize(bytes, 'docx')
  const imported = await import('npm:mammoth@1.13.0/mammoth.browser.js')
  const mammoth = (imported.default ?? imported) as unknown as {
    extractRawText: (input: { arrayBuffer: ArrayBuffer }) => Promise<{
      value: string
      messages?: Array<{ message?: string; type?: string }>
    }>
  }
  const result = await mammoth.extractRawText({ arrayBuffer: exactArrayBuffer(bytes) })
  if (result.value.length > MAX_EXTRACTED_TEXT_CHARS) throw new Error('DOCX 解压后的正文异常巨大，已停止解析。')
  const sections = groupPlainTextSections(result.value, { maxChars: 28000, detectHeadings: true })
  return {
    title: null,
    sections,
    pageCount: null,
    warnings: (result.messages || []).map((message) => message.message || message.type || 'DOCX parser warning').slice(0, 50),
  }
}

type PdfTextItem = { str?: unknown; hasEOL?: unknown }
export type PdfPageLike = { getTextContent: () => Promise<{ items?: unknown[] }>; cleanup?: () => void }
export type PdfDocumentLike = {
  numPages: number
  getPage: (pageNumber: number) => Promise<PdfPageLike>
  getMetadata?: () => Promise<{ info?: Record<string, unknown> }>
  cleanup?: () => void
  destroy?: () => Promise<void>
}

export type PdfScanImage = {
  data: Uint8Array
  width: number
  height: number
}

export const openPdfDocument = async (source: LibraryFetchDescriptor): Promise<PdfDocumentLike> => {
  const imported = await import('npm:unpdf@2.2.1') as unknown as {
    getResolvedPDFJS: () => Promise<{
      getDocument: (options: Record<string, unknown>) => { promise: Promise<PdfDocumentLike> }
    }>
  }
  const pdfjs = await imported.getResolvedPDFJS()
  const loading = pdfjs.getDocument({
    url: source.url,
    httpHeaders: source.headers || undefined,
    rangeChunkSize: 1024 * 1024,
    disableAutoFetch: false,
    disableStream: false,
    useSystemFonts: true,
    maxImageSize: PDF_MAX_IMAGE_PIXELS,
    cMapUrl: 'https://unpkg.com/pdfjs-dist@6.4.299/cmaps/',
    cMapPacked: true,
    useWorkerFetch: true,
  })
  const pdf = await loading.promise
  if (pdf.numPages > MAX_PDF_PAGES) {
    await pdf.destroy?.().catch(() => undefined)
    throw new Error(`PDF 页数 ${pdf.numPages} 超过当前 ${MAX_PDF_PAGES} 页保护上限。`)
  }
  return pdf
}

export const extractPdfPageText = async (pdf: PdfDocumentLike, pageNumber: number): Promise<string> => {
  const page = await pdf.getPage(pageNumber)
  try {
    const content = await page.getTextContent()
    const parts: string[] = []
    for (const raw of content.items || []) {
      const item = raw as PdfTextItem
      if (typeof item.str !== 'string' || !item.str) continue
      parts.push(item.str)
      parts.push(item.hasEOL ? '\n' : ' ')
    }
    return parts.join('').replace(/[ \t]+\n/gu, '\n').replace(/\n{3,}/gu, '\n\n').trim()
  } finally {
    page.cleanup?.()
  }
}

export const extractPdfScanImage = async (pdf: PdfDocumentLike, pageNumber: number): Promise<PdfScanImage | null> => {
  const imported = await import('npm:unpdf@2.2.1') as unknown as {
    extractImages: (
      source: unknown,
      page: number,
      options: { format: 'png' },
    ) => Promise<Array<{ data: Uint8Array | ArrayBuffer; width: number; height: number }>>
  }
  const images = await imported.extractImages(pdf, pageNumber, { format: 'png' })
  const normalized = images
    .map((image) => ({
      data: image.data instanceof Uint8Array ? image.data : new Uint8Array(image.data),
      width: Number(image.width) || 0,
      height: Number(image.height) || 0,
    }))
    .filter((image) => image.data.byteLength > 0 && image.width > 0 && image.height > 0)
    .sort((a, b) => (b.width * b.height) - (a.width * a.height))
  return normalized[0] ?? null
}

export const getPdfDocumentTitle = async (pdf: PdfDocumentLike): Promise<string | null> => {
  const metadata = await pdf.getMetadata?.().catch(() => null)
  return typeof metadata?.info?.Title === 'string' ? metadata.info.Title.trim() || null : null
}

export const parsePdfDocument = async (source: LibraryFetchDescriptor): Promise<ParsedBinaryDocument> => {
  const pdf = await openPdfDocument(source)
  const sections: ParsedDocumentSection[] = []
  const warnings: string[] = []
  let totalChars = 0
  try {
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const text = await extractPdfPageText(pdf, pageNumber)
      totalChars += text.length
      if (totalChars > MAX_EXTRACTED_TEXT_CHARS) throw new Error('PDF 可提取正文异常巨大，已停止解析。')
      if (!text) warnings.push(`第 ${pageNumber} 页没有可提取文字；可由 Library OCR 续建。`)
      else sections.push({
        text,
        pageStart: pageNumber,
        pageEnd: pageNumber,
        locator: { page: pageNumber },
      })
    }
    const title = await getPdfDocumentTitle(pdf)
    return { title, sections, pageCount: pdf.numPages, warnings: warnings.slice(0, 100) }
  } finally {
    pdf.cleanup?.()
    await pdf.destroy?.().catch(() => undefined)
  }
}

type ZipEntryLike = { async: (kind: 'text') => Promise<string>; dir?: boolean }
type ZipLike = { files: Record<string, ZipEntryLike>; file: (path: string) => ZipEntryLike | null }
type JSZipLike = { loadAsync: (buffer: ArrayBuffer) => Promise<ZipLike> }

export const parseEpubDocument = async (bytes: Uint8Array): Promise<ParsedBinaryDocument> => {
  assertArchiveSize(bytes, 'epub')
  const imported = await import('npm:jszip@3.10.2')
  const JSZip = (imported.default ?? imported) as unknown as JSZipLike
  const zip = await JSZip.loadAsync(exactArrayBuffer(bytes))
  if (Object.keys(zip.files).length > MAX_EPUB_ENTRIES) throw new Error('EPUB 内部文件数量异常，已停止解析。')

  const container = await zip.file('META-INF/container.xml')?.async('text')
  let opfPath = container?.match(/<rootfile\b[^>]*full-path\s*=\s*(["'])(.*?)\1/iu)?.[2] || null
  if (!opfPath) opfPath = Object.keys(zip.files).find((path) => path.toLowerCase().endsWith('.opf')) || null
  if (!opfPath) throw new Error('EPUB 缺少 package OPF。')
  const opfEntry = zip.file(opfPath)
  if (!opfEntry) throw new Error('EPUB package OPF 不存在。')
  const opf = await opfEntry.async('text')
  const titleMatch = opf.match(/<dc:title\b[^>]*>([\s\S]*?)<\/dc:title>/iu)
  const title = titleMatch ? htmlToText(titleMatch[1]) || null : null

  const manifest = new Map<string, { href: string; mediaType: string; properties: string }>()
  for (const match of opf.matchAll(/<item\b([^>]*?)\/?\s*>/giu)) {
    const attrs = xmlAttributes(match[1])
    if (!attrs.id || !attrs.href) continue
    manifest.set(attrs.id, {
      href: attrs.href,
      mediaType: attrs['media-type'] || '',
      properties: attrs.properties || '',
    })
  }
  const spineIds = [...opf.matchAll(/<itemref\b([^>]*?)\/?\s*>/giu)]
    .map((match) => xmlAttributes(match[1]).idref)
    .filter(Boolean)

  const navLabels = new Map<string, string>()
  const navEntry = [...manifest.values()].find((item) => /(?:^|\s)nav(?:\s|$)/u.test(item.properties))
  if (navEntry) {
    const navPath = resolveZipPath(opfPath, navEntry.href)
    const navHtml = await zip.file(navPath)?.async('text')
    if (navHtml) {
      for (const match of navHtml.matchAll(/<a\b([^>]*?)>([\s\S]*?)<\/a>/giu)) {
        const href = xmlAttributes(match[1]).href
        if (!href) continue
        const label = htmlToText(match[2])
        if (!label) continue
        const key = resolveZipPath(navPath, href).split('#')[0]
        if (!navLabels.has(key)) navLabels.set(key, label)
      }
    }
  }

  const sections: ParsedDocumentSection[] = []
  let totalChars = 0
  const candidateIds = spineIds.length ? spineIds : [...manifest.keys()]
  for (const id of candidateIds) {
    const item = manifest.get(id)
    if (!item || !/(?:xhtml|html)/iu.test(item.mediaType || item.href)) continue
    const path = resolveZipPath(opfPath, item.href)
    const entry = zip.file(path)
    if (!entry || entry.dir) continue
    const html = await entry.async('text')
    const text = htmlToText(html)
    if (!text) continue
    totalChars += text.length
    if (totalChars > MAX_EXTRACTED_TEXT_CHARS) throw new Error('EPUB 解压后的正文异常巨大，已停止解析。')
    const heading = firstHeading(html) || navLabels.get(path) || null
    sections.push({
      text,
      heading,
      chapter: heading,
      locator: { href: path, spine_index: sections.length },
    })
  }
  if (!sections.length) throw new Error('EPUB 没有找到可读取的正文 spine。')
  return { title, sections, pageCount: null, warnings: [] }
}
