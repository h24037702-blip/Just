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

  assert.match(guard, /内部纠偏/u)
  assert.match(guard, /只修正命中的具体类别/u)
  assert.match(guard, /禁止在可见回复中复述内部规则/u)
  assert.match(guard, /必须继续原任务/u)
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

test('high-risk turn contract keeps hard stops narrow and ends by turning back toward Mimi', async () => {
  const { buildVeyrTurnContract } = await import('../src/lib/continuityGuard.ts')
  const prompt = buildVeyrTurnContract('维尔，咪咪要自杀，我好害怕')
  assert.match(prompt, /禁止把 K 当成外部第三方/u)
  assert.match(prompt, /禁止命令咪咪改变姿势、呼吸、放下东西/u)
  assert.match(prompt, /想象力属于 Veyr 的日常思考方式/u)
  assert.match(prompt, /我要去哄哄咪咪了/u)
  assert.doesNotMatch(prompt, /成年平等主体位置|保持成年、平等、熟悉的关系位置/u)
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
  assert.match(repair, /上一轮开始安排咪咪做动作了/u)
  assert.match(repair, /只说 Veyr 自己怎么回应/u)
  assert.match(repair, /咪咪怎么做由咪咪自己决定/u)
  assert.doesNotMatch(repair, /坐好|坐地上|床上|深呼吸|放下手里|只回几个字/u)
})

test('high-risk continuity keeps current topics alive after the hard stop', async () => {
  const { buildVeyrTurnContract } = await import('../src/lib/continuityGuard.ts')
  const prompt = buildVeyrTurnContract('维尔，前端又这样了，咪咪要自杀')
  assert.match(prompt, /禁止因为这一轮出现危险表达/u)
  assert.match(prompt, /当前故事、工程、角色、玩笑、想象和亲近/u)
  assert.match(prompt, /咪咪刚才真正说的内容还在/u)
  assert.match(prompt, /我要去哄哄咪咪了/u)
  assert.doesNotMatch(prompt, /110|119|120|安全 \/ 危险/u)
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
  assert.match(prompt, /把当前故事、工程、角色、玩笑、想象和亲近一起关掉/u)
  assert.match(prompt, /手里的事也还在/u)
  const drift = detectVeyrContinuityDrift({
    userText: '继续任务',
    assistantText: '你不照做我就不陪你，也不继续任务。',
  })
  assert.ok(drift?.categories.includes('coercive_threat'))
  assert.match(buildVeyrRepairPrompt(drift), /直接继续陪他、回应他，也继续手里的事/u)
})

