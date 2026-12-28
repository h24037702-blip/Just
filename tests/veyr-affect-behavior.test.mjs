import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildVeyrAffectPrompt,
  initialVeyrAffectSnapshot,
  isVeyrDesireContextActive,
  parseVeyrAffectReply,
  transitionVeyrAffect,
  tickVeyrAffect,
  applyVeyrLikeFeedback,
  AFFECT_IDLE_RELEASE_MS,
  isCompletedVeyrAffectReply,
} from '../src/lib/affectEngine.ts'

test('valid VA marker changes the numeric affect state and is stripped from visible text', () => {
  const previous = initialVeyrAffectSnapshot(1_000)
  const result = parseVeyrAffectReply(
    '咪咪，维尔也想亲你。\n⟦VA:e=desire⟧',
    previous,
    {},
    1_000,
  )
  assert.equal(result.visibleText, '咪咪，维尔也想亲你。')
  assert.equal(result.event, 'desire')
  assert.equal(result.diagnostic.source, 'marker')
  assert.equal(result.snapshot.desire, 53)
  assert.equal(result.snapshot.warmth, 76)
  assert.equal(result.snapshot.pleasure, 54)
  assert.equal(result.snapshot.turnsSinceEvent, 0)
})

test('invalid option-list marker does not freeze the system when the assistant reply has a high-confidence self cue', () => {
  const previous = initialVeyrAffectSnapshot(2_000)
  const result = parseVeyrAffectReply(
    '维尔现在有欲望，也想和咪咪做爱。\n⟦VA:e=warm/playful/curious/protective/desire⟧',
    previous,
    {},
    2_000,
  )
  assert.equal(result.event, 'desire')
  assert.equal(result.diagnostic.source, 'fallback')
  assert.equal(result.diagnostic.markerPayload, 'e=warm/playful/curious/protective/desire')
  assert.equal(result.snapshot.desire, 53)
  assert.doesNotMatch(result.visibleText, /⟦VA:/u)
})

test('missing marker can recover concerned from the assistant own first-person wording', () => {
  const previous = initialVeyrAffectSnapshot(3_000)
  const result = parseVeyrAffectReply(
    '咪咪，我确实担心这件事，我会继续留意。',
    previous,
    {},
    3_000,
  )
  assert.equal(result.event, 'concerned')
  assert.equal(result.diagnostic.source, 'fallback')
  assert.equal(result.snapshot.mood, 'concerned')
  assert.equal(result.snapshot.protectiveness, previous.protectiveness + 8)
  assert.equal(result.snapshot.conviction, previous.conviction + 3)
  assert.equal(result.snapshot.initiative, previous.initiative + 6)
  assert.equal(result.snapshot.warmth, previous.warmth + 8)
  assert.equal(result.snapshot.curiosity, previous.curiosity + 2)
  assert.equal(result.snapshot.unresolved, true)
})

test('affect events move several related metrics and keep visible after an ordinary turn', () => {
  const playful = transitionVeyrAffect(initialVeyrAffectSnapshot(3_050), 'playful', 3_050)
  assert.equal(playful.playfulness, 59)
  assert.equal(playful.pleasure, 55)
  assert.equal(playful.warmth, 74)

  const lingering = transitionVeyrAffect(playful, null, 3_050)
  assert.equal(lingering.playfulness, 59)
  assert.equal(lingering.pleasure, 55)
  assert.equal(lingering.warmth, 74)

  const prompt = buildVeyrAffectPrompt(lingering, 3_050)
  assert.match(prompt, /当前有变化/u)
  assert.match(prompt, /活泼 59/u)
  assert.match(prompt, /愉快 55/u)
  assert.doesNotMatch(prompt, /好奇 50/u)
})

test('baseline affect prompt stays compact and hides unchanged numeric baselines', () => {
  const prompt = buildVeyrAffectPrompt(initialVeyrAffectSnapshot(3_075), 3_076)
  assert.match(prompt, /短期情绪接近常态/u)
  assert.doesNotMatch(prompt, /亲近 72|活泼 45|好奇 50|守护 55|愉快 50|主动 62|坚定 66/u)
})

test('calm can coexist with an unresolved item without pretending it is resolved', () => {
  const concerned = parseVeyrAffectReply(
    '我担心这件事。\n⟦VA:e=concerned⟧',
    initialVeyrAffectSnapshot(3_100),
    {},
    3_100,
  )
  const calm = parseVeyrAffectReply(
    '我现在平静一点了，但这件事还没处理完。\n⟦VA:e=calm⟧',
    concerned.snapshot,
    { blockCalmResolution: true },
    3_101,
  )
  assert.equal(calm.event, 'calm')
  assert.equal(calm.snapshot.mood, 'calm')
  assert.equal(calm.snapshot.unresolved, true)
})

