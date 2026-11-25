import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const source = readFileSync(new URL('../supabase/functions/hamster-mcp/index.ts', import.meta.url), 'utf8')

test('existing chat MCP exposes cross-thread archive tools', () => {
  for (const tool of ['search_chat_archive', 'read_chat_context', 'list_chat_sessions']) {
    assert.match(source, new RegExp(`registerTool\\('${tool}'`))
  }
})

test('chat archive tools are read-only and owner-scoped', () => {
  assert.match(source, /search_chat_archive[\s\S]*?readOnlyHint: true/)
  assert.match(source, /read_chat_context[\s\S]*?readOnlyHint: true/)
  assert.match(source, /list_chat_sessions[\s\S]*?readOnlyHint: true/)
  assert.match(source, /\.eq\('user_id', USER_ID\)/)
})

test('MCP instructions explicitly route cross-thread recall through archive search', () => {
  assert.match(source, /查以前/)
  assert.match(source, /看其他线程/)
  assert.match(source, /search_chat_archive/)
  assert.match(source, /read_chat_context/)
})


test('chat archive search keeps a CJK substring fallback instead of relying on FTS alone', () => {
  assert.match(source, /\.textSearch\('content', trimmed/)
  assert.match(source, /\.ilike\('content', `%\$\{escapeLikePattern\(trimmed\)\}%`\)/)
  assert.match(source, /matched_by:/)
  assert.match(source, /substring/)
})

test('read_chat_context follows parent and descendant links instead of chronological siblings', () => {
  assert.match(source, /veyr_chat_archive_context_service/)
  assert.match(source, /p_user_id: USER_ID/)
  assert.match(source, /branch_strategy: 'database_branch_path'/)
  const block = source.slice(source.indexOf("server.registerTool('read_chat_context'"), source.indexOf("server.registerTool('list_chat_sessions'"))
  assert.doesNotMatch(block, /\.lt\('created_at'/)
  assert.doesNotMatch(block, /\.gt\('created_at'/)
})
