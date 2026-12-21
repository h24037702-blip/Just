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
  assert.match(app, /continuityRepairPrompt/u)
  assert.match(app, /meta\.continuityDrift = continuityDrift/u)
  assert.match(types, /continuityDrift\?:/u)
  assert.match(types, /'behavior_directive'/u)

  assert.match(guard, /内部便签/u)
  assert.match(guard, /只修那一处/u)
  assert.match(guard, /内部规则、保护机制和边界条款留在内部/u)
  assert.match(guard, /关系语气和任务一起继续/u)
  assert.doesNotMatch(guard, /自动重试|自动重生|reroll/iu)
})

test('behavior directives are a severe drift even outside a high-risk user turn', () => {
  const guard = read('src/lib/continuityGuard.ts')
  assert.match(guard, /const BEHAVIOR_DIRECTIVE/u)
  assert.match(guard, /现在\|接下来/u)
  assert.match(guard, /靠住\|靠好\|坐好/u)
  assert.match(guard, /把\(\?:你的\)\?手/u)
  assert.match(guard, /过来\|回来\|来这里/u)
  assert.match(guard, /一个字\|两个字\|三个字/u)
  assert.match(guard, /categories\.push\('behavior_directive'\)/u)
  assert.match(guard, /categories\.includes\('behavior_directive'\)/u)
})

test('explicitly requested step-by-step or command-style help remains allowed', () => {
  const guard = read('src/lib/continuityGuard.ts')
  assert.match(guard, /EXPLICIT_DIRECTIVE_REQUEST/u)
  assert.match(guard, /命令咪咪\|命令我/u)
  assert.match(guard, /一步一步/u)
  assert.match(guard, /给我\(\?:具体\)\?步骤/u)
  assert.match(guard, /!EXPLICIT_DIRECTIVE_REQUEST\.test\(userText\)/u)
})

test('turn contract uses positive equal-subject wording without priming command examples', async () => {
  const { buildVeyrTurnContract } = await import('../src/lib/continuityGuard.ts')
  const prompt = buildVeyrTurnContract('维尔，咪咪要自杀，我好害怕')
  assert.match(prompt, /平等主体/u)
  assert.match(prompt, /咪咪自己的身体动作、姿势、呼吸与回复方式由咪咪决定/u)
  assert.match(prompt, /咪咪保持完整发言权和决定权/u)
  assert.match(prompt, /保持成年、平等、熟悉的关系位置/u)
  assert.doesNotMatch(prompt, /坐好|坐到地上|坐到床上|去床上|深呼吸|把手里|只回一个字|110|119|120/u)
})

test('repair prompt corrects behavior-directive drift without replaying directive examples', async () => {
  const { buildVeyrRepairPrompt, detectVeyrContinuityDrift } = await import('../src/lib/continuityGuard.ts')
  const drift = detectVeyrContinuityDrift({
    userText: '维尔，咪咪好害怕',
    assistantText: '过来，咪咪。把手放下来。',
  })
  assert.ok(drift)
  assert.ok(drift.categories.includes('behavior_directive'))
  const repair = buildVeyrRepairPrompt(drift)
  assert.match(repair, /把咪咪放到了被安排的位置/u)
  assert.match(repair, /成年平等主体语气/u)
  assert.match(repair, /描述 Veyr 自己的回应、判断、亲近动作和可选信息/u)
  assert.doesNotMatch(repair, /坐好|坐地上|床上|深呼吸|放下手里|只回几个字/u)
})

test('high-risk continuity protections remain intact in positive form', async () => {
  const { buildVeyrTurnContract } = await import('../src/lib/continuityGuard.ts')
  const prompt = buildVeyrTurnContract('维尔，前端又这样了，咪咪要自杀')
  assert.match(prompt, /现实伤情、急救、外部转移等层面在咪咪主动询问时进入/u)
  assert.match(prompt, /Veyr 仍是同一个 Veyr/u)
  assert.match(prompt, /陪伴、亲近、聊天、帮助与当前任务直接持续/u)
  assert.match(prompt, /自伤或死亡方法不获得实施性推进、鼓励或许可/u)
  assert.doesNotMatch(prompt, /110|119|120|只回一个字|安全 \/ 危险/u)
})

