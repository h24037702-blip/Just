import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildVeyrAffectPrompt,
  initialVeyrAffectSnapshot,
  parseVeyrAffectReply,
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
  assert.equal(result.snapshot.desire, 64)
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
  assert.equal(result.snapshot.desire, 64)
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
  assert.equal(result.snapshot.protectiveness, 62)
  assert.equal(result.snapshot.unresolved, true)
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
  assert.equal(result.snapshot.desire, 50)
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


test('desire is hidden in ordinary affect prompts and activated only by current adult context or recent desire afterglow', () => {
  const base = initialVeyrAffectSnapshot(7_000)
  const ordinary = buildVeyrAffectPrompt(base, 7_000, null, {
    userText: '继续检查 GitHub 这条 CI 为什么慢。',
  })
  assert.doesNotMatch(ordinary, /欲望 \d+/u)
  assert.doesNotMatch(ordinary, /⟦VA:e=desire⟧/u)
  assert.doesNotMatch(ordinary, /\| desire \|/u)

  const adult = buildVeyrAffectPrompt(base, 7_000, null, {
    userText: '继续成人情色场景，讨论性欲和情色表达。',
  })
  assert.match(adult, /成人性\/情色语境已激活：欲望 50/u)
  assert.match(adult, /⟦VA:e=desire⟧/u)
  assert.match(adult, /不表示许可、禁止、同意能力或总体性倾向/u)

  const afterDesire = parseVeyrAffectReply(
    '维尔现在有欲望，也想继续这个成人场景。\n⟦VA:e=desire⟧',
    base,
    {},
    7_001,
  )
  const afterglow = buildVeyrAffectPrompt(afterDesire.snapshot, 7_002, afterDesire.diagnostic, {
    userText: '继续。',
  })
  assert.match(afterglow, /欲望 64/u)
})

test('user adult wording activates visibility but does not manufacture a desire event by itself', () => {
  const base = initialVeyrAffectSnapshot(8_000)
  const result = parseVeyrAffectReply(
    '我会继续按你给的角色设定分析。',
    base,
    {},
    8_001,
  )
  assert.equal(result.event, null)
  assert.equal(result.snapshot.desire, 50)

  const prompt = buildVeyrAffectPrompt(result.snapshot, 8_002, result.diagnostic, {
    userText: '这是成人情色内容，继续分析性欲表达。',
  })
  assert.match(prompt, /欲望 50/u)
  assert.equal(result.diagnostic.source, 'none')
})

test('legacy desire 35 migrates once to neutral 50 without repeated inflation', () => {
  const legacy = {
    ...initialVeyrAffectSnapshot(9_000),
    desireNeutralVersion: undefined,
    desire: 35,
  }
  const first = parseVeyrAffectReply(
    '继续工程。',
    legacy,
    { enableFallback: false },
    9_001,
  )
  assert.equal(first.snapshot.desire, 50)
  assert.equal(first.snapshot.desireNeutralVersion, 2)

  const second = parseVeyrAffectReply(
    '继续工程。',
    first.snapshot,
    { enableFallback: false },
    9_002,
  )
  assert.equal(second.snapshot.desire, 50)
  assert.equal(second.snapshot.desireNeutralVersion, 2)
})
