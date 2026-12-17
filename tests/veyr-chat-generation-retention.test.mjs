import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('chat generation retention scrubs only terminal stale payloads and never active detached work', () => {
  const sql = read('supabase/migrations/20261218054500_veyr_chat_generation_retention.sql')
  assert.match(sql, /create or replace function private\.veyr_prune_chat_generation_transients/u)
  assert.match(sql, /interval '6 hours'/u)
  assert.match(sql, /interval '24 hours'/u)
  assert.match(sql, /interval '30 days'/u)
  assert.match(sql, /not in \('queued','running','retry'\)/u)
  assert.match(sql, /g\.assistant_message_id is not null/u)
  assert.match(sql, /m\.client_id::text = g\.assistant_client_id/u)
  assert.match(sql, /request_snapshot = '\{\}'::jsonb/u)
  assert.match(sql, /runner_snapshot = '\{\}'::jsonb/u)
  assert.match(sql, /partial_reasoning = ''/u)
  assert.match(sql, /partial_content = ''/u)
})

test('retention removes replay and tool receipt payloads but leaves canonical chat messages alone', () => {
  const sql = read('supabase/migrations/20261218054500_veyr_chat_generation_retention.sql')
  assert.match(sql, /delete from public\.veyr_chat_generation_rounds/u)
  assert.match(sql, /delete from public\.veyr_chat_worker_tool_executions/u)
  assert.match(sql, /delete from public\.veyr_chat_generations/u)
  assert.doesNotMatch(sql, /delete from public\.messages/u)
  assert.match(sql, /limit v_batch_size/u)
})

test('retention runs as a bounded hourly Supabase Cron maintenance job', () => {
  const sql = read('supabase/migrations/20261218054500_veyr_chat_generation_retention.sql')
  assert.match(sql, /create extension if not exists pg_cron/u)
  assert.match(sql, /'veyr-chat-generation-retention'/u)
  assert.match(sql, /'23 \* \* \* \*'/u)
  assert.match(sql, /select private\.veyr_prune_chat_generation_transients\(\);/u)
})


test('retention hardening restores compacted completed generations from canonical messages', () => {
  const storage = read('src/storage/chatGenerations.ts')
  assert.match(storage, /canonicalMessageIds/u)
  assert.match(storage, /canonicalContentById/u)
  assert.match(storage, /canonicalUserText/u)
  assert.match(storage, /canonicalAssistantText/u)
  assert.match(storage, /row\.state === 'completed' && canonicalAssistantText\.trim\(\)/u)
})

test('retention hardening drops resumable-only terminal state immediately', () => {
  const sql = read('supabase/migrations/20261218061500_veyr_chat_generation_retention_hardening.sql')
  assert.match(sql, /veyr_trim_terminal_generation_runtime/u)
  assert.match(sql, /new\.runner_snapshot := '\{\}'::jsonb/u)
  assert.match(sql, /new\.partial_reasoning := ''/u)
  assert.match(sql, /veyr_drop_completed_generation_tool_receipts/u)
})

test('stopped generations use the longer failed recovery window and completed rows link canonical replies', () => {
  const sql = read('supabase/migrations/20261218061500_veyr_chat_generation_retention_hardening.sql')
  assert.match(sql, /g\.state in \('failed','interrupted','stopped'\)/u)
  assert.match(sql, /g\.state = 'completed'/u)
  assert.match(sql, /set assistant_message_id = m\.id/u)
  assert.match(sql, /idx_veyr_chat_generations_retention_terminal/u)
})
