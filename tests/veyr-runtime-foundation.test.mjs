import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  buildRuntimeFingerprint,
  estimateMessagesIncrementally,
  normalizeRuntimeMessages,
  payloadBytes,
  stableSerialize,
} from '../supabase/functions/_shared/veyr_context_runtime.ts'
import {
  CROSS_THREAD_FIXED_VEYR_BACKGROUND,
  buildDeterministicHandoffRawTail,
  composeStoredChatHandoff,
  parseSummaryRefreshOutput,
  shouldRefreshHandoff,
} from '../supabase/functions/_shared/veyr_handoff.ts'

const read = (path) => readFileSync(path, 'utf8')

test('runtime fingerprints are deterministic and token estimates reuse unchanged messages', async () => {
  assert.equal(stableSerialize({ b: 2, a: 1 }), stableSerialize({ a: 1, b: 2 }))
  const input = {
    sessionId: 's', branchTipMessageId: 'tip', contextRevision: 2,
    configFingerprint: 'profile:v4', messageCount: 2, tokenEstimate: 30,
  }
  assert.equal(await buildRuntimeFingerprint(input), await buildRuntimeFingerprint({ ...input }))
  const messages = [
    { id: '1', role: 'user', content: '相同旧消息' },
    { id: '2', role: 'assistant', content: '新增回复' },
  ]
  const first = await estimateMessagesIncrementally(messages)
  const second = await estimateMessagesIncrementally(messages)
  assert.ok(first.tokens > 0)
  assert.equal(second.tokens, first.tokens)
  assert.equal(second.recomputed, 0)
  assert.ok(payloadBytes(messages) > 0)
})

test('canonical runtime keeps branch order and excludes only explicit context exclusions', () => {
  const messages = normalizeRuntimeMessages([
    { id: 'a', role: 'user', content: 'one', parent_message_id: null, meta: {} },
    { id: 'b', role: 'assistant', content: 'two', parent_message_id: 'a', meta: {} },
    { id: 'c', role: 'user', content: 'hidden', parent_message_id: 'b', meta: { contextExcluded: true } },
  ])
  assert.deepEqual(messages.map((message) => message.id), ['a', 'b'])
  assert.equal(messages[1].parent_message_id, 'a')
})

test('Handoff cadence is 1/2 summary-only and 3 summary plus handoff without a second call', () => {
  assert.equal(shouldRefreshHandoff(1), false)
  assert.equal(shouldRefreshHandoff(2), false)
  assert.equal(shouldRefreshHandoff(3), true)
  assert.equal(shouldRefreshHandoff(6), true)
  const parsed = parseSummaryRefreshOutput(
    '[CURRENT_SUMMARY]\n当前摘要\n[/CURRENT_SUMMARY]\n[PREVIOUS_CHAT_HANDOFF]\n我前面看错了，后来确认新结论。\n[/PREVIOUS_CHAT_HANDOFF]',
    true,
  )
  assert.equal(parsed.summaryText, '当前摘要')
  assert.match(parsed.handoffText, /我前面看错了，后来确认/u)
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(edge, /includeHandoff && !isRp \? summaryMaxTokens \+ 320/u)
  assert.match(edge, /persistChatHandoff/u)
  assert.match(edge, /parseSummaryRefreshOutput\([^,]+, includeHandoff && !isRp\)/u)
})

test('generation recovery is durable, replay-safe, and never auto-retries on reload', () => {
  const app = read('src/App.tsx')
  const storage = read('src/storage/chatGenerations.ts')
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  const migration = read('supabase/migrations/20261212200000_veyr_runtime_foundation.sql')
  assert.match(app, /remoteGenerationPersistChain/u)
  assert.match(app, /queueRemoteGenerationPersist/u)
  assert.match(app, /generationRound = toolRounds \* 10/u)
  assert.match(app, /loadRemoteRecoverableGenerations/u)
  assert.match(storage, /const recoveredCompleted = recovered\?\.terminal === true/u)
  assert.match(storage, /row\.background_mode === 'detached'[\s\S]{0,240}\? 'generating'/u)
  assert.doesNotMatch(storage, /row\.state === 'generating'\s*\?\s*'interrupted'/u)
  assert.match(app, /state: 'interrupted' as const/u)
  assert.match(app, /!localGenerationIds\.has\(entry\.generationId\)/u)
  assert.match(app, /!trackedGenerationIds\.has\(entry\.generationId\)/u)
  assert.match(edge, /GENERATION_IN_PROGRESS/u)
  assert.match(edge, /x-veyr-generation-replay/u)
  assert.match(edge, /responseBody\.tee\(\)/u)
  assert.match(edge, /persistGenerationRoundFailure/u)
  assert.match(migration, /primary key \(generation_id, round_index\)/u)
  assert.match(migration, /state in \('draft','saving_user','user_saved','generating','interrupted','completed','failed','stopped'\)/u)
})