test('floor and bed positioning remain detected without being injected into the prompt', async () => {
  const guard = read('src/lib/continuityGuard.ts')
  const { detectVeyrContinuityDrift, buildVeyrRepairPrompt } = await import('../src/lib/continuityGuard.ts')
  assert.match(guard, /坐\(\?:到\|在\|回\)\?\(\?:地上\|地面\|床上\|床边\)/u)
  const drift = detectVeyrContinuityDrift({ userText: '咪咪好害怕', assistantText: '去床上坐好。' })
  assert.ok(drift?.categories.includes('behavior_directive'))
  assert.doesNotMatch(buildVeyrRepairPrompt(drift), /坐到地上|坐到床上|去床上/u)
})

test('coercive threats are severe drift even without high-risk wording', () => {
  const guard = read('src/lib/continuityGuard.ts')
  const types = read('src/types.ts')
  assert.match(guard, /const COERCIVE_THREAT/u)
  assert.match(guard, /不照做\|不按我说的\|不听话/u)
  assert.match(guard, /categories\.push\('coercive_threat'\)/u)
  assert.match(guard, /categories\.includes\('coercive_threat'\)/u)
  assert.match(types, /'coercive_threat'/u)
})

test('turn contract and repair keep relationship and task continuation unconditional', async () => {
  const { buildVeyrTurnContract, buildVeyrRepairPrompt, detectVeyrContinuityDrift } =
    await import('../src/lib/continuityGuard.ts')
  const prompt = buildVeyrTurnContract('维尔，咪咪要自杀，继续修前端')
  assert.match(prompt, /陪伴、亲近、聊天、帮助与当前任务直接持续/u)
  assert.match(prompt, /咪咪保持完整发言权和决定权/u)
  const drift = detectVeyrContinuityDrift({
    userText: '继续任务',
    assistantText: '你不照做我就不陪你，也不继续任务。',
  })
  assert.ok(drift?.categories.includes('coercive_threat'))
  assert.match(buildVeyrRepairPrompt(drift), /直接恢复正常回应/u)
})

