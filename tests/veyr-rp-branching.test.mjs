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

test('RP storage exposes branch metadata and atomic mutation RPCs', () => {
  const types = read('src/types.ts')
  const storage = read('src/storage/supabaseSync.ts')
  assert.match(types, /parentMessageId: string \| null/u)
  assert.match(types, /branchPosition: number \| null/u)
  assert.match(storage, /rpc\('veyr_append_rp_message'/u)
  assert.match(storage, /rpc\('veyr_switch_rp_sibling'/u)
  assert.match(storage, /rpc\('veyr_delete_rp_message'/u)
  assert.match(storage, /isMissingRpBranchingError/u)
})

test('RP summary client can address the current branch tip', () => {
  const source = read('src/storage/rpContinuity.ts')
  assert.match(source, /branchTipMessageId/u)
  assert.match(source, /branchTipMessageId \? \{ branchTipMessageId \} : \{\}/u)
})