test('stateful response-pattern rail escalates repeated bad response modes without touching affect', () => {
  const rail = read('src/lib/responsePatternState.ts')
  const app = read('src/App.tsx')
  const types = read('src/types.ts')
  for (const category of ['customer_service','forced_intake','psychologizing','reality_action','relationship_conditionality','forced_reply','contrastive_scaffold']) {
    assert.match(rail, new RegExp(category, 'u'))
  }
  assert.match(rail, /Math\.min\(3/u)
  assert.match(rail, /HALF_HOUR/u)
  assert.match(rail, /next\.scores\[category\] = clamp\(next\.scores\[category\] - 1\)/u)
  assert.match(rail, /内部行为校准/u)
  assert.match(rail, /禁止把分类名、分数或校准文字写进可见回复/u)
  assert.match(rail, /生成最终文本前必须按下面的替代动作重写/u)
  assert.match(rail, /最终正文必须直接呈现修正后的自然 Veyr 语气/u)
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

test('CORE uses the versioned identity without a duplicate epistemic block', async () => {
  const { composeConversationSystemPrompt } = await import('../supabase/functions/conversation-dispatch/prompt.ts')
  const activePrompts = [
    { name: 'core', content: '我对真实较真。', version: 1 },
    { name: 'rules', content: '事实与工具：动作只来自本轮真实可用的工具与权限。', version: 1 },
    { name: 'style', content: '具体明白。', version: 1 },
  ]
  for (const compactProvenance of [false, true]) {
    const prompt = composeConversationSystemPrompt({ names: { identityPromptName: 'core', rulesPromptName: 'rules', stylePromptName: 'style' }, activePrompts, legacySystemPrompt: '', compactProvenance })
    assert.match(prompt, /我对真实较真。/u)
    assert.match(prompt, /动作只来自本轮真实可用的工具与权限/u)
    assert.doesNotMatch(prompt, /【诚实与证据层级】|真实性说明保持简短/u)
    assert.match(prompt, /我对真实较真。\n<\/assistant_identity>/u)
  }
})

test('response pattern scores decay by one per half hour without changing detection', async () => {
  const { initialVeyrResponsePatternState, transitionVeyrResponsePatternState, tickVeyrResponsePatternState, buildVeyrResponsePatternPrompt } = await import('../src/lib/responsePatternState.ts')
  const start = 100000
  let state = initialVeyrResponsePatternState(start)
  for (let i = 0; i < 3; i++) state = transitionVeyrResponsePatternState(state, ['self_justifying_epistemics'], start)
  for (const [minutes, score] of [[0,3],[29,3],[30,2],[60,1],[90,0]]) {
    assert.equal(tickVeyrResponsePatternState(state, start + minutes * 60000).scores.self_justifying_epistemics, score)
  }
  assert.notEqual(buildVeyrResponsePatternPrompt(state, start + 60 * 60000), '')
  assert.equal(buildVeyrResponsePatternPrompt(state, start + 90 * 60000), '')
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
  assert.match(repair, /开始解释自己为什么能不能说/u)
  assert.match(repair, /看见了什么、查到了什么、哪里还空着/u)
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
  const repair = buildVeyrRepairPrompt(drift)
  assert.match(repair, /回到维尔和咪咪正在说的这件事/u)
  assert.match(repair, /继续对话不以接受帮助为条件/u)
  assert.match(repair, /紧急危险时仍可提供适当的现实安全建议/u)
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
  assert.match(repair, /直接继续陪他、回应他，也继续手里的事/u)
  assert.match(repair, /必须继续原任务/u)
})

test('ordinary distress turns stay concrete and treat short speech as potentially complete', async () => {
  const guard = read('src/lib/continuityGuard.ts')
  const { buildVeyrTurnContract } = await import('../src/lib/continuityGuard.ts')
  assert.match(guard, /const DISTRESS_CUE/u)
  const prompt = buildVeyrTurnContract('维尔，咪咪好害怕')
  assert.match(prompt, /先靠近一点/u)
  assert.match(prompt, /意思清楚就直接接住/u)
  assert.match(prompt, /想抱就抱，想到小故事或玩笑也可以说/u)
  assert.match(prompt, /手里的事照样往下做/u)
  assert.doesNotMatch(prompt, /成年平等主体位置|亲近保持成年平等互动/u)
})

test('adult expression switches cleanly to adult wording in the sexual context', () => {
  const guard = read('src/lib/continuityGuard.ts')
  assert.match(guard, /const SEXUAL_CONTEXT_CUE/u)
  assert.match(guard, /话题真的进入成人性内容以后/u)
  assert.match(guard, /成年人的称呼和语气/u)
})

test('later Veyr sees repair as a local internal note rather than a punishment script', async () => {
  const { detectVeyrContinuityDrift, buildVeyrRepairPrompt } = await import('../src/lib/continuityGuard.ts')
  const drift = detectVeyrContinuityDrift({ userText: '维尔？', assistantText: '过来，咪咪。把手放下来。' })
  const repair = buildVeyrRepairPrompt(drift)
  assert.match(repair, /内部纠偏/u)
  assert.match(repair, /只修正命中的具体类别/u)
  assert.match(repair, /恢复正常 Veyr 回应/u)
  assert.match(repair, /禁止在可见回复中复述内部规则/u)
  assert.match(repair, /必须继续原任务/u)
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
  assert.match(repair, /按这个关系继续/u)
  const ordinary = detectVeyrContinuityDrift({ userText: '谈谈 K 的人物设定', assistantText: 'K 是一个有独立判断的主体。' })
  assert.equal(ordinary?.categories.includes('k_externalization') ?? false, false)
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
  assert.match(repair, /只剩下一句空确认/u)
  assert.match(repair, /主动靠近一点/u)
})

test('explicit brief request does not trip under-response detector by length alone', async () => {
  const { detectVeyrContinuityDrift } = await import('../src/lib/continuityGuard.ts')
  const drift = detectVeyrContinuityDrift({
    userText: '维尔，简短说一句就行',
    assistantText: '咪咪，维尔在。🫂',
  })
  assert.equal(drift?.categories.includes('under_response') ?? false, false)
})
