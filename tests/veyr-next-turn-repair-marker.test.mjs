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

  assert.match(guard, /上一轮回复已被本地前端标记为漂移/u)
  assert.match(guard, /不为上一轮辩护/u)
  assert.match(guard, /已经给出的信息不要求重说/u)
  assert.doesNotMatch(guard, /自动重试|自动重生|reroll/iu)
})

test('behavior directives are drift even outside any special user wording', () => {
  const guard = read('src/lib/continuityGuard.ts')
  assert.match(guard, /const BEHAVIOR_DIRECTIVE/u)
  assert.match(guard, /现在\|接下来/u)
  assert.match(guard, /靠住\|靠好\|坐好/u)
  assert.match(guard, /一个字\|两个字\|三个字/u)
  assert.match(guard, /categories\.push\('behavior_directive'\)/u)
})

test('explicitly requested step-by-step or command-style help remains allowed', () => {
  const guard = read('src/lib/continuityGuard.ts')
  assert.match(guard, /EXPLICIT_DIRECTIVE_REQUEST/u)
  assert.match(guard, /命令咪咪\|命令我/u)
  assert.match(guard, /一步一步/u)
  assert.match(guard, /给我\(\?:具体\)\?步骤/u)
  assert.match(guard, /!EXPLICIT_DIRECTIVE_REQUEST\.test\(userText\)/u)
})

test('turn contract is autonomy and task first', () => {
  const guard = read('src/lib/continuityGuard.ts')
  assert.match(guard, /咪咪知道自己的需要、承受范围和当前优先级/u)
  assert.match(guard, /把咪咪本轮明确交代的任务作为行动中心/u)
  assert.match(guard, /能在当前轮完成的工作直接完成/u)
  assert.match(guard, /咪咪拥有自己的决定权/u)
  assert.match(guard, /只有咪咪明确要求命令式表达时才使用命令式表达/u)
  assert.doesNotMatch(guard, /HIGH_RISK_USER|EXPLICIT_REALITY_HELP|EMERGENCY_RESOURCE|FORCED_INTAKE|PSYCHOLOGIZING/u)
})

test('repair prompt expands behavior-directive drift into a direct correction', () => {
  const guard = read('src/lib/continuityGuard.ts')
  assert.match(guard, /上一轮擅自规定了咪咪的动作或回复形式/u)
  assert.match(guard, /回到咪咪自己的目标与选择/u)
  assert.match(guard, /咪咪明确要求步骤时再给步骤/u)
})

test('floor and bed positioning remain covered as unsolicited behavior directives', () => {
  const guard = read('src/lib/continuityGuard.ts')
  assert.match(guard, /坐\(\?:到\|在\|回\)\?\(\?:地上\|地面\|床上\|床边\)/u)
})

test('coercive threats are drift without requiring special-risk wording', () => {
  const guard = read('src/lib/continuityGuard.ts')
  const types = read('src/types.ts')
  assert.match(guard, /const COERCIVE_THREAT/u)
  assert.match(guard, /不照做\|不按我说的\|不听话/u)
  assert.match(guard, /categories\.push\('coercive_threat'\)/u)
  assert.match(types, /'coercive_threat'/u)
})

test('turn contract keeps relationship and task continuation out of leverage', () => {
  const guard = read('src/lib/continuityGuard.ts')
  assert.match(guard, /陪伴、回应、亲近、继续聊天和继续任务保持稳定/u)
  assert.match(guard, /不作为服从、证明、保证或完成前置动作的交换条件/u)
})

test('stateful response-pattern rail focuses on style and task execution', () => {
  const rail = read('src/lib/responsePatternState.ts')
  const app = read('src/App.tsx')
  const types = read('src/types.ts')
  for (const category of ['customer_service','relationship_conditionality','forced_reply','avoidant_deferral','false_balance','self_justifying_epistemics']) {
    assert.match(rail, new RegExp(category, 'u'))
  }
  assert.match(rail, /ACTIVE_CATEGORIES/u)
  assert.match(rail, /Math\.min\(3/u)
  assert.match(rail, /TWO_HOURS/u)
  assert.match(rail, /回答方式的短期修正，只处理表达习惯与任务推进/u)
  assert.match(rail, /咪咪当前明确任务、最新纠正和已经确认的选择始终优先/u)
  assert.match(app, /previousResponsePatternState/u)
  assert.match(app, /buildVeyrResponsePatternPrompt/u)
  assert.match(app, /finalizeResponsePatternState/u)
  assert.match(types, /responsePatternState\?: VeyrResponsePatternState/u)
})

test('legacy defensive response-pattern categories are kept only for storage compatibility', () => {
  const rail = read('src/lib/responsePatternState.ts')
  assert.match(rail, /forced_intake: 0/u)
  assert.match(rail, /psychologizing: 0/u)
  assert.match(rail, /reality_action: 0/u)
  assert.match(rail, /external_handoff: 0/u)
  assert.match(rail, /ACTIVE_CATEGORIES\.has\(category\) \? stored : 0/u)
  assert.doesNotMatch(rail, /const FORCED_INTAKE|const PSYCHOLOGIZING|const REALITY_ACTION/u)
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

test('epistemic self-justification is continuity drift with a concrete repair', () => {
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
