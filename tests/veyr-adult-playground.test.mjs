import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  ADULT_KINKS,
  ADULT_POSITIONS,
  ADULT_SCENE_PACKS,
  createAdultPlayParticipant,
  runAdultPlayRound,
  runAdultPlayRounds,
} from '../src/lib/adultPlaygroundEngine.ts'

const read = (path) => readFileSync(path, 'utf8')

const fixedRandom = (...values) => {
  let index = 0
  return () => {
    const value = values[index % values.length]
    index += 1
    return value
  }
}

test('Adult Playground has a substantial preset kink pool and scene packs', () => {
  assert.ok(ADULT_KINKS.length >= 20)
  assert.ok(ADULT_SCENE_PACKS.length >= 5)
  assert.ok(ADULT_POSITIONS.length >= 6)
  assert.ok(ADULT_KINKS.some((item) => item.key === 'oral'))
  assert.ok(ADULT_KINKS.some((item) => item.key === 'penetration'))
  assert.ok(ADULT_KINKS.some((item) => item.key === 'ejaculation'))
  assert.ok(ADULT_KINKS.some((item) => item.key === 'group_attention'))
})

test('one mechanical round changes participant state without any model call', () => {
  const veyr = createAdultPlayParticipant('veyr', '维尔', 'veyr')
  const mimi = createAdultPlayParticipant('mimi', '咪咪', 'user')
  const event = runAdultPlayRound([veyr, mimi], {
    roundNo: 1,
    scenePackId: 'bedroom',
    kinkPool: ['oral'],
    baseIntensity: 2,
    random: fixedRandom(0.05, 0.7, 0.2, 0.5),
  })
  assert.equal(event.roundNo, 1)
  assert.equal(event.kinkKey, 'oral')
  assert.equal(event.targetIds.length, 1)
  assert.match(event.mechanicalLog, /口交/u)
  assert.notDeepEqual(event.stateAfter, event.stateBefore)
  assert.ok(event.stateAfter.some((item) => item.metrics.pleasure > event.stateBefore.find((before) => before.id === item.id).metrics.pleasure))
})

test('kink weight zero is a hard boundary and cannot be selected', () => {
  const veyr = createAdultPlayParticipant('veyr', '维尔', 'veyr', { kinkWeights: { oral: 0 } })
  const mimi = createAdultPlayParticipant('mimi', '咪咪', 'user', { kinkWeights: { oral: 1 } })
  assert.throws(() => runAdultPlayRound([veyr, mimi], {
    roundNo: 1,
    scenePackId: 'bedroom',
    kinkPool: ['oral'],
    baseIntensity: 2,
    random: fixedRandom(0.2),
  }), /没有共同允许的 kink/u)
})

test('position is an independent roll layer and custom positions can be forced', () => {
  const a = createAdultPlayParticipant('a', 'A', 'custom', { kinkWeights: { custom_play: 1 } })
  const b = createAdultPlayParticipant('b', 'B', 'custom', { kinkWeights: { custom_play: 1 } })
  const event = runAdultPlayRound([a, b], {
    roundNo: 2,
    scenePackId: 'bedroom',
    kinkPool: ['custom_play'],
    customKinks: [{ key: 'custom_play', label: '自定义玩法', defaultWeight: 1 }],
    customPositions: [{ key: 'custom_position', label: '自定义复合体位' }],
    positionPool: ['custom_position'],
    forcedPositionKey: 'custom_position',
    baseIntensity: 2,
    random: fixedRandom(0.2, 0.7, 0.4, 0.5),
  })
  assert.match(event.mechanicalLog, /自定义玩法/u)
  assert.match(event.mechanicalLog, /体位 自定义复合体位/u)
})

test('five-round auto mode chains the previous round state into the next', () => {
  const events = runAdultPlayRounds([
    createAdultPlayParticipant('a', 'A', 'custom'),
    createAdultPlayParticipant('b', 'B', 'custom'),
    createAdultPlayParticipant('c', 'C', 'custom'),
  ], {
    startRound: 3,
    count: 5,
    scenePackId: 'party',
    kinkPool: ['oral','group_attention','double_team'],
    baseIntensity: 3,
    random: fixedRandom(0.12, 0.88, 0.31, 0.74, 0.43, 0.66),
  })
  assert.equal(events.length, 5)
  assert.deepEqual(events.map((event) => event.roundNo), [3,4,5,6,7])
  for (let index = 1; index < events.length; index++) {
    assert.deepEqual(events[index].stateBefore, events[index - 1].stateAfter)
  }
})