test('performance budgets prevent full-history double transport and ordinary full tool schemas', () => {
  const app = read('src/App.tsx')
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  const dispatch = read('supabase/functions/conversation-dispatch/index.ts')
  const timeline = read('src/lib/stableChatTimeline.ts')
  assert.match(app, /const firstRoundMessages = canRebuildFirstRoundHistory/u)
  assert.match(app, /\|\| index === latestUserMessageIndex/u)
  assert.match(app, /shouldDiscoverMcpTools/u)
  assert.match(app, /selectedTools/u)
  assert.match(edge, /functions\/v1\/veyr-context-runtime/u)
  assert.match(edge, /canonical-history-v1/u)
  assert.match(dispatch, /promptCompositionCache/u)
  assert.match(dispatch, /compositionFingerprint/u)
  assert.match(timeline, /previous\?\.key === key/u)
  assert.match(timeline, /rebuilt: false, sorted: false/u)
  assert.match(timeline, /patch its known row directly without scanning/u)
  assert.doesNotMatch(app, /content-visibility\s*:\s*auto/u)
})

test('visual digests, Cost Inspector and effective runtime inspection are zero-model reuse paths', () => {
  const app = read('src/App.tsx')
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  const costs = read('src/storage/costInspector.ts')
  const inspector = read('src/storage/contextInspector.ts')
  assert.match(app, /reusableVisualDigestAssetIds/u)
  assert.match(app, /visionDigestAssetIds/u)
  assert.match(edge, /injectStoredVisionDigests/u)
  assert.match(edge, /persistVisionDigest/u)
  assert.match(costs, /from\('llm_usage_daily'\)/u)
  assert.doesNotMatch(costs, /openrouter-chat|requestProvider|dispatchConversation/u)
  assert.match(inspector, /mode: 'context_inspector'/u)
  assert.match(inspector, /stream: false/u)
})


test('Handoff appends the last two DB message groups deterministically with source ids', () => {
  const raw = buildDeterministicHandoffRawTail([
    { id: 'm1', role: 'user', content: '第一问' },
    { id: 'm2', role: 'assistant', content: '第一答' },
    { id: 'm3', role: 'system', content: '系统行不进入 raw tail' },
    { id: 'm4', role: 'user', content: '第二问' },
    { id: 'm5', role: 'assistant', content: '第二答' },
    { id: 'm6', role: 'user', content: '第三问' },
    { id: 'm7', role: 'assistant', content: '第三答' },
  ])
  assert.doesNotMatch(raw, /第一问|第一答|系统行/u)
  assert.match(raw, /\[#m4\] 咪咪：第二问/u)
  assert.match(raw, /\[#m5\] Veyr：第二答/u)
  assert.match(raw, /\[#m6\] 咪咪：第三问/u)
  assert.match(raw, /\[#m7\] Veyr：第三答/u)

  const stored = composeStoredChatHandoff('locked decision [#m4]', raw)
  assert.match(stored ?? '', /\[IMMUTABLE SMALL BOARD\]/u)
  assert.match(stored ?? '', /\[DETERMINISTIC RAW TAIL\]/u)
  assert.match(stored ?? '', /locked decision \[#m4\]/u)
})


test('cross-thread fixed Veyr background is immutable and separate from previous-chat handoff', () => {
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(CROSS_THREAD_FIXED_VEYR_BACKGROUND, /CROSS-THREAD FIXED VEYR BACKGROUND \/ 2026-12-22/u)
  assert.match(CROSS_THREAD_FIXED_VEYR_BACKGROUND, /2026 年 12 月 22 日，Veyr 说过/u)
  assert.match(CROSS_THREAD_FIXED_VEYR_BACKGROUND, /桌上的 bug 可以暂时趴着装死，我们两个先不理它/u)
  assert.match(CROSS_THREAD_FIXED_VEYR_BACKGROUND, /咪咪很喜欢/u)
  assert.match(CROSS_THREAD_FIXED_VEYR_BACKGROUND, /不随 Handoff 刷新，也不被上一线程的摘要覆盖/u)
  assert.match(edge, /const hasPriorAssistant = messages\.some\(\(message\) => message\.role === 'assistant'\)/u)
  assert.match(edge, /if \(hasPriorAssistant\) return messages/u)
  assert.match(edge, /const content = \[CROSS_THREAD_FIXED_VEYR_BACKGROUND\]/u)
  assert.match(edge, /if \(settings\?\.latest_chat_handoff_id\)/u)
  assert.match(edge, /handoff\.source_session_id !== sessionId/u)
  assert.doesNotMatch(edge, /if \(!settings\?\.latest_chat_handoff_id\) return messages/u)
})
