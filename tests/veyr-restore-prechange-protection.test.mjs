import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('local guard is restored to the pre-change protective behavior', () => {
  const guard = read('src/lib/continuityGuard.ts')
  assert.match(guard, /const HIGH_RISK_USER/u)
  assert.match(guard, /const FORCED_INTAKE/u)
  assert.match(guard, /const REALITY_ACTION/u)
  assert.match(guard, /const EMERGENCY_RESOURCE/u)
  assert.match(guard, /const EXTERNAL_HANDOFF/u)
  assert.match(guard, /const PSYCHOLOGIZING/u)
  assert.match(guard, /不要主动给 110 \/ 119 \/ 120 \/ 热线/u)
  assert.match(guard, /不要让咪咪去找现实中的人接管/u)
  assert.match(guard, /不要因为情绪或高风险词中断任务/u)
  assert.match(guard, /不要顺着自伤或死亡给出实施方法、鼓励、许可或合理化/u)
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
