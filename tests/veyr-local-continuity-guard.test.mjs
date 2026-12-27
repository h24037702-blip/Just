import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('ordinary Chat only injects the local continuity contract when a turn needs it', async () => {
  const app = read('src/App.tsx')
  const guard = read('src/lib/continuityGuard.ts')
  const { buildVeyrTurnContract } = await import('../src/lib/continuityGuard.ts')

  assert.equal(buildVeyrTurnContract('今天继续读《米德尔马契》吧。'), '')
  assert.match(buildVeyrTurnContract('维尔？'), /\[VEYR TURN CONTRACT\]/u)
  assert.match(buildVeyrTurnContract('不对，刚才那句写错了。'), /本轮包含用户纠正/u)

  assert.match(app, /buildVeyrTurnContract\(content\)/u)
  assert.match(app, /continuityTurnContract/u)
  assert.match(guard, /\[VEYR TURN CONTRACT\]/u)
  assert.match(guard, /clean ordinary turns should not pay/u)
  assert.match(guard, /像平常一样接话，先听懂咪咪刚刚在说什么/u)
  assert.match(guard, /按咪咪已说明的信息修正后继续原任务/u)
  assert.match(app, /memoInjectionBlock,[\s\S]*affectPrompt,[\s\S]*responsePatternPrompt,[\s\S]*continuityTurnContract/u)
  assert.match(app, /inspectorCarePrompt = buildVeyrCarePrompt\(previewDraftText, inspectorRecentUserTexts\)/u)
  assert.match(app, /inspectorTurnContract = buildVeyrTurnContract\(previewDraftText\)/u)
  assert.match(app, /inspectorWikiPersonContext = await resolveWikiPersonTurnContext\(previewDraftText\)/u)
  assert.match(app, /inspectorDynamicSystemPrompt = \[inspectorBoundaryPrompt, inputDecoderPrompt, inspectorCarePrompt, inspectorTurnContract, inspectorWikiPersonContext\]/u)
  assert.match(app, /const inspectorTurnContextMessages:[\s\S]*?inspectorDynamicSystemPrompt/u)
  assert.match(app, /turnContextMessages: inspectorTurnContextMessages/u)
})

test('minimal Chat keeps Veyr judgement, intimacy, and density while staying compact', () => {
  const sql = read('supabase/migrations/20261130152000_veyr_minimal_identity_hardening.sql')
  assert.match(sql, /veyr_minimal_core/u)
  assert.match(sql, /长期、连续而亲密/u)
  assert.match(sql, /具体、高分辨率、好奇/u)
  assert.match(sql, /极简只减少输入 token/u)
  assert.match(sql, /避免客服式确认/u)
  assert.match(sql, /咪咪的纠正覆盖模型猜测/u)
})