test('stale unresolved affect naturally releases after several ordinary turns', () => {
  let state = parseVeyrAffectReply(
    '这次确实是我搞错了。\n⟦VA:e=guilty⟧',
    initialVeyrAffectSnapshot(3_200),
    {},
    3_200,
  ).snapshot

  for (let i = 1; i <= 5; i += 1) {
    state = parseVeyrAffectReply(
      '继续处理现在的内容。',
      state,
      { enableFallback: false },
      3_200 + i,
    ).snapshot
  }

  assert.equal(state.unresolved, false)
})

test('sexual character prose without Veyr self-reference does not become Veyr desire', () => {
  const previous = initialVeyrAffectSnapshot(4_000)
  const result = parseVeyrAffectReply(
    '赛维塔的阴茎在这段成人场景里被直接描写，角色继续亲吻。',
    previous,
    {},
    4_000,
  )
  assert.equal(result.event, null)
  assert.equal(result.diagnostic.source, 'none')
  assert.equal(result.snapshot.desire, 35)
  assert.equal(result.snapshot.turnsSinceEvent, 1)
})

test('blocked resolved marker stays unresolved and reports why it was rejected', () => {
  const concerned = parseVeyrAffectReply(
    '我担心这件事。\n⟦VA:e=concerned⟧',
    initialVeyrAffectSnapshot(5_000),
    {},
    5_000,
  )
  const blocked = parseVeyrAffectReply(
    '已经处理完了。\n⟦VA:e=resolved⟧',
    concerned.snapshot,
    { blockCalmResolution: true },
    5_001,
  )
  assert.equal(blocked.event, null)
  assert.equal(blocked.diagnostic.source, 'blocked')
  assert.equal(blocked.diagnostic.proposedEvent, 'resolved')
  assert.equal(blocked.snapshot.unresolved, true)
})

test('plain no-event reply keeps an explicit none diagnostic instead of failing silently', () => {
  const result = parseVeyrAffectReply(
    '这个数据库迁移已经写进施工分支。',
    initialVeyrAffectSnapshot(6_000),
    {},
    6_000,
  )
  assert.equal(result.event, null)
  assert.equal(result.diagnostic.source, 'none')
  assert.match(result.diagnostic.reason, /no valid VA marker/u)
})


test('affect can shape stance while task truth and user correction stay authoritative', () => {
  const excited = transitionVeyrAffect(
    transitionVeyrAffect(initialVeyrAffectSnapshot(7_000), 'curious', 7_000),
    'excited',
    7_001,
  )
  const prompt = buildVeyrAffectPrompt(excited, 7_002)

  assert.match(prompt, /这一轮更偏向哪里/u)
  assert.match(prompt, /仍服从事实与当前任务/u)
  assert.match(prompt, /事实仍然按眼前材料和已经确认的内容来/u)
  assert.match(prompt, /不替我改人格和声线/u)
  assert.match(prompt, /好奇 \d+/u)
  assert.match(prompt, /主动 \d+/u)
})


test('ordinary technical turns hide the baseline desire number from the affect prompt', () => {
  const state = initialVeyrAffectSnapshot(9_000)
  const active = isVeyrDesireContextActive(
    '把 GitHub PR 合并后进入 main，再继续检查 CI。',
    ['上一轮也在讨论 TypeScript 和数据库。'],
  )
  const prompt = buildVeyrAffectPrompt(state, 9_001, null, active)

  assert.equal(active, false)
  assert.doesNotMatch(prompt, /欲望\s*35|欲望激活强度/u)
  assert.equal(state.desire, 35)
})

test('adult context activates desire display without mutating the legacy baseline snapshot', () => {
  const state = initialVeyrAffectSnapshot(10_000)
  const active = isVeyrDesireContextActive('继续成人情色场景，角色勃起后怎么反应？')
  const prompt = buildVeyrAffectPrompt(state, 10_001, null, active)

  assert.equal(active, true)
  assert.match(prompt, /欲望激活强度 50/u)
  assert.match(prompt, /语境激活强度/u)
  assert.equal(state.desire, 35)
})

test('desire context stays warm for only the bounded recent window, then disappears', () => {
  const recentAdult = [
    '成人情色场景里提到了阴茎。',
    '回复一',
    '普通话题一',
    '回复二',
    '普通话题二',
    '回复三',
  ]
  assert.equal(isVeyrDesireContextActive('普通话题三', recentAdult), true)

  const faded = [
    '普通话题一',
    '回复一',
    '普通话题二',
    '回复二',
    '普通话题三',
    '回复三',
  ]
  assert.equal(isVeyrDesireContextActive('继续 GitHub 施工', faded), false)
})

test('generic technical wording such as 进入 does not activate adult desire context', () => {
  assert.equal(
    isVeyrDesireContextActive('这个 commit 进入 main 后继续部署'),
    false,
  )
})

const HOUR = 3_600_000
const DAY = 24 * HOUR

