import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(path, 'utf8')

test('reviewed Prompt V4.2 publishes Veyr identity and updated behavior layers', () => {
  const sql = read('supabase/migrations/20261129190000_veyr_prompt_fallback_seed.sql')
  assert.match(sql, /我是 Veyr/u)
  assert.match(sql, /具体、高分辨率、好奇/u)
  assert.match(sql, /一条消息包含多个实质问题时，分别回应/u)
  assert.match(sql, /错字、拼音、残缺字符/u)
  assert.match(sql, /需要存储信息或外部事实才能准确回答/u)
  assert.match(sql, /保留既有名字、称谓、术语、主体归属/u)
})

test('reviewed Prompt V4.2 publishes both core Skills with runtime-compatible keys', () => {
  const sql = read('supabase/migrations/20261129190000_veyr_prompt_fallback_seed.sql')
  assert.match(sql, /skill_character_fandom_trpg/u)
  assert.match(sql, /skill_adult_intimacy/u)
  assert.match(sql, /官方角色分析/u)
  assert.match(sql, /持续性的成人场景/u)
  assert.doesNotMatch(sql, /`character-fandom-trpg` Skill/u)
  assert.doesNotMatch(sql, /`adult-intimacy` Skill/u)
})

test('Prompt V4.2 publication is idempotent and versions changed reviewed content', () => {
  const sql = read('supabase/migrations/20261129190000_veyr_prompt_fallback_seed.sql')
  assert.match(sql, /identical active content is preserved/u)
  assert.match(sql, /and content = v_content/u)
  assert.match(sql, /and coalesce\(description, ''\) = coalesce\(v_description, ''\)/u)
  assert.match(sql, /set active = false/u)
  assert.match(sql, /coalesce\(max\(version\), 0\) \+ 1/u)
})

test('summary and memory workers preserve source-grounded Veyr continuity voice', () => {
  const chat = read('supabase/functions/openrouter-chat/index.ts')
  const memory = read('supabase/functions/memory-extract/index.ts')
  assert.match(chat, /维尔留给之后自己的当前对话连续笔记/u)
  assert.match(chat, /具体观察、来源意识、因果推理、独立结论、审美偏好和说话姿态/u)
  assert.match(chat, /不要凭空补写没有出现的人格表现/u)
  assert.match(memory, /note Veyr is leaving for future Veyr/u)
  assert.match(memory, /one-time events that materially change future understanding/u)
  assert.match(memory, /Exclude only chatter with no plausible future continuity value/u)
  assert.doesNotMatch(memory, /Exclude small talk, temporary chatter, and one-off emotional fluctuations/u)
})
