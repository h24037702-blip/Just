import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('compacted completed generations hydrate from canonical user and assistant messages', () => {
  const storage = read('src/storage/chatGenerations.ts')
  assert.match(storage, /canonicalMessageIds/u)
  assert.match(storage, /canonicalContentById/u)
  assert.match(storage, /canonicalUserText/u)
  assert.match(storage, /canonicalAssistantText/u)
  assert.match(storage, /row\.state === 'completed' && canonicalAssistantText\.trim\(\)/u)
  assert.match(storage, /snapshot\.userText === 'string' \? snapshot\.userText : canonicalUserText/u)
})

test('terminal detached generations drop resumable-only runtime state immediately', () => {
  const sql = read('supabase/migrations/20261218063500_veyr_chat_generation_canonical_recovery.sql')
  assert.match(sql, /veyr_trim_terminal_generation_runtime/u)
  assert.match(sql, /new\.runner_snapshot := '\{\}'::jsonb/u)
  assert.match(sql, /new\.partial_reasoning := ''/u)
  assert.match(sql, /worker_state, 'idle'\) in \('completed','failed','cancelled'\)/u)
})

test('completed detached generations drop tool receipts after canonical message persistence', () => {
  const sql = read('supabase/migrations/20261218063500_veyr_chat_generation_canonical_recovery.sql')
  assert.match(sql, /veyr_drop_completed_generation_tool_receipts/u)
  assert.match(sql, /new\.assistant_message_id is not null/u)
  assert.match(sql, /delete from public\.veyr_chat_worker_tool_executions/u)
})

test('stopped generations keep the longer failed recovery window', () => {
  const sql = read('supabase/migrations/20261218063500_veyr_chat_generation_canonical_recovery.sql')
  assert.match(sql, /g\.state in \('failed','interrupted','stopped'\)/u)
  assert.match(sql, /v_failed_before/u)
  assert.match(sql, /g\.state = 'completed'/u)
  assert.match(sql, /set assistant_message_id = m\.id/u)
})

test('canonical recovery hardening preserves previous bounded cleanup protections', () => {
  const sql = read('supabase/migrations/20261218063500_veyr_chat_generation_canonical_recovery.sql')
  assert.match(sql, /not in \('queued','running','retry'\)/u)
  assert.match(sql, /state in \('draft','saving_user','user_saved','generating'\)/u)
  assert.match(sql, /jobname = 'veyr-chat-generation-retention'/u)
  assert.doesNotMatch(sql, /delete from public\.messages/u)
  assert.match(sql, /idx_veyr_chat_generations_retention_terminal/u)
})
