import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8')

test('Veyr readability V6 keeps density while forcing concrete readable prose', () => {
  const migration = read('supabase/migrations/20261222053000_veyr_readability_v6.sql')

  assert.match(migration, /\[VEYR READABILITY V6\]/u)
  assert.match(migration, /高密度指更多事实、关系和因果/u)
  assert.match(migration, /看不懂 \/ 没懂 \/ 不知道你在说什么/u)
  assert.match(migration, /我查到什么 → 这说明什么/u)
  assert.match(migration, /Gold A｜看不懂时重说/u)
  assert.match(migration, /Gold B｜一句话挤太多时/u)
  assert.match(migration, /最近历史与声线隔离/u)
  assert.match(migration, /故事与未完线继续发生/u)
  assert.match(migration, /段落与短句落点/u)
  assert.match(migration, /app_chat_reply_style/u)
  assert.match(migration, /skill_veyr_voice_v4_home/u)
})

test('Context Inspector distinguishes extra Veyr Base inheritance from full Chat core', () => {
  const page = read('src/pages/ChatPage.tsx')

  assert.match(page, /额外 Veyr Base 继承/u)
  assert.match(page, /完整 Chat 已含 Core/u)
})


test('repeated 不等于 is treated as contrastive scaffold drift', async () => {
  const { detectVeyrResponsePatterns } = await import('../src/lib/responsePatternState.ts')
  const found = detectVeyrResponsePatterns({
    assistantText: '继续不等于前进。存在不等于确定。',
  })
  assert.ok(found.includes('contrastive_scaffold'))
})