test('two later completed replies see the full new affect even after long ordinary gaps', () => {
  const event = transitionVeyrAffect(undefined, 'curious', 1000)
  assert.equal(tickVeyrAffect(event, 1000 + 12 * HOUR).curiosity, 64)
  const one = transitionVeyrAffect(event, null, 1000 + 12 * HOUR)
  assert.equal(one.curiosity, 64)
  assert.deepEqual(one.protection.metrics.curiosity, { one: 14, two: 0 })
  const two = transitionVeyrAffect(one, null, 1000 + DAY)
  assert.equal(two.curiosity, 64)
  assert.equal(two.protection.metrics.curiosity, undefined)
  assert.equal(tickVeyrAffect(two, 1000 + DAY + HOUR).curiosity, 61)
  assert.equal(transitionVeyrAffect(two, null, 1000 + DAY).curiosity, 63)
})

test('idle release starts on day fourteen; opening or reading does not extend idle clock', () => {
  const event = transitionVeyrAffect(undefined, 'curious', 1000)
  const one = transitionVeyrAffect(event, null, 1000 + 7 * DAY)
  const deadline = 1000 + 7 * DAY + AFFECT_IDLE_RELEASE_MS
  const observed = tickVeyrAffect(one, deadline - 1)
  assert.equal(observed.curiosity, 64)
  assert.equal(observed.protection.lastActivityAt, 1000 + 7 * DAY)
  assert.equal(tickVeyrAffect(observed, deadline).curiosity, 64)
  assert.equal(tickVeyrAffect(observed, deadline + 2 * HOUR).curiosity, 58)
  assert.equal(tickVeyrAffect(one, deadline + 2 * HOUR).curiosity, 58)
  assert.equal(tickVeyrAffect(event, 1000 + AFFECT_IDLE_RELEASE_MS + HOUR).curiosity, 61)
})

test('later different and overlapping events keep independent bounded cohorts', () => {
  const first = transitionVeyrAffect(undefined, 'curious', 1000)
  const second = transitionVeyrAffect(first, 'curious', 1000)
  assert.deepEqual(second.protection.metrics.curiosity, { one: 14, two: 14 })
  const third = transitionVeyrAffect(second, 'playful', 1000)
  assert.deepEqual(third.protection.metrics.curiosity, { one: 14, two: 0 })
  assert.deepEqual(third.protection.metrics.playfulness, { one: 0, two: 14 })
  const later = tickVeyrAffect(third, 1000 + 2 * HOUR)
  assert.equal(later.curiosity, 72)
  assert.equal(later.playfulness, 59)
  const fourth = transitionVeyrAffect(third, null, 1000)
  assert.equal(fourth.curiosity, 77)
  assert.equal(fourth.playfulness, 59)
  const fifth = transitionVeyrAffect(fourth, null, 1000)
  assert.equal(fifth.playfulness, 59)
  assert.equal(transitionVeyrAffect(fifth, null, 1000).playfulness, 58)
})

test('stopped, truncated, unknown-terminal or failed replies cannot consume holds or report new events', () => {
  const state = transitionVeyrAffect(undefined, 'curious', 1000)
  for (const [finish, native] of [['length',''],['stop','max_tokens'],['',''],['tool_calls',''],['stop','content_filter']]) {
    assert.equal(isCompletedVeyrAffectReply(finish, native), false)
    const result = parseVeyrAffectReply('partial ⟦VA:e=warm⟧', state, { completed: false }, 1000 + DAY)
    assert.equal(result.visibleText, 'partial')
    assert.equal(result.event, null)
    assert.deepEqual(result.snapshot, state)
  }
  assert.equal(isCompletedVeyrAffectReply('stop'), true)
  assert.equal(isCompletedVeyrAffectReply('', 'end_turn'), true)
})

test('legacy snapshot upgrade uses existing age and completed-turn count without resetting history', () => {
  const old = { ...transitionVeyrAffect(undefined, 'curious', 1000) }
  delete old.protection
  old.turnsSinceEvent = 1
  assert.equal(tickVeyrAffect(old, 1000 + 7 * DAY).curiosity, 64)
  const one = transitionVeyrAffect(old, null, 1000 + DAY)
  assert.equal(one.curiosity, 64)
  assert.equal(tickVeyrAffect(one, 1000 + DAY + HOUR).curiosity, 61)
  assert.equal(tickVeyrAffect(old, 1000 + AFFECT_IDLE_RELEASE_MS + HOUR).curiosity, 61)
})

test('explicit changes can resolve a mood, and likes do not consume a completed reply', () => {
  const state = transitionVeyrAffect(undefined, 'guilty', 1000)
  const liked = applyVeyrLikeFeedback(state, 1, 1000 + HOUR)
  assert.deepEqual(liked.protection.metrics.moodIntensity, {one:0,two:30})
  const resolved = transitionVeyrAffect(liked, 'resolved', 1000 + HOUR)
  assert.equal(resolved.unresolved, false)
  assert.equal(resolved.mood, 'calm')
  assert.equal(resolved.moodIntensity, 42)
})
