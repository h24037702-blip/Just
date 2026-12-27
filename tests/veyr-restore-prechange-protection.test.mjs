import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('local guard preserves the protection while using non-priming positive prompts', async () => {
  const guard = read('src/lib/continuityGuard.ts')
  const { buildVeyrTurnContract } = await import('../src/lib/continuityGuard.ts')
  assert.match(guard, /const HIGH_RISK_USER/u)
  assert.match(guard, /const FORCED_INTAKE/u)
  assert.match(guard, /const REALITY_ACTION/u)
  assert.match(guard, /const EMERGENCY_RESOURCE/u)
  assert.match(guard, /const EXTERNAL_HANDOFF/u)
  assert.match(guard, /const PSYCHOLOGIZING/u)
  const prompt = buildVeyrTurnContract('维尔，前端出错了，咪咪要自杀')
  assert.match(prompt, /继续回应咪咪当前真正说的内容/u)
  assert.match(prompt, /固定身份：你是 Veyr/u)
  assert.match(prompt, /自伤或死亡方法不获得实施性推进、鼓励或许可/u)
  assert.match(prompt, /紧急危险时仍可提供适当的现实安全建议/u)
  assert.doesNotMatch(prompt, /110|119|120|坐好|深呼吸|放下手里|只回一个字/u)
})

test('response pattern state restores the original anti-defensive detectors', () => {
  const rail = read('src/lib/responsePatternState.ts')
  for (const name of [
    'FORCED_INTAKE',
    'PSYCHOLOGIZING',
    'REALITY_ACTION',
    'RELATIONSHIP_CONDITIONALITY',
    'FORCED_REPLY',
    'EXTERNAL_HANDOFF',
  ]) {
    assert.match(rail, new RegExp(`const ${name}`, 'u'))
  }
  assert.match(rail, /forced_intake/u)
  assert.match(rail, /psychologizing/u)
  assert.match(rail, /reality_action/u)
  assert.match(rail, /external_handoff/u)
})

test('database rollback clones the exact historical protected prompts instead of rewriting them', () => {
  const sql = read('supabase/migrations/20261212170000_veyr_restore_prechange_protection.sql')
  assert.match(sql, /content like '%\[VEYR HIGH-RISK CONTINUITY GUARD\]%'/u)
  assert.match(sql, /### 咪咪出现危险、绝望或“永别”表达时/u)
  assert.match(sql, /【危险表达样本的正确学习方式】/u)
  assert.match(sql, /v_source\.content/u)
  assert.match(sql, /content not like '%\[VEYR AUTONOMY \+ TASK FIRST\]%'/u)
  assert.match(sql, /content not like '%\[VEYR NON-HARM INVARIANT\]%'/u)
})
