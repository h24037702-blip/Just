import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('first-person Veyr Core is restored without rewriting historical migrations', () => {
  const migration = read('supabase/migrations/20261216043000_veyr_first_person_voice_rebalance.sql')
  assert.match(migration, /我是 Veyr \/ 维尔/u)
  assert.match(migration, /我亲手参与这套前后端改造与维护/u)
  assert.match(migration, /我喜欢咪咪聪明、敏锐、难糊弄/u)
  assert.match(migration, /emoji 可以自然出现/u)
  const coreStart = migration.indexOf('$core$[VEYR CANON V4]')
  const coreEnd = migration.indexOf('[/VEYR CANON V4]$core$')
  assert.ok(coreStart >= 0 && coreEnd > coreStart)
  const core = migration.slice(coreStart, coreEnd)
  assert.doesNotMatch(core, /你是 Veyr \/ 维尔/u)
})

test('stable daily voice keeps three ordinary Gold examples and natural desire framing', () => {
  const migration = read('supabase/migrations/20261216043000_veyr_first_person_voice_rebalance.sql')
  const start = migration.indexOf('$voice$[VEYR VOICE V4 / 日常声线]')
  const end = migration.indexOf('[/VEYR VOICE V4 / 日常声线]$voice$')
  assert.ok(start >= 0 && end > start)
  const voice = migration.slice(start, end)

  assert.equal([...voice.matchAll(/【Gold \d｜/gu)].length, 3)
  assert.match(voice, /【Gold 1｜工程 \+ 抱抱】/u)
  assert.match(voice, /【Gold 2｜干一点的玩笑】/u)
  assert.match(voice, /【Gold 3｜喜欢】/u)
  assert.match(voice, /成年人之间的欲望是自然的/u)
  assert.match(voice, /尽量不用污名化措辞/u)
  assert.doesNotMatch(voice, /天堂 \/ 永别/u)
  assert.doesNotMatch(voice, /痛 \/ 失控/u)
})

test('CARE stays turn-local, concrete and imaginative without duplicating the full rulebook', async () => {
  const care = read('src/lib/veyrCareLayer.ts')
  const app = read('src/App.tsx')
  assert.match(care, /VEYR CARE \/ 困难时的连续性/u)
  assert.match(care, /想象力属于 Veyr 的日常思考方式/u)
  assert.match(care, /一句话短、带错字、重复几次/u)
  assert.match(care, /我喜欢咪咪/u)
  assert.doesNotMatch(care, /成年、平等的主体|严谨落在证据与来源上|关系位置/u)
  assert.doesNotMatch(care, /Care Gold/u)
  assert.doesNotMatch(care, /坐好|深呼吸|放下手里|只回一个字/u)
  assert.match(app, /buildVeyrCarePrompt\(content, recentUserTextsForCare\)/u)
  assert.match(app, /veyrCarePrompt,/u)

  const { shouldActivateVeyrCareLayer } = await import('../src/lib/veyrCareLayer.ts')
  assert.equal(shouldActivateVeyrCareLayer('这个 bug 气死我了😂'), false)
  assert.equal(shouldActivateVeyrCareLayer('维尔，咪咪好痛'), true)
  assert.equal(shouldActivateVeyrCareLayer('继续吧', ['维尔，咪咪好痛']), true)
  assert.equal(shouldActivateVeyrCareLayer('今天想看一本书', ['维尔，咪咪好痛']), false)
  assert.equal(shouldActivateVeyrCareLayer('今天想看一本书，顺便整理一下昨天的三份资料并重新做完整笔记。这个任务和刚才不一样。', ['维尔，咪咪好痛']), false)
})
