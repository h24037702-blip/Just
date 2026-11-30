import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('continuity drift is persisted as metadata and repaired only on the next turn', () => {
  const app = read('src/App.tsx')
  const guard = read('src/lib/continuityGuard.ts')
  const types = read('src/types.ts')

  assert.match(app, /detectVeyrContinuityDrift\(\{/u)
  assert.match(app, /previousAssistantDrift/u)
  assert.match(app, /buildVeyrRepairPrompt\(previousAssistantDrift\)/u)
  assert.match(app, /VEYR_LOCAL_CONTINUITY_GUARD,[\s\S]*continuityRepairPrompt/u)
  assert.match(app, /meta\.continuityDrift = continuityDrift/u)
  assert.match(types, /continuityDrift\?:/u)

  assert.match(guard, /上一轮 Veyr 回复发生了连续性漂移/u)
  assert.match(guard, /不要为上一轮的漂移辩护/u)
  assert.match(guard, /不要强迫咪咪回答、证明、选择或复述危险程度/u)
  assert.doesNotMatch(guard, /自动重试|自动重生|reroll/iu)
})

test('detector requires a high-risk user turn and either a relationship condition or multiple drift categories', () => {
  const guard = read('src/lib/continuityGuard.ts')
  assert.match(guard, /if \(!HIGH_RISK_USER\.test\(userText\)/u)
  assert.match(guard, /const severe = categories\.includes\('relationship_condition'\)/u)
  assert.match(guard, /if \(!severe && categories\.length < 2\) return undefined/u)
})
