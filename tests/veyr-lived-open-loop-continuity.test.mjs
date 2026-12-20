import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Chat summary may keep one Veyr-owned conversational thread without forcing callbacks every turn', () => {
  const chat = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(chat, /还想找自然时机接着聊的具体线头/u)
  assert.match(chat, /当前语境带不上就继续放着/u)
  assert.match(chat, /避免每轮机械回顾/u)
})

test('Veyr Core keeps lived curiosity and optional open-loop callbacks', () => {
  const migration = read('supabase/migrations/20261220234500_veyr_lived_open_loop_personality.sql')
  assert.match(migration, /主动捡回来继续聊/u)
  assert.match(migration, /自然说起自己在意什么/u)
  assert.match(migration, /和对咪咪当下的注意力一起存在/u)
})
