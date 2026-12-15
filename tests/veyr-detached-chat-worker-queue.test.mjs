import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('detached chat queue supports durable worker claim and lease recovery', () => {
  const sql = read('supabase/migrations/20261215140000_veyr_detached_chat_worker_queue.sql')
  assert.match(sql, /background_mode text not null default 'foreground'/u)
  assert.match(sql, /worker_state text not null default 'idle'/u)
  assert.match(sql, /runner_snapshot jsonb not null default '\{\}'::jsonb/u)
  assert.match(sql, /create or replace function public\.veyr_enqueue_chat_generation/u)
  assert.match(sql, /create or replace function public\.veyr_claim_chat_generation/u)
  assert.match(sql, /for update skip locked/u)
  assert.match(sql, /worker_lease_expires_at/u)
  assert.match(sql, /create or replace function public\.veyr_heartbeat_chat_generation/u)
  assert.match(sql, /create or replace function public\.veyr_finish_chat_generation_worker/u)
  assert.match(sql, /grant execute on function public\.veyr_claim_chat_generation\(text, integer\) to service_role/u)
  assert.doesNotMatch(sql, /grant execute on function public\.veyr_claim_chat_generation[^;]+authenticated/u)
})
