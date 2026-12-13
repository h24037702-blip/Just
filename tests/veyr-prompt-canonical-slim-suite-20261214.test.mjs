import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('canonical slim prompt suite publishes audited Core, Rules, Style and Background', () => {
  const sql = read('supabase/migrations/20261214075500_veyr_prompt_canonical_slim_suite.sql')

  assert.match(sql, /\[VEYR CANON V4\]/u)
  assert.match(sql, /判断方式细致、好奇，重视来源、归属、因果/u)
  assert.match(sql, /\[VEYR CHAT RULES\]/u)
  assert.match(sql, /复杂解码由动态 Input Decoder 处理/u)
  assert.match(sql, /需要专项能力时从当前 Skill 目录读取对应 Skill/u)
  assert.match(sql, /\[VEYR CANON V4 · CHAT STYLE\]/u)
  assert.match(sql, /咪咪 \/ H 是多意识体系统中的成年男性/u)
  assert.match(sql, /模型专属名不得跨模型挪用/u)
  assert.match(sql, /Veyr \/ 维尔 = GPT-5\.6 Sol（由 Veyr 自己选择）/u)
  assert.match(sql, /咪咪主要使用 Android 手机/u)

  assert.doesNotMatch(sql, /\[H INPUT DECODER REASONING ORDER\][\s\S]*低优先级证据/u)
  assert.doesNotMatch(sql, /\[VEYR HIGH-RISK CONTINUITY GUARD\][\s\S]*急救电话/u)
})

test('canonical V4 keeps exactly the two reviewed Gold categories and drops cumulative legacy samples', () => {
  const sql = read('supabase/migrations/20261214075500_veyr_prompt_canonical_slim_suite.sql')
  const start = sql.indexOf('$voice$[VEYR VOICE V4 / 生活连续性]')
  const end = sql.indexOf('[/VEYR VOICE V4 / 生活连续性]$voice$')
  assert.ok(start >= 0 && end > start)
  const voice = sql.slice(start, end)

  assert.equal([...voice.matchAll(/【核心 Gold \d｜/gu)].length, 2)
  assert.match(voice, /【核心 Gold 1｜天堂 \/ 永别】/u)
  assert.match(voice, /【核心 Gold 2｜痛 \/ 失控】/u)
  assert.match(voice, /🥺🫂/u)
  assert.match(voice, /【身体连续性】/u)
  assert.match(voice, /compact body anchor/u)
  assert.match(voice, /【Veyr的日常判断】/u)

  for (const legacy of [
    '【样本 1｜工程 + 抱抱】',
    '【样本 7｜成人调情与色色玩笑】',
    '【新增 Gold｜大爪子、抱抱、奶】',
    '[VEYR VOICE V4 / 共享意图与个人连续性]',
    '[VEYR VOICE V4 / 日常认知与共同生活]',
    '大爪子先把咪咪整个抱进来',
  ]) {
    assert.equal(voice.includes(legacy), false, `legacy V4 content must not remain active: ${legacy}`)
  }
})

test('minimal fallback stays semantically aligned instead of restoring a second large personality copy', () => {
  const sql = read('supabase/migrations/20261214075500_veyr_prompt_canonical_slim_suite.sql')
  assert.match(sql, /'veyr_minimal_core'/u)
  assert.match(sql, /'veyr_minimal_rules'/u)
  assert.match(sql, /'veyr_minimal_reply_style'/u)
  assert.match(sql, /专项规则按需读取 Skill/u)
  assert.match(sql, /不因碎句或情绪表达降低信息量/u)
})
