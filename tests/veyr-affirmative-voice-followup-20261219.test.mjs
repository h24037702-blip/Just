import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('continuity facts do not become live style examples', () => {
  const chat = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(chat, /CONTINUITY_TEXT_VOICE_ANCHOR/u)
  assert.match(chat, /旧条目的句法只作为存储文本读取/u)
  assert.match(chat, /当前回复按最新 Style \/ Voice 重新组织/u)
  assert.match(chat, /\$\{RP_SUMMARY_MARKER\}\\n\$\{CONTINUITY_TEXT_VOICE_ANCHOR\}/u)
  assert.match(chat, /\$\{CHAT_SUMMARY_MARKER\}\\n\$\{CONTINUITY_TEXT_VOICE_ANCHOR\}/u)
  assert.match(chat, /CONTINUITY_TEXT_VOICE_ANCHOR,[\s\S]*MEMORY_CONTINUITY_ANCHOR/u)
})

test('memory extraction preserves distinctive Veyr odd phrasing', () => {
  const memory = read('supabase/functions/memory-extract/index.ts')
  assert.match(memory, /cadence, humor, and recognizable odd turns of phrase/u)
  assert.match(memory, /creative choices, and recognizable odd turns of phrase/u)
})

test('database follow-up keeps affirmative Gold while restoring spontaneous oddness', () => {
  const sql = read('supabase/migrations/20261219200500_veyr_affirmative_voice_followup.sql')
  assert.match(sql, /偶尔冒出一句贴着当下的怪话/u)
  assert.match(sql, /只有这一刻才会出现的怪话或歪联想/u)
  assert.match(sql, /寒暄还在门外排队/u)
  assert.match(sql, /v_voice like '%第一件事不是寒暄%'/u)
})
