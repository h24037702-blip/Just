import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const sync = readFileSync(new URL('../src/storage/supabaseSync.ts', import.meta.url), 'utf8')

test('RP message queries never request normal-chat branch columns', () => {
  const rpBlocks = [...sync.matchAll(/\.from\('rp_messages'\)[\s\S]{0,900}?(?=\.from\(|export |$)/g)].map((m) => m[0])
  assert.ok(rpBlocks.length >= 2)
  for (const block of rpBlocks) {
    assert.doesNotMatch(block, /parent_message_id|branch_position|external_message_id|external_parent_message_id|import_source/)
  }
})

test('normal chat messages keep branch columns', () => {
  assert.match(sync, /\.from\('messages'\)[\s\S]{0,300}?parent_message_id/)
  assert.match(sync, /\.from\('messages'\)[\s\S]{0,300}?branch_position/)
})
