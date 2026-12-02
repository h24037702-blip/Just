import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(path, 'utf8')

test('Library chapter routing uses natural book/tag matching and explicit custom-section wording', () => {
  const app = read('src/App.tsx')
  const routing = read('src/lib/libraryLocalRouting.ts')
  const search = read('src/lib/searchRouting.ts')

  assert.doesNotMatch(routing, /isExplicitLibraryShortcut/u)
  assert.doesNotMatch(search, /isExplicitLibrarySearchText/u)
  assert.match(search, /librarySourcePhrase/u)
  assert.match(search, /库读\|查库\|搜库\|库搜/u)
  assert.match(routing, /shouldTryLocalLibraryScope/u)
  assert.match(routing, /自建\\s\*\(\?:章\|节\|段\)/u)
  assert.match(app, /resolveLocalLibraryScope\(content\)/u)
  assert.match(app, /directLibraryScope/u)
  assert.match(app, /selectSearchSourceTools\(availableSearchTools, 'library'\)/u)
  assert.match(routing, /matchedBy: 'file_name' \| 'tag'/u)
  assert.match(routing, /tokenOwners/u)
  assert.match(routing, /Never silently reinterpret a missing real chapter as a custom segment/u)
})

test('Library shelf exposes visible tag editing, batch management and view pagination', () => {
  const shelf = read('src/components/LibraryShelf.tsx')
  const storage = read('src/storage/libraryFiles.ts')

  assert.match(shelf, /编辑标签 \/ 来源/u)
  assert.match(shelf, /自建章/u)
  assert.match(shelf, /不需要额外写/u)
  assert.match(shelf, /批量管理/u)
  assert.match(shelf, /批量添加/u)
  assert.match(shelf, /批量移除/u)
  assert.match(shelf, /PAGE_SIZES = \[12, 24, 48\]/u)
  assert.match(shelf, /搜书名 \/ 标签/u)
  assert.match(storage, /updateLibraryFileTagsBatch/u)
})
