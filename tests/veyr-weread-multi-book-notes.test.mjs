import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(path, 'utf8')

test('WeRead exposes a single multi-book notes tool for 2-6 books', () => {
  const edge = read('supabase/functions/veyr-weread-mcp/index.ts')
  const chat = read('src/lib/chatToolSelection.ts')
  const novel = read('src/pages/NovelPage.tsx')

  assert.match(edge, /name: 'weread_multi_book_notes'/u)
  assert.match(edge, /minItems: 2/u)
  assert.match(edge, /maxItems: 6/u)
  assert.match(edge, /slice\(0, 6\)/u)
  assert.match(edge, /offset \+= 3/u)
  assert.match(edge, /Promise\.all\(batch\.map\(readOne\)\)/u)
  assert.match(edge, /successCount/u)
  assert.match(edge, /failureCount/u)
  assert.match(edge, /SKILL_VERSION = '1\.0\.7'/u)

  assert.match(chat, /'weread_multi_book_notes'/u)
  assert.match(novel, /'weread_multi_book_notes'/u)
})

test('multi-book notes keeps one-book failures isolated', () => {
  const edge = read('supabase/functions/veyr-weread-mcp/index.ts')
  const start = edge.indexOf("case 'weread_multi_book_notes'")
  const end = edge.indexOf("case 'weread_book_progress'", start)
  const block = edge.slice(start, end)

  assert.match(block, /try \{/u)
  assert.match(block, /catch \(error\)/u)
  assert.match(block, /ok: false/u)
  assert.match(block, /books: results/u)
})
