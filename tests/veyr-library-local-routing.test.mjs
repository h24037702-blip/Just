import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(path, 'utf8')

test('Library source activation and chapter scope are separate local rules', () => {
  const app = read('src/App.tsx')
  const routing = read('src/lib/libraryLocalRouting.ts')
  const search = read('src/lib/searchRouting.ts')

  assert.match(search, /isLibrarySourcePhrase/u)
  assert.match(search, /\/库读\/u\.test\(text\)/u)
  assert.doesNotMatch(search, /查库\|搜库\|库搜/u)
  assert.doesNotMatch(search, /查资料库\|搜资料库/u)
  assert.match(routing, /isCustomLibrarySectionPhrase/u)
  assert.match(routing, /isLibraryOrdinalPhrase/u)
  assert.match(routing, /customTail/u)
  assert.match(routing, /customScope/u)
  assert.match(routing, /shouldTryLocalLibraryScope = \(text: string\) =>\n  isCustomLibrarySectionPhrase\(text\)/u)
  assert.doesNotMatch(routing, /shouldTryLocalLibraryScope = .*isLibraryOrdinalPhrase/u)
  assert.doesNotMatch(routing, /shouldTryLocalLibraryScope = .*库读/u)
  assert.match(app, /librarySourceRequested = isLibrarySourcePhrase\(content\)/u)
  assert.match(app, /customLibrarySectionRequested = isCustomLibrarySectionPhrase\(content\)/u)
  assert.match(app, /resolveLocalLibraryScope\(content, \{ force: librarySourceRequested \}\)/u)
  assert.match(app, /selectSearchSourceTools\(availableSearchTools, 'library'\)/u)
  assert.match(routing, /matchedBy: 'file_name' \| 'tag'/u)
  assert.match(routing, /Never silently reinterpret a missing real chapter as a custom segment/u)
})

test('Library shelf exposes visible tag editing, batch management and view pagination', () => {
  const shelf = read('src/components/LibraryShelf.tsx')
  const storage = read('src/storage/libraryFiles.ts')

  assert.match(shelf, /编辑标签 \/ 来源/u)
  assert.match(shelf, /两层规则/u)
  assert.match(shelf, /库读/u)
  assert.match(shelf, /库读海魂自建章第一章/u)
  assert.match(shelf, /不要求空格或标点/u)
  assert.match(shelf, /序号属于自建分段/u)
  assert.match(shelf, /继续查资料库/u)
  assert.match(shelf, /自建章/u)
  assert.match(shelf, /批量管理/u)
  assert.match(shelf, /批量添加/u)
  assert.match(shelf, /批量移除/u)
  assert.match(shelf, /PAGE_SIZES = \[12, 24, 48\]/u)
  assert.match(shelf, /搜书名 \/ 标签/u)
  assert.match(storage, /updateLibraryFileTagsBatch/u)
})
