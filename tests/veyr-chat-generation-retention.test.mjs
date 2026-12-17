import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('chat generation execution payloads are temporary while canonical messages survive', () => {
  const sql = read('supabase/migrations/20261218054500_veyr_chat_generation_retention.sql')

  assert.match(sql, /private\.veyr_slim_terminal_chat_generation/u)
  assert.doesNotMatch(sql, /new\.request_snapshot := '\{\}'::jsonb/u)
  assert.match(sql, /new\.runner_snapshot := '\{\}'::jsonb/u)
  assert.match(sql, /new\.partial_reasoning := ''/u)
  assert.match(sql, /update public\.veyr_chat_generations g[\s\S]*?request_snapshot = '\{\}'::jsonb/u)

  assert.match(sql, /private\.veyr_cleanup_chat_generation_payloads/u)
  assert.match(sql, /interval '24 hours'/u)
  assert.match(sql, /interval '7 days'/u)
  assert.match(sql, /delete from public\.veyr_chat_generation_rounds/u)
  assert.match(sql, /delete from public\.veyr_chat_worker_tool_executions/u)
  assert.match(sql, /delete from public\.veyr_chat_generations/u)

  // A detached worker that still owns a job must never be swept by retention.
  assert.match(sql, /not in \('queued', 'running', 'retry'\)/u)

  // Conversation history is canonical and must not be pruned by execution cleanup.
  assert.doesNotMatch(sql, /delete from public\.messages/u)
  assert.doesNotMatch(sql, /update public\.messages/u)
})

test('chat generation retention is self-cleaning and does not force database rewrites', () => {
  const sql = read('supabase/migrations/20261218054500_veyr_chat_generation_retention.sql')

  assert.match(sql, /create extension if not exists pg_cron/u)
  assert.match(sql, /veyr-chat-generation-retention/u)
  assert.match(sql, /cron\.unschedule/u)
  assert.match(sql, /cron\.schedule/u)
  assert.match(sql, /delete from cron\.job_run_details/u)

  // Autovacuum should reclaim dead tuples/TOAST asynchronously; never lock the
  // chat tables hourly with VACUUM FULL.
  assert.doesNotMatch(sql, /^\s*vacuum\s+full\b/imu)
})

test('release allowlist carries the retention migration', () => {
  const release = read('scripts/veyr-remote-release.sh')
  assert.match(release, /20261218054500_veyr_chat_generation_retention\.sql/u)
})
