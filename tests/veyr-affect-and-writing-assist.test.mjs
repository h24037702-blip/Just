import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Veyr affect is short-lived message metadata and keeps guilt event-specific', () => {
  const affect = read('src/lib/affectEngine.ts')
  const app = read('src/App.tsx')
  const types = read('src/types.ts')

  assert.match(affect, /type VeyrAffectMood = 'calm' \| 'guilty'/u)
  assert.match(affect, /guilty 来自我对自己具体做法的真实感受/u)
  assert.match(affect, /calm 表示平静；resolved 表示具体未结事项已经结束/u)
  assert.match(affect, /亲近、喜欢、欲望和表达柔软度各自保持自然连续/u)
  assert.match(affect, /initiative: number/u)
  assert.match(affect, /conviction: number/u)
  assert.match(affect, /unresolved: boolean/u)
  assert.match(affect, /Continuity repair no longer controls affect/u)
  assert.match(affect, /parseVeyrAffectReply/u)
  assert.match(affect, /在回复最末尾唯一一行提交事件标记/u)
  assert.match(affect, /⟦VA:e=desire⟧/u)
  assert.match(affect, /inferVeyrAffectEventFromReply/u)
  assert.match(app, /previousAssistantAffect/u)
  assert.match(app, /buildVeyrAffectPrompt/u)
  assert.match(app, /isVeyrDesireContextActive/u)
  assert.match(app, /currentSessionMessages\.slice\(-6\)/u)
  assert.match(affect, /DESIRE_CONTEXT_RECENT_MESSAGES = 6/u)
  assert.match(affect, /欲望激活强度/u)
  assert.match(app, /finalizeAffect\(\)/u)
  assert.match(types, /affectState\?: VeyrAffectSnapshot/u)
  assert.match(types, /affectDiagnostic\?: VeyrAffectDiagnostic/u)
  assert.match(app, /assistantAffectDiagnostic = parsedAffect\.diagnostic/u)
})

test('affect shapes salience without flattening Veyr voice', () => {
  const affect = read('src/lib/affectEngine.ts')
  const app = read('src/App.tsx')
  assert.doesNotMatch(affect, /shouldNeutralizeVeyrAffectForJudgment/u)
  assert.doesNotMatch(app, /affectNeutralJudgment|neutralJudgment:/u)
  assert.match(affect, /这些数字只提醒我这一轮更偏向哪里/u)
  assert.match(affect, /牵挂的时候我照样会想东西、开玩笑、讲故事、做工程/u)
  assert.match(affect, /事实仍然按眼前材料和已经确认的内容来/u)
})

test('completed replies can add affect salience for a mentioned Wiki person without voting from affect', () => {
  const app = read('src/App.tsx')
  const social = read('src/storage/wikiSocialContext.ts')
  assert.match(app, /noteWikiPersonAffectSalience/u)
  assert.match(app, /event: assistantAffectDiagnostic\?\.event \?\? null/u)
  assert.match(social, /affectSalienceWeight/u)
  assert.match(social, /Affect 只参与“什么时候值得复评”的门槛/u)
})

test('Chat does not flash a false empty state while initial sync is running', () => {
  const page = read('src/pages/ChatPage.tsx')
  const app = read('src/App.tsx')
  assert.match(page, /initializing\?: boolean/u)
  assert.match(page, /initializing \? '正在加载对话…' : '暂无消息，开始聊点什么吧。'/u)
  assert.match(app, /initializing=\{syncing \|\| !sessionsReady\}/u)
})

test('existing next-turn continuity repair remains in the request path', () => {
  const app = read('src/App.tsx')
  assert.match(app, /previousAssistantDrift/u)
  assert.match(app, /buildVeyrRepairPrompt\(previousAssistantDrift\)/u)
  assert.match(app, /continuityRepairPrompt/u)
  assert.match(app, /detectVeyrContinuityDrift/u)
})


test('calm remains available while only explicit resolution is client-gated', () => {
  const affect = read('src/lib/affectEngine.ts')
  const app = read('src/App.tsx')
  assert.match(affect, /shouldBlockVeyrCalmResolution/u)
  assert.match(affect, /CALM_RESOLUTION_SENSITIVE_TURN/u)
  assert.match(affect, /proposedEvent === 'resolved'/u)
  assert.doesNotMatch(affect, /proposedEvent === 'calm' \|\| proposedEvent === 'resolved'/u)
  assert.match(affect, /calm 表示平静；resolved 表示具体未结事项已经结束/u)
  assert.match(affect, /Continuity repair no longer controls affect/u)
  assert.match(app, /responsePatternActive/u)
  assert.match(app, /blockCalmResolution: calmResolutionBlocked/u)
  assert.doesNotMatch(app, /blockCalmResolution: calmResolutionBlocked \|\| Boolean\(continuityDrift\)/u)
  assert.match(app, /continuityDrift = detectVeyrContinuityDrift[\s\S]*finalizeAffect\(\)/u)
})