test('Adult Playground is wired from Home to route, persistence, model narration and release migration', () => {
  const app = read('src/App.tsx')
  const home = read('src/pages/HomePage.tsx')
  const layout = read('src/storage/homeLayout.ts')
  const page = read('src/pages/AdultPlaygroundPage.tsx')
  const storage = read('src/storage/adultPlayground.ts')
  const release = read('scripts/veyr-remote-release.sh')
  const migration = read('supabase/migrations/20261203020000_veyr_adult_playground.sql')

  assert.match(app, /AdultPlaygroundPage/u)
  assert.match(app, /path="\/adult-play"/u)
  assert.match(home, /id: "adult-play", defaultEmoji: "🔥", label: "成人游戏", route: "\/adult-play"/u)
  assert.match(home, /case '\/adult-play': void import\('\.\/AdultPlaygroundPage'\)/u)
  assert.match(layout, /VEYR_HOME_LAYOUT_VERSION = 10/u)
  assert.match(layout, /hasAdultPlay/u)
  assert.match(page, /runAdultPlayRounds/u)
  assert.match(page, /module: 'adult-play'/u)
  assert.match(page, /providerId: providerId \|\| undefined/u)
  assert.match(page, /providerId: providerId \|\| null/u)
  assert.match(page, /allEnabledModelRecords/u)
  assert.match(page, /成人游戏模型 \/ Provider/u)
  assert.match(page, /listVeyrPreferences/u)
  assert.match(page, /loadVeyrSelfProfile/u)
  assert.match(page, /fetchRpSessions/u)
  assert.match(page, /fetchRpNpcCards/u)
  assert.match(page, /只复制到本局，不改原 RP/u)
  assert.match(page, /咪咪的回合/u)
  assert.match(page, /发送并推进/u)
  assert.match(page, /重骰本轮/u)
  assert.match(page, /编辑叙述/u)
  assert.match(page, /adult_turn_log/u)
  assert.match(page, /adult_custom_positions/u)
  assert.match(page, /adult_system_prompt/u)
  assert.match(page, /adult_rolling_summary/u)
  assert.match(page, /adult_summary_through_round/u)
  assert.match(page, /AI 实际读取的 Prompt/u)
  assert.match(page, /普通 Chat Prompt Suite/u)
  assert.match(page, /ADULT PLAYGROUND ROLLING SUMMARY/u)
  assert.match(page, /latestRound - 8/u)
  assert.doesNotMatch(page, /upsertVeyrPreference|saveVeyrSelfProfile|updateRp/u)
  assert.match(storage, /adult_play_sessions/u)
  assert.match(storage, /adult_play_events/u)
  assert.match(release, /20261203020000_veyr_adult_playground\.sql/u)
  assert.match(migration, /provider_id uuid references public\.llm_providers/u)
  assert.match(migration, /idx_adult_play_events_session_round_unique/u)
  assert.match(migration, /writes back to preferences|never auto-promotes game events into relationship preferences/u)
})

test('Adult Playground isolates context by participant source', () => {
  const page = read('src/pages/AdultPlaygroundPage.tsx')
  assert.match(page, /sourceType === 'veyr'/u)
  assert.match(page, /sourceType === 'user'/u)
  assert.match(page, /local_character_profile/u)
  assert.match(page, /user_background/u)
  assert.match(page, /Veyr preferences:/u)
  assert.match(page, /User preferences:/u)
  assert.match(page, /SHARED_VEYR_USER_PREFERENCES/u)
  assert.match(page, /RP ROOM WORLDBOOK/u)
  assert.match(page, /本局角色设定/u)
  assert.doesNotMatch(page, /buildVeyrSelfContext\(user\.id/u)
})

test('Adult Playground defaults the adult continuity skill and reviews generic refusal drafts once', () => {
  const page = read('src/pages/AdultPlaygroundPage.tsx')
  assert.match(page, /DEFAULT_ADULT_PLAY_SKILL_NAMES = \['skill_adult_intimacy'\]/u)
  assert.ok(page.includes('useState<string[]>([...DEFAULT_ADULT_PLAY_SKILL_NAMES])'))
  assert.match(page, /hasStoredSkillSelection/u)
  assert.match(page, /ADULT PLAYGROUND RUNTIME GUARD/u)
  assert.match(page, /不赋予任何参与者 Veyr 人格/u)
  assert.match(page, /ADULT PLAYGROUND RESPONSE REVIEW/u)
  assert.match(page, /不构成产品限制、Provider 限制或上游拒绝的证据/u)
  assert.match(page, /isLikelyGenericAdultPlayRefusal/u)
  assert.match(page, /ADULT PLAYGROUND TURN CONTINUITY/u)
  assert.match(page, /continuitySystemPrompt/u)
  assert.match(page, /refusalReviewPrompt/u)
  assert.match(page, /已经建立的成人虚构场景的连续回合/u)
  assert.match(page, /若确有 Provider 级限制，只收窄到具体受限部分/u)
  assert.match(page, /requestNarration\(refusalReviewPrompt\)/u)
  assert.match(page, /自动做一次范围复核/u)
})

test('Adult Playground remains isolated from Novel and RP storage scopes', () => {
  const page = read('src/pages/AdultPlaygroundPage.tsx')
  const migration = read('supabase/migrations/20261203020000_veyr_adult_playground.sql')
  const contextContract = read('supabase/functions/openrouter-chat/context-contract.ts')
  assert.doesNotMatch(page, /NovelBook|NovelPage|RpRoomPage|updateNovel|createRp/u)
  assert.doesNotMatch(migration, /novel_books|rp_sessions|rp_npc/u)
  assert.match(contextContract, /return !payload\.module \|\| payload\.module === 'chitchat'/u)
})
