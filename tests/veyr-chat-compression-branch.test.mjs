import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const source = readFileSync(new URL('../supabase/functions/openrouter-chat/index.ts', import.meta.url), 'utf8')

test('chat compression loads only the selected branch path', () => {
  assert.match(source, /rest\/v1\/rpc\/veyr_chat_branch_path/)
  assert.doesNotMatch(source, /rest\/v1\/messages\?\$\{query\.toString\(\)\}/)
})

test('chat compression cache is branch scoped while RP keeps legacy cache', () => {
  assert.match(source, /from\('veyr_branch_compression_cache'\)/)
  assert.match(source, /branch_tip_message_id/)
  assert.match(source, /from\('compression_cache'\)/)
  assert.match(source, /module === 'chat'/)
})

test('branch tip comes from the current branch history and participates in cache writes', () => {
  assert.match(source, /branchTipMessageId = compressionModule === 'chat'/)
  assert.match(source, /fullHistory\.map\(\(message\) => message\.id\)/)
  assert.match(source, /branchTipMessageId,\n\s*\)/)
})

test('chat runtime rebuilds the full selected branch when UI paging has loaded only one page', () => {
  assert.match(source, /messages: \[\.\.\.systemMessages, \.\.\.fullAsMessages\]/)
  assert.match(source, /UI paging[\s\S]*?never truncates the model's current-thread context/)
})

test('chat compression reuses only ancestor caches from the currently selected branch', () => {
  assert.match(source, /branchPathIds\.has\(cachedTip\) && branchPathIds\.has\(cachedBoundary\)/)
  assert.match(source, /order\('updated_at', \{ ascending: false \}\)/)
  assert.doesNotMatch(source, /\.eq\('branch_tip_message_id', branchTipMessageId\)/)
})

