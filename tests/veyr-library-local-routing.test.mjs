import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(path, 'utf8')

test('Library direct words share one boundary rule and may join each other', () => {
  const search = read('src/lib/searchRouting.ts')
  const routing = read('src/lib/libraryLocalRouting.ts')
  const shelf = read('src/components/LibraryShelf.tsx')

  assert.match(search, /库读\(\?=\$\|\\s\)/u)
  assert.match(search, /库读自建章\(\?=\$\|\\s\)/u)
  assert.match(routing, /自建章\(\?=\$\|\\s\)/u)
  assert.match(routing, /库读自建章\(\?=\$\|\\s\)/u)
  assert.match(shelf, /两个特殊词按同一套规则处理/u)
  assert.match(shelf, /库读 海魂/u)
  assert.match(shelf, /自建章 第一章/u)
  assert.match(shelf, /库读自建章 第一章/u)
  assert.match(shelf, /中间不用空格/u)
})

test('Library shelf exposes visible tag editing, batch management and view pagination', () => {
  const shelf = read('src/components/LibraryShelf.tsx')
  const storage = read('src/storage/libraryFiles.ts')

  assert.match(shelf, /编辑标签 \/ 来源/u)
  assert.match(shelf, /批量管理/u)
  assert.match(shelf, /批量添加/u)
  assert.match(shelf, /批量移除/u)
  assert.match(shelf, /PAGE_SIZES = \[12, 24, 48\]/u)
  assert.match(shelf, /搜书名 \/ 标签/u)
  assert.match(storage, /updateLibraryFileTagsBatch/u)
})
