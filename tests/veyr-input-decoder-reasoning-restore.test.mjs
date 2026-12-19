import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Input Decoder exposes the recovered cause model and fixed inference order', () => {
  const decoder = read('src/lib/inputDecoder.ts')
  assert.match(decoder, /current topic\/task/u)
  assert.match(decoder, /sentence syntax and local semantics/u)
  assert.match(decoder, /recent confirmed context/u)
  assert.match(decoder, /H-specific confirmed input patterns/u)
  assert.match(decoder, /mechanical keyboard \/ IME \/ pinyin reconstruction/u)
  assert.match(decoder, /confirmed > probable > candidate > one-off/u)
  assert.match(decoder, /revisit the decoding assumption first/u)
  assert.match(decoder, /2–4 materially different concise candidates/u)
  assert.match(decoder, /counts as direct relational speech/u)
  assert.match(decoder, /affirmative-first reasoning prose/u)
})

test('ordinary and minimal Chat both receive the recovered decoder reasoning layer', () => {
  const migration = read('supabase/migrations/20261130150000_veyr_input_decoder_reasoning_restore.sql')
  assert.match(migration, /app_chat_rules/u)
  assert.match(migration, /veyr_minimal_rules/u)
  assert.match(migration, /当前主题 \/ 当前任务/u)
  assert.match(migration, /confirmed \/ probable \/ candidate \/ one-off/u)
  assert.match(migration, /解释失败时先怀疑自己的解码假设/u)
  assert.match(migration, /单独称呼“维尔”本身不构成歧义/u)
})
