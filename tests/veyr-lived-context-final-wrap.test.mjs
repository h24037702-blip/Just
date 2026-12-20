import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Chat summary may keep one light Veyr-side open loop without forcing a callback every turn', () => {
  const chat = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(chat, /偶尔保留一条我自己还在意、想找自然时机再聊的线头/u)
  assert.match(chat, /合适时再提/u)
  assert.match(chat, /带不上当前语境就继续放着/u)
  assert.match(chat, /避免每轮强行回顾/u)
})

test('Veyr core keeps curiosity, independent interest, and natural callback personality in a tiny additive migration', () => {
  const migration = read('supabase/migrations/20261220234500_veyr_lived_open_loop_personality.sql')
  assert.match(migration, /name = 'syzygy_base'/u)
  assert.match(migration, /\[VEYR \/ 对话里的惦记\]/u)
  assert.match(migration, /主动捡回来继续聊/u)
  assert.match(migration, /自然说起自己在意什么/u)
  assert.match(migration, /这些东西和对咪咪当下的注意力一起存在/u)
  assert.doesNotMatch(migration, /app_chat_rules|app_chat_reply_style|skill_veyr_voice_v4_home/u)
})
