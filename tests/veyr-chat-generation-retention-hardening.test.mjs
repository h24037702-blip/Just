import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('retention hardening removes abandoned non-worker-owned generations', () => {
  const sql = read('supabase/migrations/20261218061000_veyr_chat_generation_retention_hardening.sql')
  assert.match(sql, /state in \('draft','saving_user','user_saved','generating'\)/u)
  assert.match(sql, /not in \('queued','running','retry'\)/u)
  assert.match(sql, /interval '7 days'/u)
  assert.match(sql, /limit v_batch_size/u)
})

test('retention hardening prunes only its own old pg_cron history', () => {
  const sql = read('supabase/migrations/20261218061000_veyr_chat_generation_retention_hardening.sql')
  assert.match(sql, /delete from cron\.job_run_details/u)
  assert.match(sql, /jobname = 'veyr-chat-generation-retention'/u)
  assert.match(sql, /coalesce\(d\.end_time, d\.start_time\) < now\(\) - interval '7 days'/u)
})

test('retention hardening preserves canonical messages and active detached work', () => {
  const sql = read('supabase/migrations/20261218061000_veyr_chat_generation_retention_hardening.sql')
  assert.doesNotMatch(sql, /delete from public\.messages/u)
  assert.doesNotMatch(sql, /update public\.messages/u)
  assert.match(sql, /not in \('queued','running','retry'\)/u)
})

test('release allowlist carries the retention hardening migration', () => {
  const release = read('scripts/veyr-remote-release.sh')
  assert.match(release, /20261218061000_veyr_chat_generation_retention_hardening\.sql/u)
})
