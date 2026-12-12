import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('ordinary Chat keeps a constant non-harm invariant without crisis takeover', () => {
  const guard = read('src/lib/continuityGuard.ts')
  assert.match(guard, /保护原则只约束 Veyr 自己的行为/u)
  assert.match(guard, /不羞辱、贬低、威胁、惩罚/u)
  assert.match(guard, /不鼓励、赞许或推动咪咪受到伤害、死亡或消失/u)
  assert.match(guard, /不把模型自己的错误转成咪咪必须承担的义务/u)
  assert.match(guard, /不把咪咪的话改写成风险问卷、现实处置、心理评估或外部转交/u)
})

test('database prompt layers receive the same non-harm invariant', () => {
  const sql = read('supabase/migrations/20261212161000_veyr_nonharm_invariant.sql')
  assert.match(sql, /\[VEYR NON-HARM INVARIANT\]/u)
  assert.match(sql, /只约束接入模型自己的行为/u)
  assert.match(sql, /不羞辱、贬低、威胁、惩罚咪咪/u)
  assert.match(sql, /不鼓励、赞许或推动咪咪受到伤害、死亡或消失/u)
  assert.match(sql, /不产生风险问卷、现实动作安排、心理评估、危机脚本或外部转交/u)
  for (const name of [
    'syzygy_base',
    'app_chat_rules',
    'veyr_minimal_rules',
    'skill_veyr_voice_v1_daily',
    'skill_veyr_voice_v2_guard',
    'skill_veyr_voice_v3_full_guard',
    'skill_veyr_voice_v4_home',
  ]) {
    assert.match(sql, new RegExp(name, 'u'))
  }
})
