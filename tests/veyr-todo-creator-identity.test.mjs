import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')

test('Todo creator exposes stable user/assistant roles while preserving legacy storage compatibility', async () => {
  const [types, page, sync, mcp] = await Promise.all([
    read('src/types.ts'),
    read('src/pages/TodoPage.tsx'),
    read('src/storage/supabaseSync.ts'),
    read('supabase/functions/hamster-mcp/index.ts'),
  ])
  assert.match(types, /TodoCreatedBy = 'user' \\| 'assistant'/u)
  assert.match(page, /user: \{ emoji: '●', label: 'H' \}/u)
  assert.doesNotMatch(page, /value="串串"|value="syzygy"/u)
  assert.match(sync, /createdBy === 'syzygy' \|\| createdBy === 'assistant' \? 'assistant' : 'user'/u)
  assert.match(sync, /createdBy === 'assistant' \? 'syzygy' : '串串'/u)
  assert.match(mcp, /TODO_CREATED_BY_SCHEMA = z\.enum\(\['user', 'assistant'\]\)/u)
  assert.match(mcp, /normalizeTodoRowForTool/u)
  assert.match(mcp, /serializeTodoCreatorForStorage/u)
})
