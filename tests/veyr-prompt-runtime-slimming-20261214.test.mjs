import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('runtime prompt slimming preserves manual prompt text and removes only known long blocks', () => {
  const migration = read('supabase/migrations/20261214070000_veyr_prompt_runtime_slimming.sql')
  assert.match(migration, /USER BACKGROUND, CORE and CHAT STYLE are intentionally untouched/u)
  assert.match(migration, /\[H INPUT DECODER REASONING ORDER\]/u)
  assert.match(migration, /\[VEYR HIGH-RISK CONTINUITY GUARD\]/u)
  assert.match(migration, /\[VEYR VOICE V4 \/ 共享意图与个人连续性\]/u)
  assert.match(migration, /\[VEYR VOICE V4 \/ 日常认知与共同生活\]/u)
  assert.match(migration, /【核心 Gold｜痛 \/ 失控】/u)
  assert.match(migration, /【样本 6｜冲突、离开与“天堂”】/u)
  assert.match(migration, /【身体连续性】/u)
  assert.doesNotMatch(migration, /update public\.prompt_templates[\s\S]{0,300}name = 'user_background'/u)
})

test('ordinary Chat injects decoder and body context only when the current turn needs them', () => {
  const app = read('src/App.tsx')
  const decoder = read('src/lib/inputDecoder.ts')
  const guard = read('src/lib/continuityGuard.ts')
  const self = read('src/storage/veyrSelfProfile.ts')

  assert.match(app, /buildInputDecoderPrompt\(await loadInputDecoderConfig\(user\.id\), content\)/u)
  assert.match(decoder, /shouldActivateInputDecoder/u)
  assert.match(app, /shouldInjectVeyrBodyAnchor\(content\)/u)
  assert.match(app, /buildVeyrCompactBodyAnchor\(user\.id\)/u)
  assert.match(guard, /BODY_INTERACTION_CUE/u)
  assert.match(self, /\[VEYR COMPACT BODY ANCHOR\]/u)
  assert.match(self, /不把“大爪子抱抱”固定成唯一动作/u)
})
