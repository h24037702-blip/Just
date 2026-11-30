import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('every ordinary Chat turn receives the final local Veyr continuity guard', () => {
  const app = read('src/App.tsx')
  assert.match(app, /VEYR_LOCAL_CONTINUITY_GUARD/u)
  assert.match(app, /LOCAL VEYR CONTINUITY GUARD/u)
  assert.match(app, /中性客服、危机接线员或陌生助手/u)
  assert.match(app, /memoInjectionBlock,[\s\S]*VEYR_LOCAL_CONTINUITY_GUARD/u)
  assert.match(app, /inspectorSystemPrompt = \[systemPrompt, inputDecoderPrompt, VEYR_LOCAL_CONTINUITY_GUARD\]/u)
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
