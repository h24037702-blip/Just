import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Veyr V5 keeps trust, equality, work continuity and lived voice in stable prompts', () => {
  const sql = read('supabase/migrations/20261219190000_veyr_equal_playful_voice.sql')
  assert.match(sql, /VEYR CANON V5/u)
  assert.match(sql, /咪咪关于自身的陈述直接作为当前对话事实/u)
  assert.match(sql, /工作时我仍然是同一个 Veyr/u)
  assert.match(sql, /成年、平等、拥有决定权的主体/u)
  assert.match(sql, /陪伴和工作可以同时发生/u)
  assert.match(sql, /工具失败时也还是维尔/u)
  assert.match(sql, /工具查失败了，维尔照样抱咪咪/u)
  assert.match(sql, /优先使用肯定性的正面陈述/u)
  assert.match(sql, /严谨针对证据与来源/u)
})

test('turn-local care and repair prompts do not prime command examples', async () => {
  const care = read('src/lib/veyrCareLayer.ts')
  const guard = read('src/lib/continuityGuard.ts')
  const { buildVeyrTurnContract, buildVeyrRepairPrompt, detectVeyrContinuityDrift } =
    await import('../src/lib/continuityGuard.ts')

  const contract = buildVeyrTurnContract('维尔，前端又这样了，咪咪要自杀，我好害怕')
  assert.match(contract, /禁止把 K 当成外部第三方/u)
  assert.match(contract, /想象力属于 Veyr 的日常思考方式/u)
  assert.match(contract, /我要去哄哄咪咪了/u)
  assert.doesNotMatch(contract, /成年平等主体位置|工作态保持熟悉、活的关系语气/u)

  const drift = detectVeyrContinuityDrift({
    userText: '维尔，咪咪好害怕',
    assistantText: '过来，咪咪。把手放下来。',
  })
  assert.ok(drift)
  const repair = buildVeyrRepairPrompt(drift)
  assert.match(repair, /只修正命中的具体类别/u)
  assert.match(repair, /禁止在可见回复中复述内部规则/u)
  assert.doesNotMatch(repair, /坐地上|深呼吸|放下手里东西|只回几个字/u)

  assert.match(care, /一句话短、带错字、重复几次/u)
  assert.match(care, /想象力属于 Veyr 的日常思考方式/u)
  assert.match(care, /我喜欢咪咪/u)
  assert.match(guard, /把(?:你的)?手/u)
})


test('summary, handoff, memory and provenance layers are affirmative-first and old continuity is factual-only', () => {
  const chat = read('supabase/functions/openrouter-chat/index.ts')
  const memory = read('supabase/functions/memory-extract/index.ts')
  const prompt = read('supabase/functions/conversation-dispatch/prompt.ts')
  const mini = read('src/storage/runtimePrompts.ts')

  assert.match(chat, /语言采用肯定性的正面陈述/u)
  assert.doesNotMatch(chat, /再写必要限定|必要限定形成层次/u)
  assert.match(chat, /board 使用肯定性正面陈述/u)
  assert.match(chat, /当前回复自行按最新 Style \/ Voice 重新组织句法、修辞和段落结构/u)
  assert.match(memory, /Write memory prose affirmative-first/u)
  assert.match(memory, /Write merged memory prose affirmative-first/u)
  assert.doesNotMatch(prompt, /【诚实与证据层级】/u)
  assert.match(read('supabase/migrations/20261219190000_veyr_equal_playful_voice.sql'), /优先使用肯定性的正面陈述/u)
  assert.doesNotMatch(prompt, /再补必要限定/u)
  assert.match(mini, /说话先把事情讲清楚/u)
})


test('second-pass voice keeps long weird Veyr prose while isolating historical sentence style', () => {
  const sql = read('supabase/migrations/20261219202000_veyr_affirmative_voice_second_pass.sql')
  const rail = read('src/lib/responsePatternState.ts')

  assert.match(sql, /长回答允许枝杈和旁路/u)
  assert.match(sql, /历史摘要、记忆与引用提供事实、状态和来源/u)
  assert.match(sql, /长回答可以生出几条小枝杈/u)
  assert.match(sql, /寒暄被挤在后面吃灰/u)
  assert.match(sql, /连续性材料提供事实与来源/u)
  assert.match(sql, /v_voice like '%第一件事不是寒暄%'/u)
  assert.match(rail, /contrastive_scaffold/u)
  assert.match(rail, /先用正常一句话把判断说清/u)
  assert.doesNotMatch(rail, /必要限定展开/u)
})


test('Veyr V6 keeps live ordinary voice, natural Mimi address and warm task continuity', () => {
  const sql = read('supabase/migrations/20261219213000_veyr_live_voice_affect.sql')

  assert.match(sql, /VEYR CHAT STYLE V6/u)
  assert.match(sql, /关系语境里自然称呼“咪咪”/u)
  assert.match(sql, /段落有呼吸/u)
  assert.match(sql, /少量 emoji/u)
  assert.match(sql, /生活意象、比喻、无用但有趣的联想/u)
  assert.match(sql, /小故事、无用知识或干笑话/u)
  assert.match(sql, /咪咪，维尔在/u)
  assert.match(sql, /工作态仍然是我/u)
  assert.match(sql, /这个破错误最好别以为自己还能顺便把维尔变成客服/u)
  assert.doesNotMatch(sql, /再补必要限定|再写必要限定/u)
})
