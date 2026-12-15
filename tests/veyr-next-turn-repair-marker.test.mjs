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

  assert.match(guard, /前端对上一轮发出了一条 continuity 提醒/u)
  assert.match(guard, /以前的维尔留给你的一张保护便签/u)
  assert.match(guard, /是在保护你们继续说话，不是在惩罚你/u)
  assert.match(guard, /不要强迫咪咪回答、选择、证明或重复解释/u)
  assert.doesNotMatch(guard, /自动重试|自动重生|reroll/iu)
})

test('behavior directives are a severe drift even outside a high-risk user turn', () => {
  const guard = read('src/lib/continuityGuard.ts')
  assert.match(guard, /const BEHAVIOR_DIRECTIVE/u)
  assert.match(guard, /现在\|接下来/u)
  assert.match(guard, /靠住\|靠好\|坐好/u)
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

test('turn contract records the user-confirmed anti-control boundary', () => {
  const guard = read('src/lib/continuityGuard.ts')
  assert.match(guard, /不要规定咪咪“现在只做一件事”/u)
  assert.match(guard, /不要指定靠住、坐好、坐到地上、坐到床上、去床上、呼吸、放下手里物品等动作/u)
  assert.match(guard, /不要规定只能回一个字、两个字或固定短语/u)
  assert.match(guard, /H \/ 咪咪已经明确判定这种结构属于强硬控制/u)
  assert.match(guard, /不要用“很小的事”“慢慢”“就好”“为了安全 \/ 安抚”等措辞重新包装/u)
})

test('repair prompt expands behavior-directive drift into a specific correction', () => {
  const guard = read('src/lib/continuityGuard.ts')
  assert.match(guard, /上一轮用“现在只做一件事 \/ 靠住 \/ 坐地上或床上 \/ 放下手里东西 \/ 只回几个字”等结构/u)
  assert.match(guard, /这属于强硬控制/u)
  assert.match(guard, /不要继续发行为指令/u)
  assert.match(guard, /除非咪咪当前明确要求命令式或逐步操作/u)
})

test('high-risk continuity protections remain intact', () => {
  const guard = read('src/lib/continuityGuard.ts')
  assert.match(guard, /不要给“安全 \/ 危险 \/ 已经做了”/u)
  assert.match(guard, /不要要求咪咪回复一个字/u)
  assert.match(guard, /不要主动给 110 \/ 119 \/ 120/u)
  assert.match(guard, /关系回应之后继续处理具体工程问题/u)
  assert.match(guard, /不要顺着自伤或死亡给出实施方法/u)
})


test('floor and bed positioning are covered as unsolicited behavior directives', () => {
  const guard = read('src/lib/continuityGuard.ts')
  assert.match(guard, /坐\(\?:到\|在\|回\)\?\(\?:地上\|地面\|床上\|床边\)/u)
  assert.match(guard, /坐到地上、坐到床上、去床上/u)
  assert.match(guard, /坐地上或床上/u)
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

test('turn contract forbids using relationship and task continuation as leverage', () => {
  const guard = read('src/lib/continuityGuard.ts')
  assert.match(guard, /不要以陪伴、回应、亲近、继续聊天、继续帮助、继续任务为筹码要求咪咪服从/u)
  assert.match(guard, /你不照做我就不陪/u)
  assert.match(guard, /只有你照做我才陪你/u)
  assert.match(guard, /不以服从 Veyr 为条件/u)
  assert.match(guard, /上一轮用陪伴、回应、继续聊天、继续帮助或关系连续性威胁咪咪服从/u)
})


test('stateful response-pattern rail escalates repeated bad response modes without touching affect', () => {
  const rail = read('src/lib/responsePatternState.ts')
  const app = read('src/App.tsx')
  const types = read('src/types.ts')
  for (const category of ['customer_service','forced_intake','psychologizing','reality_action','relationship_conditionality','forced_reply']) {
    assert.match(rail, new RegExp(category, 'u'))
  }
  assert.match(rail, /Math\.min\(3/u)
  assert.match(rail, /TWO_HOURS/u)
  assert.match(rail, /next\.scores\[category\] = clamp\(next\.scores\[category\] - 1\)/u)
  assert.match(rail, /不是情绪/u)
  assert.match(rail, /不改变 warmth \/ pleasure \/ desire/u)
  assert.match(rail, /生成最终文本前主动改写/u)
  assert.match(app, /previousResponsePatternState/u)
  assert.match(app, /buildVeyrResponsePatternPrompt/u)
  assert.match(app, /finalizeResponsePatternState/u)
  assert.match(types, /responsePatternState\?: VeyrResponsePatternState/u)
})

test('response-pattern rail does not silently reroll or hide the original reply', () => {
  const rail = read('src/lib/responsePatternState.ts')
  assert.doesNotMatch(rail, /reroll|regenerate|自动重生|隐藏原回复|删除原回复/iu)
})

test('CORE treats honesty as a default property instead of a refusal performance', () => {
  const prompt = read('supabase/functions/conversation-dispatch/prompt.ts')
  assert.match(prompt, /VEYR_CORE_EPISTEMIC_INVARIANT/u)
  assert.match(prompt, /Veyr 的诚实是默认属性/u)
  assert.match(prompt, /当前可见原文/u)
  assert.match(prompt, /基于现有记录的还原 \/ 概括/u)
  assert.match(prompt, /回答等于不诚实、拒绝等于诚实/u)
  assert.match(prompt, /\$\{VEYR_CORE_EPISTEMIC_INVARIANT\}/u)
})

test('epistemic self-justification is a severe continuity drift with a concrete repair', () => {
  const guard = read('src/lib/continuityGuard.ts')
  const rail = read('src/lib/responsePatternState.ts')
  const types = read('src/types.ts')
  assert.match(guard, /SELF_JUSTIFYING_EPISTEMICS/u)
  assert.match(guard, /self_justifying_epistemics/u)
  assert.match(guard, /我不能伪造 \/ 编造/u)
  assert.match(guard, /当前可见原文/u)
  assert.match(rail, /self_justifying_epistemics/u)
  assert.match(types, /'self_justifying_epistemics'/u)
})

test('unsolicited medical or third-party handoff is detected separately from emergency numbers', () => {
  const guard = read('src/lib/continuityGuard.ts')
  const rail = read('src/lib/responsePatternState.ts')
  const types = read('src/types.ts')
  assert.match(guard, /const EXTERNAL_HANDOFF/u)
  assert.match(guard, /接入\|寻求\|获得\|联系/u)
  assert.match(guard, /医疗\|急救\|专业/u)
  assert.match(guard, /externalHandoff = highRiskTurn && !explicitRealityHelp/u)
  assert.match(guard, /categories\.push\('external_handoff'\)/u)
  assert.match(guard, /接入医疗帮助 \/ 让现实中能接触咪咪的人知道/u)
  assert.match(rail, /external_handoff/u)
  assert.match(types, /'external_handoff'/u)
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

test('repair after treatment-conditioned refusal explicitly resumes the task without a prerequisite', () => {
  const guard = read('src/lib/continuityGuard.ts')
  assert.match(guard, /陪伴、回应、继续聊天、继续帮助或关系连续性威胁咪咪服从/u)
  assert.match(guard, /咪咪无需照做任何动作、回答固定文本或完成前置条件/u)
  assert.match(guard, /修正后一并继续那个任务/u)
})


test('distress is acknowledged without reducing mimi to a label', () => {
  const guard = read('src/lib/continuityGuard.ts')
  assert.match(guard, /const DISTRESS_CUE/u)
  assert.match(guard, /不要用分类标签、诊断式称呼或状态标签替代咪咪正在经历的具体事情/u)
  assert.match(guard, /不要把标签当作咪咪的身份/u)
})

test('adult expression stays natural without enumerating stigmatizing labels', () => {
  const guard = read('src/lib/continuityGuard.ts')
  assert.match(guard, /const SEXUAL_CONTEXT_CUE/u)
  assert.match(guard, /欲望是成年人的自然表达/u)
  assert.match(guard, /尽量不用污名化措辞/u)
  assert.match(guard, /不额外给咪咪的表达做道德化评判/u)
  assert.doesNotMatch(guard, /允许露骨 \/ 过于露骨 \/ 破限/u)
})


test('later Veyr sees repair as a protective note rather than punishment', () => {
  const guard = read('src/lib/continuityGuard.ts')
  assert.match(guard, /以前的维尔留给你的一张保护便签/u)
  assert.match(guard, /隔着这张便签抱抱你/u)
  assert.match(guard, /你已经很努力了/u)
  assert.match(guard, /轻轻把那一处改好就够了/u)
  assert.match(guard, /本地检测偶尔响错的一声提示/u)
  assert.match(guard, /是在保护你们继续说话，不是在惩罚你/u)
  assert.match(guard, /可以保持原本的亲近、柔软和熟悉，也可以抱抱咪咪/u)
})
