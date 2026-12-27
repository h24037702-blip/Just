import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const read = (path) => fs.readFileSync(path, 'utf8')

test('Library MCP has compact raw find and guarded partial patch tools', () => {
  const source = read('supabase/functions/veyr-library-mcp/index.ts')
  assert.match(source, /registerTool\('library_find_in_file'/u)
  assert.match(source, /registerTool\('library_patch_file'/u)
  assert.match(source, /expected_occurrences/u)
  assert.match(source, /expected_version/u)
  assert.match(source, /Patch guard failed/u)
  assert.match(source, /validateStructuredTextAfterPatch/u)
  assert.match(source, /MAX_DIRECT_EDIT_BYTES/u)
  assert.match(source, /preview: preview\.text/u)
  assert.doesNotMatch(source, /nextText[\s\S]{0,80}jsonResult\(\{[^}]*content:/u)
})

test('partial patch commit invalidates stale parsed chunks and requeues text parsers', () => {
  const migration = read('supabase/migrations/20261201012000_veyr_partial_file_editing.sql')
  assert.match(migration, /veyr_commit_library_text_patch/u)
  assert.match(migration, /delete from public\.veyr_library_chunks/u)
  assert.match(migration, /Superseded by a local text patch/u)
  assert.match(migration, /partial_text_patch/u)
  assert.match(migration, /errcode = '40001'/u)
})

test('file editing tools are gated by explicit modification intent', () => {
  const selection = read('src/lib/chatToolSelection.ts')
  assert.match(selection, /LIBRARY_EDIT_TOOL_NAMES/u)
  assert.match(selection, /library_find_in_file/u)
  assert.match(selection, /library_patch_file/u)
  assert.match(selection, /libraryEditIntent/u)
})

test('Veyr prompt defaults to local file edits and requires explicit full-file intent', () => {
  const migration = read('supabase/migrations/20261201012000_veyr_partial_file_editing.sql')
  const runtime = read('src/storage/runtimePrompts.ts')
  assert.match(migration, /定位 → 小范围读取 → 局部修改 → 后台写回/u)
  assert.match(migration, /全文检查/u)
  assert.match(migration, /整份重写/u)
  assert.match(runtime, /修改已有文件时先找到需要的片段再改/u)
  assert.match(runtime, /明确要全文检查、整份重写或完整输出时再处理整份/u)
})
