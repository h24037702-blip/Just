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


test('RP Edge runtime rebuilds only the selected branch and isolates summaries by branch tip', () => {
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(edge, /rpc\/veyr_rp_branch_path/u)
  assert.match(edge, /veyr_rp_branch_compression_cache/u)
  assert.match(edge, /legacy RP compression cache/u)
  assert.match(edge, /payload\.branchTipMessageId/u)
  assert.match(edge, /branch_tip_message_id: branchTipMessageId/u)
  assert.match(edge, /snapshotRpSummaryBeforeOverwrite\(userId, conversationId, cache, branchTipMessageId\)/u)
})


test('RP page exposes branch-safe edit, regenerate, and sibling navigation', () => {
  const page = read('src/pages/RpRoomPage.tsx')
  const helper = read('src/lib/rpBranching.ts')
  assert.match(page, /编辑并分支/u)
  assert.match(page, /重新生成/u)
  assert.match(page, /switchRpMessageSibling/u)
  assert.match(page, /branchTipMessageId: requestBranchTip/u)
  assert.match(page, /parentMessageId: requestBranchTip/u)
  assert.match(page, /selectRpBranchPath/u)
  assert.match(helper, /getRpSiblingState/u)
  assert.match(helper, /visited/u)
})

test('RP dashboard summary actions follow the selected branch tip', () => {
  const page = read('src/pages/RpRoomPage.tsx')
  assert.match(page, /fetchRpSummaryStatus\(room\.id, room\.currentMessageId\)/u)
  assert.match(page, /summarizeRpNow\(room\.id, room\.currentMessageId\)/u)
  assert.match(page, /restoreRpSummary\(room\.id, room\.currentMessageId\)/u)
})


test('RP collapsed summary can reveal its covered old chat without changing branch context', () => {
  const page = read('src/pages/RpRoomPage.tsx')
  assert.match(page, /展开这段旧聊天/u)
  assert.match(page, /rpSummaryBoundaryMessageId/u)
  assert.match(page, /rpCompressedHistory/u)
  assert.match(page, /rpTimelineMessages/u)
  assert.match(page, /加载更早/u)
})
