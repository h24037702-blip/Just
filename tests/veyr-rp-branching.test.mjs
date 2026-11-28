import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('RP branching migration preserves linear rooms and adds branch-safe primitives', () => {
  const sql = read('supabase/migrations/20261128130000_veyr_rp_branching.sql')
  assert.match(sql, /add column if not exists parent_message_id uuid/u)
  assert.match(sql, /add column if not exists current_message_id uuid/u)
  assert.match(sql, /veyr_rp_branch_path/u)
  assert.match(sql, /veyr_append_rp_message/u)
  assert.match(sql, /veyr_switch_rp_sibling/u)
  assert.match(sql, /veyr_delete_rp_message/u)
  assert.match(sql, /veyr_rp_branch_compression_cache/u)
  assert.match(sql, /delete from public\.veyr_rp_branch_compression_cache/u)
})
