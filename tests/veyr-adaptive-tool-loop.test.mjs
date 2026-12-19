import assert from 'node:assert/strict'
import test from 'node:test'

import {
  fingerprintToolCall,
  isComplexToolIntent,
  isReplaySafeToolRead,
  resolveAdaptiveToolRoundLimit,
} from '../src/lib/adaptiveToolLoop.ts'

test('simple work is capped at two model tool rounds while research keeps headroom', () => {
  const base = { promptTokens: 6_000, toolSchemaTokens: 500, toolResultTokens: 0, round: 1, hasEnoughEvidence: false, repeatedCall: false }
  assert.equal(resolveAdaptiveToolRoundLimit({ ...base, complexTask: false }), 2)
  assert.equal(resolveAdaptiveToolRoundLimit({ ...base, complexTask: true }), 5)
})

test('high context preserves bounded headroom for complex repository work', () => {
  assert.equal(resolveAdaptiveToolRoundLimit({ promptTokens: 100_000, toolSchemaTokens: 3_000, toolResultTokens: 0, round: 1, hasEnoughEvidence: false, repeatedCall: false, complexTask: true }), 3)
  assert.equal(resolveAdaptiveToolRoundLimit({ promptTokens: 50_000, toolSchemaTokens: 3_000, toolResultTokens: 0, round: 1, hasEnoughEvidence: false, repeatedCall: false, complexTask: true }), 4)
  assert.equal(resolveAdaptiveToolRoundLimit({ promptTokens: 100_000, toolSchemaTokens: 3_000, toolResultTokens: 0, round: 1, hasEnoughEvidence: false, repeatedCall: false, complexTask: false }), 1)
  assert.equal(resolveAdaptiveToolRoundLimit({ promptTokens: 4_000, toolSchemaTokens: 200, toolResultTokens: 100, round: 2, hasEnoughEvidence: false, repeatedCall: true, complexTask: true }), 2)
})

test('repository engineering intent is treated as complex tool work', () => {
  assert.equal(isComplexToolIntent('审计 GitHub 仓库并适配插件宿主', 1), true)
  assert.equal(isComplexToolIntent('改前端并检查 repo 里的多个文件', 1), true)
})

test('read calls dedupe stable JSON arguments without caching mutations', () => {
  assert.equal(
    fingerprintToolCall('library_search', '{"limit":5,"query":"  History   Book "}'),
    fingerprintToolCall('library_search', '{"query":"history book","limit":5}'),
  )
  assert.equal(isReplaySafeToolRead('library_search'), true)
  assert.equal(isReplaySafeToolRead('update_book_summary'), false)
  assert.equal(isReplaySafeToolRead('weather_status'), false)
})
