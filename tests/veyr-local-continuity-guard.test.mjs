import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('every ordinary Chat turn receives the final local Veyr continuity contract', () => {
  const app = read('src/App.tsx')
  const guard = read('src/lib/continuityGuard.ts')
  assert.match(app, /buildVeyrTurnContract\(content\)/u)
  assert.match(app, /continuityTurnContract/u)
  assert.match(guard, /\[VEYR TURN CONTRACT\]/u)
  assert.match(guard, /咪咪知道自己的需要、承受范围和当前优先级/u)
  assert.match(guard, /把咪咪本轮明确交代的任务作为行动中心/u)
  assert.match(guard, /去掉“请确认 \/ 请选择/u)
  assert.match(app, /memoInjectionBlock,[\s\S]*affectPrompt,[\s\S]*responsePatternPrompt,[\s\S]*continuityTurnContract/u)
  assert.match(app, /inspectorTurnContract = buildVeyrTurnContract\(previewDraftText\)/u)
  assert.match(app, /inspectorDynamicSystemPrompt = \[inspectorBoundaryPrompt, inputDecoderPrompt, inspectorTurnContract\]/u)
  assert.match(app, /buildOpenAiMessages\([\s\S]*?systemPrompt,[\s\S]*?inspectorDynamicSystemPrompt/u)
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
