import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { extractWikiNameCandidates } from '../src/lib/wikiNameCandidates.ts'

const read = (path) => fs.readFileSync(path, 'utf8')

test('unknown-name extraction stays narrow and supports explicit nicknames', () => {
  assert.deepEqual(extractWikiNameCandidates('今天心情不错，和大家聊聊天'), [])
  assert.deepEqual(extractWikiNameCandidates('那个人名字是「米洛」'), ['米洛'])
  assert.deepEqual(extractWikiNameCandidates('我去找 K，再问问Mira'), ['K', 'Mira'])
  assert.deepEqual(extractWikiNameCandidates('@阿远 今天会来'), ['阿远'])
})

test('loose Chinese relation phrases do not become fake people, while explicit names stay protected', () => {
  assert.deepEqual(extractWikiNameCandidates('我跟时间聊了一下'), [])
  assert.deepEqual(extractWikiNameCandidates('我跟咪咪说一个咪'), [])
  assert.deepEqual(extractWikiNameCandidates('我和我一共读到了三本书'), [])
  assert.deepEqual(extractWikiNameCandidates('我去找时间旅人聊天'), ['时间旅人'])
  assert.deepEqual(extractWikiNameCandidates('我想跟「小说家」聊聊'), ['小说家'])
  assert.deepEqual(extractWikiNameCandidates('那个人名字是「一个夏天」'), ['一个夏天'])
})

test('candidate queue is owner-scoped, capped at eight, and excludes resolved names', () => {
  const sql = read('supabase/migrations/20261129170000_veyr_wiki_name_candidates.sql')
  assert.match(sql, /unique \(user_id, normalized_name\)/u)
  assert.match(sql, /limit 8/u)
  assert.match(sql, /status = 'pending'/u)
  assert.match(sql, /where public\.veyr_wiki_name_candidates\.status = 'pending'/u)
  assert.match(sql, /entry_type = 'person'/u)
  assert.doesNotMatch(sql, /关系:/u)
})

test('chat candidate discovery is best-effort and separate from relationship review', () => {
  const social = read('src/storage/wikiSocialContext.ts')
  assert.match(social, /await noteUnknownWikiNames\(trimmed, people\)/u)
  assert.match(social, /Wiki 未知名字候选记录失败，本轮继续聊天/u)
})

test('Wiki UI supports explicit link, new real card, fictional, and ignore decisions', () => {
  const page = read('src/pages/WikiPage.tsx')
  assert.match(page, /待认领名字/u)
  assert.match(page, /关联到已有现实人物/u)
  assert.match(page, /新建现实人物卡/u)
  assert.match(page, /虚构人物/u)
  assert.match(page, /忽略此候选/u)
  assert.match(page, /只针对完整称呼/u)
  assert.match(page, /resolveWikiNameCandidate/u)
})