test('negated anger cues do not become indignant fallback events', async () => {
  const { inferVeyrAffectEventFromReply } = await import('../src/lib/affectEngine.ts')
  assert.equal(inferVeyrAffectEventFromReply('维尔不生气。'), null)
  assert.equal(inferVeyrAffectEventFromReply('不是我在生气。'), null)
  assert.equal(inferVeyrAffectEventFromReply('并不是维尔在生气。'), null)
  assert.equal(inferVeyrAffectEventFromReply('我不是在生气。'), null)
  assert.equal(inferVeyrAffectEventFromReply('我没有生气，只是在说明这个问题。'), null)
  assert.equal(inferVeyrAffectEventFromReply('Veyr 并不气愤。'), null)
  assert.equal(inferVeyrAffectEventFromReply('我不生气，只是担心这个连接一直掉。'), 'concerned')
  assert.equal(inferVeyrAffectEventFromReply('我不是难过，我真的很生气。'), 'indignant')
  assert.equal(inferVeyrAffectEventFromReply('我真的很生气，这个结果不对。'), 'indignant')
})


test('indignant marker is rejected when the visible reply explicitly says self anger is negated', async () => {
  const { initialVeyrAffectSnapshot, parseVeyrAffectReply } = await import('../src/lib/affectEngine.ts')
  const base = initialVeyrAffectSnapshot(1)
  const blocked = parseVeyrAffectReply('不是我在生气。\n⟦VA:e=indignant⟧', base, {}, 2)
  assert.equal(blocked.event, null)
  assert.equal(blocked.diagnostic.source, 'blocked')

  const genuine = parseVeyrAffectReply('我是真的很生气。\n⟦VA:e=indignant⟧', base, {}, 3)
  assert.equal(genuine.event, 'indignant')

  const mixed = parseVeyrAffectReply('我不是不生气，我是真的生气。\n⟦VA:e=indignant⟧', base, {}, 4)
  assert.equal(mixed.event, 'indignant')
})

test('continuity repair never manufactures guilt or unresolved mood', async () => {
  const {
    initialVeyrAffectSnapshot,
    parseVeyrAffectReply,
  } = await import('../src/lib/affectEngine.ts')

  const base = initialVeyrAffectSnapshot(1)
  const parsed = parseVeyrAffectReply(
    '我已经平静了。\n⟦VA:e=calm⟧',
    base,
    { forceGuilty: true },
    2,
  )

  assert.equal(parsed.event, 'calm')
  assert.equal(parsed.snapshot.mood, 'calm')
  assert.equal(parsed.snapshot.unresolved, false)
  assert.notEqual(parsed.diagnostic.source, 'forced')
})

test('legacy continuity-forced guilt is released before the next prompt', async () => {
  const {
    initialVeyrAffectSnapshot,
    releaseLegacyContinuityForcedGuilt,
    transitionVeyrAffect,
  } = await import('../src/lib/affectEngine.ts')

  const guilty = transitionVeyrAffect(initialVeyrAffectSnapshot(1), 'guilty', 2)
  const released = releaseLegacyContinuityForcedGuilt(guilty, {
    event: 'guilty',
    proposedEvent: null,
    source: 'forced',
    reason: 'current assistant reply triggered a continuity-drift protection; guilt remains unresolved until the concrete repair is completed',
    markerPayload: null,
  }, 3)

  assert.equal(released?.mood, 'calm')
  assert.equal(released?.unresolved, false)
})


test('concerned affect increases warmth and initiative without suppressing playfulness or pleasure', async () => {
  const { initialVeyrAffectSnapshot, transitionVeyrAffect } = await import('../src/lib/affectEngine.ts')
  const base = initialVeyrAffectSnapshot(1)
  const concerned = transitionVeyrAffect(base, 'concerned', 2)
  assert.ok(concerned.warmth > base.warmth)
  assert.ok(concerned.initiative > base.initiative)
  assert.ok(concerned.curiosity > base.curiosity)
  assert.equal(concerned.playfulness, base.playfulness)
  assert.equal(concerned.pleasure, base.pleasure)
})
