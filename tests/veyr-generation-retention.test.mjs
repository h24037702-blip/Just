import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const migration = readFileSync(
  new URL('../supabase/migrations/20261218050000_veyr_generation_payload_retention.sql', import.meta.url),
  'utf8',
)

test('terminal detached generations drop resumable worker payload immediately', () => {
  assert.match(migration, /veyr_trim_terminal_generation_runtime/u)
  assert.match(migration, /new\.runner_snapshot := '\{\}'::jsonb/u)
  assert.match(migration, /new\.partial_reasoning := ''/u)
  assert.match(migration, /veyr_drop_completed_generation_tool_receipts/u)
  assert.match(migration, /delete from public\.veyr_chat_worker_tool_executions/u)
})

test('completed generation payloads keep a 24 hour recovery window', () => {
  assert.match(migration, /state = 'completed'/u)
  assert.match(migration, /interval '24 hours'/u)
  assert.match(migration, /request_snapshot = '\{\}'::jsonb/u)
  assert.match(migration, /payload_compacted_at = now\(\)/u)
  assert.match(migration, /assistant_message_id = m\.id/u)
  assert.match(migration, /and g\.assistant_message_id is not null/u)
})

test('failed and stopped generations keep a longer seven day debug window', () => {
  assert.match(migration, /state in \('failed','stopped'\)/u)
  assert.match(migration, /interval '7 days'/u)
})

test('provider round bodies and tool receipts are compacted after retention windows', () => {
  assert.match(migration, /response_body = null/u)
  assert.match(migration, /response_headers = '\{\}'::jsonb/u)
  assert.match(migration, /tool_receipts_deleted/u)
})

test('retention is scheduled in Postgres without deleting canonical chat messages', () => {
  assert.match(migration, /create extension if not exists pg_cron/u)
  assert.match(migration, /veyr-chat-generation-payload-retention/u)
  assert.match(migration, /23 \*\/6 \* \* \*/u)
  assert.doesNotMatch(migration, /delete from public\.messages/u)
  assert.doesNotMatch(migration, /delete from public\.veyr_chat_generations/u)
})
