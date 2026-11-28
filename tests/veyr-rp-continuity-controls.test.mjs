import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('RP dashboard exposes room-local summary pause, manual save, summarize-now and canon controls', () => {
  const page = read('src/pages/RpRoomPage.tsx')
  const client = read('src/storage/rpContinuity.ts')
  assert.match(page, /连续摘要与正典状态/u)
  assert.match(page, /暂停自动摘要/u)
  assert.match(page, /立即总结到当前进度/u)
  assert.match(page, /保存手工摘要/u)
  assert.match(page, /RP 正典 \/ 当前状态/u)
  assert.match(page, /自定义摘要 Prompt/u)
  assert.match(page, /fetchRpSummaryStatus/u)
  assert.match(page, /saveRpSummaryText/u)
  assert.match(page, /summarizeRpNow/u)
  assert.match(client, /mode: 'rp_summary'/u)
  assert.match(client, /action,/u)
})

test('RP canon state is injected ahead of worldbook and never written to personal Memory', () => {
  const page = read('src/pages/RpRoomPage.tsx')
  const canon = page.indexOf('【RP 正典 / 当前状态】')
  const worldbook = page.indexOf('世界书：')
  assert.ok(canon > 0 && worldbook > canon)
  assert.match(page, /rp_canon_state/u)
  assert.doesNotMatch(page, /invokeMemoryExtraction[\s\S]*?rp_canon_state/u)
})

test('paused RP summary freezes cache while preserving every post-boundary message', () => {
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(edge, /rp_summary_paused === true/u)
  assert.match(edge, /const postBoundaryHistory = fullHistory\.slice\(cacheBoundaryIndex \+ 1\)/u)
  assert.match(edge, /formatHistoryMessagesForCompression\(compressionModule, postBoundaryHistory\)/u)
  assert.match(edge, /mode\?: 'context_inspector' \| 'vision_diagnostic' \| 'image_diagnostic' \| 'rp_summary' \| 'chat_summary'/u)
})

test('manual RP summary control reuses existing compression_cache and room prompt override', () => {
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(edge, /runRpSummaryControl/u)
  assert.match(edge, /action === 'save'/u)
  assert.match(edge, /action !== 'summarize'/u)
  assert.match(edge, /rp_summary_prompt/u)
  assert.match(edge, /upsertCompressionCache\(\s*'rp'/su)
  assert.match(edge, /rpPromptOverride\?\.trim\(\)/u)
})
