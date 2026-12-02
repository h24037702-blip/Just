import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(path, 'utf8')

test('Library Reader is a real authenticated route backed by read-only Library MCP', () => {
  const app = read('src/App.tsx')
  const reader = read('src/pages/LibraryReaderPage.tsx')
  assert.match(app, /path="\/library\/:fileId"/u)
  assert.match(app, /<LibraryReaderPage/u)
  assert.match(reader, /callMcpTool\(auth, 'library_read'/u)
  assert.match(reader, /CHUNKS_PER_PAGE = 12/u)
  assert.doesNotMatch(reader, /openrouter-chat|conversation-dispatch/u)
})

test('Search results and Library shelf open exact files/chunks in the Reader', () => {
  const search = read('src/pages/SearchPage.tsx')
  const shelf = read('src/components/LibraryShelf.tsx')
  assert.match(search, /`\/library\/\$\{fileId\}\?chunk=/u)
  assert.match(search, /hit=\$\{encodeURIComponent\(chunkId\)\}/u)
  assert.match(shelf, /to=\{`\/library\/\$\{file\.id\}`\}/u)
  assert.match(shelf, />阅读</u)
})

test('Reader keeps file reading bounded and exposes provenance', () => {
  const reader = read('src/pages/LibraryReaderPage.tsx')
  assert.match(reader, /Math\.min\(CHUNKS_PER_PAGE, endChunk - start \+ 1\)/u)
  assert.match(reader, /page_start/u)
  assert.match(reader, /source_locator/u)
  assert.match(reader, /下一段/u)
  assert.match(reader, /is-hit/u)
})

test('Reader supports direct chunk jumps and copying the bounded visible window', () => {
  const reader = read('src/pages/LibraryReaderPage.tsx')
  assert.match(reader, /handleJumpChunk/u)
  assert.match(reader, /type="number"/u)
  assert.match(reader, /复制当前段落/u)
  assert.match(reader, /navigator\.clipboard\.writeText/u)
  assert.match(reader, /payload\.chunks\.flatMap/u)
})

test('Reader can search within the current file and jump to an exact hit without a new backend', () => {
  const reader = read('src/pages/LibraryReaderPage.tsx')
  assert.match(reader, /callMcpTool\(auth, 'library_search'/u)
  assert.match(reader, /file_id: fileId/u)
  assert.match(reader, /neighbors: 0/u)
  assert.match(reader, /handleFileHit/u)
  assert.match(reader, /activeHitChunkId/u)
  assert.match(reader, /本文搜索/u)
})

test('Reader remembers a per-file local reading window without overriding explicit search hits', async () => {
  const reader = await read('src/pages/LibraryReaderPage.tsx')
  assert.match(reader, /veyr\.library\.reader\.progress\.v1:/u)
  assert.match(reader, /readStoredStartChunk\(fileId\)/u)
  assert.match(reader, /routeStart \?\? readStoredStartChunk\(fileId\) \?\? 0/u)
  assert.match(reader, /storeStartChunk\(fileId, start\)/u)
  assert.match(reader, /已记住位置/u)
  assert.match(reader, />从头</u)
})


test('Reader uses a compact adaptive TOC and keeps each opened section bounded', () => {
  const reader = read('src/pages/LibraryReaderPage.tsx')
  const mcp = read('supabase/functions/veyr-library-mcp/index.ts')
  assert.match(mcp, /registerTool\('library_toc'/u)
  assert.match(mcp, /automaticPageSectionSize/u)
  assert.match(mcp, /pageCount \/ 24/u)
  assert.match(mcp, /Math\.min\(60, Math\.max\(10/u)
  assert.match(reader, /library-reader-toc/u)
  assert.match(reader, /每段页数/u)
  assert.match(reader, /handleRenameSection/u)
  assert.match(reader, /READER_SECTION_NAMES_PREFIX/u)
  assert.match(reader, /activeSection\?\.end_chunk/u)
  assert.match(reader, /Math\.min\(CHUNKS_PER_PAGE, endChunk - start \+ 1\)/u)
})
