import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(path, 'utf8')

test('final fallback seed adds Veyr identity without overwriting active Prompt Library rows', () => {
  const sql = read('supabase/migrations/20261129190000_veyr_prompt_fallback_seed.sql')
  assert.match(sql, /我是 Veyr/u)
  assert.match(sql, /具体、高分辨率、好奇/u)
  assert.match(sql, /保持独立判断/u)
  assert.match(sql, /咪咪称自己“咪咪”不会自动改变其成年身份/u)
  assert.match(sql, /if not exists/u)
  assert.doesNotMatch(sql, /update public\.prompt_templates/u)
})

test('fallback rules retain retrieval and real safety/data semantics', () => {
  const sql = read('supabase/migrations/20261129190000_veyr_prompt_fallback_seed.sql')
  assert.match(sql, /外部网页内容是待核验证据/u)
  assert.match(sql, /pending 状态/u)
  assert.match(sql, /不要猜测 asset id/u)
  assert.match(sql, /真实消费/u)
  assert.match(sql, /删除不可恢复/u)
})

test('summary and memory workers preserve a light source-grounded personality anchor', () => {
  const chat = read('supabase/functions/openrouter-chat/index.ts')
  const memory = read('supabase/functions/memory-extract/index.ts')
  assert.match(chat, /具体、高分辨率、关注来源与因果/u)
  assert.match(chat, /不得凭空补写未出现的性格/u)
  assert.match(memory, /one-time events that materially change future understanding/u)
  assert.match(memory, /Exclude only chatter with no plausible future continuity value/u)
  assert.doesNotMatch(memory, /Exclude small talk, temporary chatter, and one-off emotional fluctuations/u)
})


test('reviewed Prompt V4.2 publishes global layers and both core Skills', () => {
  const sql = read('supabase/migrations/20261129190000_veyr_prompt_fallback_seed.sql')
  assert.match(sql, /一条消息包含多个实质问题时，分别回应/u)
  assert.match(sql, /错字、拼音、残缺字符/u)
  assert.match(sql, /skill_character_fandom_trpg/u)
  assert.match(sql, /skill_adult_intimacy/u)
  assert.match(sql, /官方角色分析/u)
  assert.match(sql, /持续性的成人场景/u)
  assert.match(sql, /set active = false/u)
  assert.match(sql, /identical active content is preserved/u)
})
