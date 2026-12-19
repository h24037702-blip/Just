import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('model-facing memory injection carries Veyr own-continuity framing instead of dossier framing', () => {
  const chat = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(chat, /const MEMORY_CONTINUITY_ANCHOR/u)
  assert.match(chat, /维尔连续记忆/u)
  assert.match(chat, /当作自己已经拥有的上下文来吸收/u)
  assert.match(chat, /const CONTINUITY_TEXT_VOICE_ANCHOR/u)
  assert.match(chat, /旧条目的句法只作为存储文本读取/u)
  assert.match(chat, /当前回复按最新 Style \/ Voice 重新组织/u)
  assert.match(chat, /若条目以“我”书写，“我”指 Veyr/u)
  assert.match(chat, /【已确认记忆】/u)
  assert.match(chat, /【待审记忆，仅作线索】/u)
})

test('pending memories remain model-facing, tentative, and full-corpus searchable', () => {
  const chat = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(chat, /type MemorySearchStatus = 'confirmed' \| 'pending'/u)
  assert.match(chat, /veyr_memory_search_hybrid/u)
  assert.match(chat, /searchMemoryHybrid[\s\S]*?'confirmed'/u)
  assert.match(chat, /searchMemoryHybrid[\s\S]*?'pending'/u)
  assert.doesNotMatch(chat, /fetchMemoriesByStatus/u)
  assert.doesNotMatch(chat, /limit=50/u)
  assert.match(chat, /Pending 条目提供连续性线索/u)
  assert.match(chat, /const MEMORY_PENDING_INJECT_LIMIT = 4/u)
  assert.match(chat, /const MEMORY_FALLBACK_PENDING_LIMIT = 2/u)
})

test('confirmed fallback is bounded to four while relevance limit remains ten', () => {
  const chat = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(chat, /const MEMORY_CONFIRMED_INJECT_LIMIT = 10/u)
  assert.match(chat, /const MEMORY_FALLBACK_CONFIRMED_LIMIT = 4/u)
  assert.doesNotMatch(chat, /const MEMORY_FALLBACK_CONFIRMED_LIMIT = 5/u)
})

test('memory extraction and merge preserve Veyr perspective, relationship texture and attribution', () => {
  const extract = read('supabase/functions/memory-extract/index.ts')
  assert.match(extract, /note Veyr is leaving for future Veyr/u)
  assert.match(extract, /written from Veyr's established continuity perspective/u)
  assert.match(extract, /Preserve established names, subject identities, relationship terms/u)
  assert.match(extract, /"我" may be used for Veyr/u)
  assert.match(extract, /warmth, humor, friction, intimacy/u)
  assert.match(extract, /Lived interaction stays in concrete relationship language/u)
  assert.match(extract, /legacy summary or older memory written in third-person/u)
  assert.match(extract, /legacy summary or older memory written in third-person/u)
  assert.match(extract, /preserving their established Veyr perspective and relationship voice/u)
  assert.match(extract, /Missing identity information, relationship labels, feelings, motives, and personality traits remain explicitly unknown/u)
})

test('memory worker keeps machine JSON separate from the human continuity voice inside items', () => {
  const extract = read('supabase/functions/memory-extract/index.ts')
  assert.match(extract, /The JSON wrapper is machine-facing/u)
  assert.match(extract, /Every string inside "items" is a note Veyr is leaving for future Veyr/u)
  assert.match(extract, /task_checkpoints is a neutral machine-facing field/u)
  assert.match(extract, /Return ONLY valid JSON/u)
})