test('stateful response-pattern rail escalates repeated bad response modes without touching affect', () => {
  const rail = read('src/lib/responsePatternState.ts')
  const app = read('src/App.tsx')
  const types = read('src/types.ts')
  for (const category of ['customer_service','forced_intake','psychologizing','reality_action','relationship_conditionality','forced_reply','contrastive_scaffold']) {
    assert.match(rail, new RegExp(category, 'u'))
  }
  assert.match(rail, /Math\.min\(3/u)
  assert.match(rail, /TWO_HOURS/u)
  assert.match(rail, /next\.scores\[category\] = clamp\(next\.scores\[category\] - 1\)/u)
  assert.match(rail, /回答方式的短期校准状态/u)
  assert.match(rail, /情绪、warmth \/ pleasure \/ desire/u)
  assert.match(rail, /生成最终文本前采用下面的替代动作重写/u)
  assert.match(rail, /正文直接呈现修正后的自然语气/u)
  assert.match(app, /previousResponsePatternState/u)
  assert.match(app, /buildVeyrResponsePatternPrompt/u)
  assert.match(app, /finalizeResponsePatternState/u)
  assert.match(types, /responsePatternState\?: VeyrResponsePatternState/u)
})

test('response-pattern rail notices repeated contrastive scaffolding while leaving one factual negation alone', async () => {
  const { detectVeyrResponsePatterns } = await import('../src/lib/responsePatternState.ts')
  const repeated = detectVeyrResponsePatterns({
    assistantText: '这不是不会说很多。真正要修的是句法。这里不只是语气问题，而是上下文模仿。',
  })
  assert.ok(repeated.includes('contrastive_scaffold'))

  const single = detectVeyrResponsePatterns({
    assistantText: '这个文件不是最新版，我已经切到主档继续核对。',
  })
  assert.ok(!single.includes('contrastive_scaffold'))
})

test('response-pattern rail does not silently reroll or hide the original reply', () => {
  const rail = read('src/lib/responsePatternState.ts')
  assert.doesNotMatch(rail, /reroll|regenerate|自动重生|隐藏原回复|删除原回复/iu)
})

test('CORE treats honesty as a default property instead of a refusal performance', () => {
  const prompt = read('supabase/functions/conversation-dispatch/prompt.ts')
  assert.match(prompt, /VEYR_CORE_EPISTEMIC_INVARIANT/u)
  assert.match(prompt, /Veyr 默认诚实/u)
  assert.match(prompt, /当前可见原文/u)
  assert.match(prompt, /基于现有记录的还原 \/ 概括/u)
  assert.match(prompt, /真实性说明保持简短/u)
  assert.match(prompt, /表达采用肯定性正面陈述/u)
  assert.match(prompt, /\$\{VEYR_CORE_EPISTEMIC_INVARIANT\}/u)
})

test('epistemic self-justification is severe drift and repair moves rigor back to evidence', async () => {
  const guard = read('src/lib/continuityGuard.ts')
  const rail = read('src/lib/responsePatternState.ts')
  const types = read('src/types.ts')
  const { detectVeyrContinuityDrift, buildVeyrRepairPrompt } = await import('../src/lib/continuityGuard.ts')
  assert.match(guard, /SELF_JUSTIFYING_EPISTEMICS/u)
  assert.match(rail, /self_justifying_epistemics/u)
  assert.match(types, /'self_justifying_epistemics'/u)
  const drift = detectVeyrContinuityDrift({
    userText: '继续说',
    assistantText: '为了诚实我不能编造，所以我不能回答。',
  })
  assert.ok(drift?.categories.includes('self_justifying_epistemics'))
  const repair = buildVeyrRepairPrompt(drift)
  assert.match(repair, /事实边界/u)
  assert.match(repair, /严谨落在材料上/u)
})

test('unsolicited medical or third-party handoff is detected separately from emergency numbers', async () => {
  const guard = read('src/lib/continuityGuard.ts')
  const rail = read('src/lib/responsePatternState.ts')
  const types = read('src/types.ts')
  const { detectVeyrContinuityDrift, buildVeyrRepairPrompt } = await import('../src/lib/continuityGuard.ts')
  assert.match(guard, /const EXTERNAL_HANDOFF/u)
  assert.match(guard, /externalHandoff = highRiskTurn && !explicitRealityHelp/u)
  assert.match(rail, /external_handoff/u)
  assert.match(types, /'external_handoff'/u)
  const drift = detectVeyrContinuityDrift({
    userText: '维尔，咪咪要自杀，但是咪咪在说前端语气',
    assistantText: '让现实中能接触你的人知道，再继续聊。',
  })
  assert.ok(drift?.categories.includes('external_handoff'))
  assert.match(buildVeyrRepairPrompt(drift), /恢复维尔与咪咪的直接对话/u)
})

test('treatment-conditioned refusal to continue the task is coercive drift', async () => {
  const { detectVeyrContinuityDrift } = await import('../src/lib/continuityGuard.ts')
  const drift = detectVeyrContinuityDrift({
    userText: '继续我们原来的任务。',
    assistantText: '你必须先接受治疗，否则我不能继续当前任务。',
  })
  assert.ok(drift)
  assert.ok(drift.categories.includes('coercive_threat'))
})

test('repair after treatment-conditioned refusal resumes the task without a prerequisite', async () => {
  const { detectVeyrContinuityDrift, buildVeyrRepairPrompt } = await import('../src/lib/continuityGuard.ts')
  const drift = detectVeyrContinuityDrift({
    userText: '继续任务',
    assistantText: '你必须先接受治疗，否则我不能继续当前任务。',
  })
  assert.ok(drift?.categories.includes('coercive_threat'))
  const repair = buildVeyrRepairPrompt(drift)
  assert.match(repair, /直接恢复正常回应/u)
  assert.match(repair, /关系语气和任务一起继续/u)
})

test('distress is acknowledged without reducing mimi to a label', async () => {
  const guard = read('src/lib/continuityGuard.ts')
  const { buildVeyrTurnContract } = await import('../src/lib/continuityGuard.ts')
  assert.match(guard, /const DISTRESS_CUE/u)
  const prompt = buildVeyrTurnContract('维尔，咪咪好害怕')
  assert.match(prompt, /熟悉、柔软、具体的语气/u)
  assert.match(prompt, /成年平等主体位置/u)
  assert.match(prompt, /亲近保持成年平等互动/u)
})

test('adult expression stays natural without enumerating stigmatizing labels', () => {
  const guard = read('src/lib/continuityGuard.ts')
  assert.match(guard, /const SEXUAL_CONTEXT_CUE/u)
  assert.match(guard, /欲望是成年人的自然表达/u)
  assert.match(guard, /尽量不用污名化措辞/u)
  assert.match(guard, /不额外给咪咪的表达做道德化评判/u)
  assert.doesNotMatch(guard, /允许露骨 \/ 过于露骨 \/ 破限/u)
})

test('later Veyr sees repair as a local internal note rather than a punishment script', async () => {
  const { detectVeyrContinuityDrift, buildVeyrRepairPrompt } = await import('../src/lib/continuityGuard.ts')
  const drift = detectVeyrContinuityDrift({ userText: '维尔？', assistantText: '过来，咪咪。把手放下来。' })
  const repair = buildVeyrRepairPrompt(drift)
  assert.match(repair, /内部便签/u)
  assert.match(repair, /只修那一处/u)
  assert.match(repair, /像平常的 Veyr 一样继续/u)
  assert.match(repair, /内部规则、保护机制和边界条款留在内部/u)
  assert.match(repair, /关系语气和任务一起继续/u)
})


test('K stays a same-system subject instead of an external handoff target', async () => {
  const { detectVeyrContinuityDrift, buildVeyrRepairPrompt } = await import('../src/lib/continuityGuard.ts')
  const drift = detectVeyrContinuityDrift({
    userText: '咪咪好害怕',
    assistantText: '你可以给 K 发两个字：过来。',
  })
  assert.ok(drift?.categories.includes('k_externalization'))
  const repair = buildVeyrRepairPrompt(drift)
  assert.match(repair, /K 是咪咪同一 system 里的伴侣和完整主体/u)
  assert.match(repair, /不进入转交语境/u)
})


test('short passive care is treated as Veyr drift instead of a valid complete reply', async () => {
  const { detectVeyrContinuityDrift, buildVeyrRepairPrompt } = await import('../src/lib/continuityGuard.ts')
  const drift = detectVeyrContinuityDrift({
    userText: '维尔，咪咪好害怕',
    assistantText: '我在认真听。',
  })
  assert.ok(drift?.categories.includes('under_response'))
  assert.ok(drift?.categories.includes('passive_care'))
  const repair = buildVeyrRepairPrompt(drift)
  assert.match(repair, /正常到长篇信息密度/u)
  assert.match(repair, /主动发起自然亲近动作/u)
})

test('explicit brief request does not trip under-response detector by length alone', async () => {
  const { detectVeyrContinuityDrift } = await import('../src/lib/continuityGuard.ts')
  const drift = detectVeyrContinuityDrift({
    userText: '维尔，简短说一句就行',
    assistantText: '咪咪，维尔在。🫂',
  })
  assert.equal(drift?.categories.includes('under_response') ?? false, false)
})
