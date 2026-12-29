import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import {
  readProtectionMark, readProtectedSnapshots, heldPrefix, planOrdinarySummary,
  resolveSummaryThresholds, shouldRefreshChatSummary, selectProtectedForCompression,
  acceptProtectedSummaries,
} from '../supabase/functions/_shared/chat_summary_protection.ts'

const row = (id, length, active, key = id) => ({
  id, role: 'user', content: 'x'.repeat(length),
  ...(active === undefined ? {} : { protection: { key, active } }),
})
const est = (value) => value.length

test('thresholds respect the user setting and hard input reserve, never hardcode ordinary 0.8', () => {
  assert.deepEqual(resolveSummaryThresholds(100000, 100000, 0.65), { ordinary: 65000, important: 90000 })
  assert.deepEqual(resolveSummaryThresholds(100000, 100000, 0.8), { ordinary: 80000, important: 90000 })
  assert.deepEqual(resolveSummaryThresholds(100000, 100000, 0.95), { ordinary: 95000, important: 95000 })
  assert.deepEqual(resolveSummaryThresholds(32000, 18976, 0.8), { ordinary: 18976, important: 18976 })
})

test('existing summary follows its configured cadence independently of initial capacity threshold', () => {
  const base = { ordinaryLimit: 80000, hardInput: 95000, paused: false, existingSummary: true,
    newEligibleCount: 32, refreshInterval: 16 }
  assert.equal(shouldRefreshChatSummary({ ...base, activeTokens: 25000 }), true)
  assert.equal(shouldRefreshChatSummary({ ...base, activeTokens: 25000, existingSummary: false }), false)
  assert.equal(shouldRefreshChatSummary({ ...base, activeTokens: 81000 }), true)
  assert.equal(shouldRefreshChatSummary({ ...base, activeTokens: 81000, newEligibleCount: 1 }), false)
  assert.equal(shouldRefreshChatSummary({ ...base, activeTokens: 96000, newEligibleCount: 1 }), true)
  assert.equal(shouldRefreshChatSummary({ ...base, activeTokens: 96000, refreshInterval: 0 }), false)
  assert.equal(shouldRefreshChatSummary({ ...base, activeTokens: 96000, paused: true }), false)
})

test('important messages remain complete across ordinary summaries and stay unique in their own branch', () => {
  const rows = [row('a', 12000, true), row('b', 2000), row('c', 400), row('d', 1000, true)]
  const p = planOrdinarySummary(rows, -1, 2, {})
  assert.deepEqual(p.ordinary.map(x => x.id), ['b', 'c'])
  assert.equal(heldPrefix(rows, 2, p.next)[0].content, rows[0].content)
  assert.deepEqual(heldPrefix(rows, 2, { stranger: { key: 'stranger', state: 'compressed', content: 'unrelated' } }).map(x => x.id), ['a'])
  assert.deepEqual(heldPrefix(rows, 2, p.next, new Set(['a'])), [])
  assert.deepEqual(heldPrefix(rows, 0, p.next).map(x => x.id), ['a'])
})

test('ordinary compression budget is considered before selecting older protected sources', () => {
  const rows = [row('old', 20000, true), row('later', 30000, true), row('recent', 20000, true)]
  const base = { rows, boundary: 1, snapshots: {}, quotedIds: new Set(), importantLimit: 90000,
    target: 80000, estimate: est }
  assert.equal(selectProtectedForCompression({ ...base, projected: 89000 }).selected.length, 0)
  const selected = selectProtectedForCompression({ ...base, projected: 93000 })
  assert.deepEqual(selected.selected.map(x => x.row.id), ['old'])
  assert.equal(selected.projected, 80000)
  assert.ok(selected.selected[0].budget > 128)
  assert.deepEqual(selectProtectedForCompression({ ...base, projected: 93000, quotedIds: new Set(['old']) }).selected.map(x => x.row.id), ['later'])
})

test('compressed snapshots remain held, re-mark restores raw, cancellation merges only on successful next summary', () => {
  const original = row('a', 12000, true, 'mark-1')
  const old = { a: { key: 'mark-1', state: 'compressed', content: 'stored detail' } }
  assert.equal(heldPrefix([original], 0, old)[0].content, 'stored detail')
  const cancelled = { ...original, protection: { key: 'mark-1', active: false } }
  assert.equal(heldPrefix([cancelled], 0, old)[0].content, 'stored detail')
  const planned = planOrdinarySummary([cancelled], 0, 0, old)
  assert.equal(planned.ordinary[0].content, 'stored detail')
  assert.equal(heldPrefix([cancelled], 0, planned.next).length, 0)
  assert.equal(heldPrefix([cancelled], 0, old).length, 1) // failed refresh retains previous state
  assert.equal(planOrdinarySummary([cancelled], 0, 0, planned.next).ordinary.length, 0)
  assert.equal(heldPrefix([row('a', 12000, true, 'mark-2')], 0, planned.next)[0].content.length, 12000)
})

test('single response must contain every selected source exactly once, with independent output blocks', () => {
  const selected = [{ row: row('a', 12000, true), key: 'a', budget: 200 }]
  const result = acceptProtectedSummaries('普通摘要\n[PROTECTED_SUMMARY a]重要内容[/PROTECTED_SUMMARY]', selected, est)
  assert.equal(result.ordinary, '普通摘要')
  assert.equal(result.snapshots.a.content, '重要内容')
  assert.throws(() => acceptProtectedSummaries('普通摘要', selected, est))
  assert.throws(() => acceptProtectedSummaries('[PROTECTED_SUMMARY a]x[/PROTECTED_SUMMARY][PROTECTED_SUMMARY a]y[/PROTECTED_SUMMARY]', selected, est))
  assert.throws(() => acceptProtectedSummaries('[PROTECTED_SUMMARY a]' + 'x'.repeat(500) + '[/PROTECTED_SUMMARY]', selected, est))
})

test('protected state metadata rejects malformed values', () => {
  assert.deepEqual(readProtectionMark({ summaryProtection: { key: 'x', active: false } }), { key: 'x', active: false })
  assert.equal(readProtectionMark({ summaryProtection: { key: 'x', active: 'false' } }), undefined)
  assert.equal(Object.keys(readProtectedSnapshots({ a: { key: 'x', state: 'compressed', content: '' } })).length, 0)
})

test('actual Chat path invokes the shared summary routine only once and uses its same planner for inspection', () => {
  const edge = readFileSync(new URL('../supabase/functions/openrouter-chat/index.ts', import.meta.url), 'utf8')
  const run = edge.slice(edge.indexOf('const runPlannedChatCompression ='), edge.indexOf('const maybeCompressRuntimeContext ='))
  assert.equal((run.match(/await summarizeCompressedWindow\(/g) || []).length, 1)
  assert.match(run, /protectedSnapshots: next/)
  assert.match(run, /previousProtectedSnapshots: plan.snapshots/)
  assert.match(run, /return unchanged\(detail\)/)
  assert.match(edge, /const plan = resolveChatCompressionPlan\(\{ payload, systemMessages, fullHistory, cache/)
  assert.match(edge, /咪咪是男性/)
})
