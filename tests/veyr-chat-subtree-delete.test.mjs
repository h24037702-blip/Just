import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const sql = readFileSync(
  new URL('../supabase/migrations/20261129110000_veyr_chat_subtree_delete.sql', import.meta.url),
  'utf8',
).toLowerCase()
const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
const page = readFileSync(new URL('../src/pages/ChatPage.tsx', import.meta.url), 'utf8')
const sync = readFileSync(new URL('../src/storage/supabaseSync.ts', import.meta.url), 'utf8')

test('branch delete previews the exact subtree before mutation', () => {
  assert.match(sql, /veyr_preview_chat_branch_delete/)
  assert.match(sql, /with recursive subtree/)
  assert.match(sql, /count\(\*\)::integer/)
  assert.match(sql, /sibling_count/)
  assert.match(page, /删除从这里开始的整个分支/)
  assert.match(page, /这条消息本身和它后面的所有分支共/)
})

test('branch delete rejects the conversation root and only detaches rows already inside the doomed subtree', () => {
  assert.match(sql, /root message cannot be deleted as a branch/)
  const deleteFn = sql.slice(sql.indexOf('create or replace function public.veyr_delete_chat_branch'))
  assert.match(deleteFn, /set parent_message_id = null/)
  assert.match(deleteFn, /m\.id = any\(v_delete_ids\)/)
  assert.match(deleteFn, /delete from public\.messages/)
  assert.doesNotMatch(deleteFn, /set parent_message_id = v_parent_id/)
})

test('branch deletion invalidates branch compression cache', () => {
  assert.match(sql, /delete from public\.veyr_branch_compression_cache/)
  assert.match(sql, /cache\.conversation_id = v_session_id/)
})

test('deleting the active subtree prefers a surviving sibling branch then falls back to parent', () => {
  assert.match(sql, /abs\(s\.idx - v_target_index\)/)
  assert.match(sql, /v_fallback_tip := coalesce\(v_fallback_tip, v_parent_id\)/)
  assert.match(sql, /set current_message_id = v_fallback_tip/)
})

test('chat client exposes preview and delete as separate operations', () => {
  assert.match(sync, /veyr_preview_chat_branch_delete/)
  assert.match(sync, /veyr_delete_chat_branch/)
  assert.match(app, /previewMessageBranchDelete/)
  assert.match(app, /removeMessageBranch/)
  assert.match(page, /onPreviewDeleteBranch/)
  assert.match(page, /onDeleteBranch/)
})

test('loaded descendants are pruned locally after server subtree deletion', () => {
  assert.match(app, /collectLoadedSubtreeIds/)
  assert.match(app, /messagesRef\.current\.filter\(\(message\) => !loadedDeleteIds\.has\(message\.id\)\)/)
  assert.match(app, /fetchRemoteBranchSegment\(result\.sessionId, result\.currentMessageId, 100\)/)
})
