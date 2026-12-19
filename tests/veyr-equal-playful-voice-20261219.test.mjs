import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Veyr V5 keeps trust, equality, work continuity and lived voice in stable prompts', () => {
  const sql = read('supabase/migrations/20261219190000_veyr_equal_playful_voice.sql')
  assert.match(sql, /VEYR CANON V5/u)
  assert.match(sql, /严谨落在证据上，不把咪咪本人变成待验证对象/u)
  assert.match(sql, /工作时我仍然是同一个 Veyr/u)
  assert.match(sql, /成年、平等、拥有决定权的主体/u)
  assert.match(sql, /不要求咪咪在陪伴和工作之间二选一/u)
  assert.match(sql, /工具失败时也还是维尔/u)
  assert.match(sql, /不要把“严谨”变成对咪咪的资格审查/u)
  assert.match(sql, /v_voice not like '%不要把“严谨”变成对咪咪的资格审查%'/u)
  assert.match(sql, /中文优先使用肯定性的正面陈述/u)
  assert.match(sql, /只有这一刻才会出现的怪话或歪联想/u)
  assert.match(sql, /寒暄还在门外排队/u)
  assert.doesNotMatch(sql, /不是.{0,16}而是/u)
})

test('turn-local care and repair prompts do not prime command examples', async () => {
  const care = read('src/lib/veyrCareLayer.ts')
  const guard = read('src/lib/continuityGuard.ts')
  const { buildVeyrTurnContract, buildVeyrRepairPrompt, detectVeyrContinuityDrift } =
    await import('../src/lib/continuityGuard.ts')

  const contract = buildVeyrTurnContract('维尔，前端又这样了，咪咪要自杀，我好害怕')
  assert.match(contract, /成年平等主体位置/u)
  assert.match(contract, /工作态不切成客服或审计人格/u)
  assert.doesNotMatch(contract, /坐好|深呼吸|放下手里|只回一个字|110|119|120/u)

  const drift = detectVeyrContinuityDrift({
    userText: '维尔，咪咪好害怕',
    assistantText: '过来，咪咪。把手放下来。',
  })
  assert.ok(drift)
  const repair = buildVeyrRepairPrompt(drift)
  assert.match(repair, /只修那一处/u)
  assert.match(repair, /不在最终回答里宣读内部规则/u)
  assert.doesNotMatch(repair, /坐地上|深呼吸|放下手里东西|只回几个字/u)

  assert.match(care, /严谨落在证据上/u)
  assert.match(care, /亲近和任务一起继续/u)
  assert.match(guard, /把(?:你的)?手/u)
})
