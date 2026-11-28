import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  createPreparedChunkRecords,
  groupPlainTextSections,
  parsePreparedChunkLines,
  serializePreparedChunkRecords,
} from '../supabase/functions/_shared/library_prepared_chunks.ts'

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')

test('prepared sidecar round-trips deterministic chunk records', () => {
  const sections = [
    { text: '第一章\n\n' + '甲'.repeat(7000), heading: '第一章', chapter: '第一章', locator: { href: 'chapter1.xhtml' } },
    { text: '第二章\n\n' + '乙'.repeat(5000), heading: '第二章', chapter: '第二章', locator: { href: 'chapter2.xhtml' } },
  ]
  const records = createPreparedChunkRecords(sections, 'epub', 1800)
  assert.ok(records.length > 4)
  assert.equal(records[0].chapter, '第一章')
  assert.equal(records.at(-1).chapter, '第二章')
  assert.equal(records[0].sourceLocator.format, 'epub')
  const bytes = serializePreparedChunkRecords(records)
  const restored = parsePreparedChunkLines(new TextDecoder().decode(bytes))
  assert.deepEqual(restored, records)
})

test('DOCX plain-text preparation splits large documents without losing paragraph order', () => {
  const text = ['第一章', ...Array.from({ length: 20 }, (_, i) => `段落${i} ` + '正文'.repeat(1000)), '第二章', '结尾正文'.repeat(1000)].join('\n\n')
  const sections = groupPlainTextSections(text, { maxChars: 8000, detectHeadings: true })
  assert.ok(sections.length >= 4)
  assert.equal(sections[0].heading, '第一章')
  assert.ok(sections.some((section) => section.heading === '第二章'))
  assert.match(sections.map((section) => section.text).join('\n'), /段落0/u)
  assert.match(sections.map((section) => section.text).join('\n'), /结尾正文/u)
})

test('Edge parser keeps DOCX EPUB sidecars and routes PDF through incremental OCR-safe parsing', async () => {
  const [edge, binary, storage] = await Promise.all([
    read('supabase/functions/veyr-library-parse/index.ts'),
    read('supabase/functions/_shared/library_binary_document_parser.ts'),
    read('supabase/functions/_shared/library_storage.ts'),
  ])
  assert.match(edge, /isBinaryParser/u)
  assert.match(edge, /prepared_key/u)
  assert.match(edge, /next_prepared_byte_offset/u)
  assert.match(edge, /readLibraryObjectRange/u)
  assert.match(edge, /writeLibraryObject/u)
  assert.match(edge, /\.eq\('updated_at', job\.updated_at\)/u)
  assert.ok(binary.includes("npm:mammoth@1.13.0/mammoth.browser.js"))
  assert.equal(binary.includes("npm:mammoth@1.13.0/mammoth.browser'"), false)
  assert.equal(binary.includes('npm:mammoth@1.13.0/mammoth.browser\"'), false)
  assert.match(binary, /unpdf@2\.2\.1/u)
  assert.match(binary, /jszip@3\.10\.2/u)
  assert.match(edge, /pdf-v2-page-ocr/u)
  assert.match(binary, /extractPdfScanImage/u)
  assert.match(storage, /getLibraryObjectFetchDescriptor/u)
  assert.match(storage, /createSignedUrl/u)
  assert.match(storage, /x-veyr-owner/u)
})

test('PDF parser keeps page locators and EPUB parser keeps spine href locators', async () => {
  const binary = await read('supabase/functions/_shared/library_binary_document_parser.ts')
  assert.match(binary, /pageStart: pageNumber/u)
  assert.match(binary, /pageEnd: pageNumber/u)
  assert.match(binary, /locator: \{ page: pageNumber \}/u)
  assert.match(binary, /href: path, spine_index/u)
  assert.match(binary, /EPUB contains a path outside the archive root/u)
})
