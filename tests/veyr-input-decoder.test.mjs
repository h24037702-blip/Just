import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Input Decoder keeps a tiny shared config in user_settings without a new table', () => {
  const migration = read('supabase/migrations/20261130114000_veyr_input_decoder_config.sql')
  const storage = read('src/storage/inputDecoder.ts')
  assert.match(migration, /alter table public\.user_settings/u)
  assert.match(migration, /input_decoder_config jsonb/u)
  assert.doesNotMatch(migration, /create table/u)
  assert.match(storage, /CACHE_TTL_MS = 5 \* 60 \* 1000/u)
  assert.match(storage, /confirmed_patterns/u)
  assert.match(storage, /candidate_patterns/u)
  assert.match(storage, /disabled_patterns/u)
})

test('shared decoder models fragmented H input as candidates instead of silently hard-learning it', () => {
  const decoder = read('src/lib/inputDecoder.ts')
  assert.match(decoder, /Preserve the raw user wording/u)
  assert.match(decoder, /unconverted pinyin/u)
  assert.match(decoder, /sh→s/u)
  assert.match(decoder, /ing→in/u)
  assert.match(decoder, /2–4 concise candidates labeled A\/B\/C/u)
  assert.match(decoder, /addInputDecoderCandidate/u)
  assert.match(decoder, /confirmInputDecoderCandidate/u)
  assert.match(decoder, /disableInputDecoderPattern/u)
})

test('Chat send and Context Inspector share the same decoder layer', () => {
  const app = read('src/App.tsx')
  assert.match(app, /loadInputDecoderConfig/u)
  assert.match(app, /buildInputDecoderPrompt/u)
  assert.match(app, /\[H INPUT DECODER\]/u)
  const count = (app.match(/loadInputDecoderConfig\(user\?\.id\)/gu) ?? []).length
  assert.ok(count >= 2)
})
