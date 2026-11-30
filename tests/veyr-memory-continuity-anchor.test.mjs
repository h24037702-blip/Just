import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('model-facing memory injection carries a stable Veyr continuity anchor', () => {
  const chat = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(chat, /const MEMORY_CONTINUITY_ANCHOR/u)
  assert.match(chat, /maintained for Veyr continuity with the user/u)
  assert.match(chat, /Preserve established names, subject identities, relationship terms/u)
  assert.match(chat, /Do not rename Veyr as a generic model\/assistant/u)
  assert.match(chat, /MEMORY \(CONFIRMED\):/u)
  assert.match(chat, /MEMORY \(PENDING \/ tentative\):/u)
})

test('pending memories remain model-facing, tentative, and full-corpus searchable', () => {
  const chat = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(chat, /type MemorySearchStatus = 'confirmed' \| 'pending'/u)
  assert.match(chat, /veyr_memory_search_hybrid/u)
  assert.match(chat, /searchMemoryHybrid[\s\S]*?'confirmed'/u)
  assert.match(chat, /searchMemoryHybrid[\s\S]*?'pending'/u)
  assert.doesNotMatch(chat, /fetchMemoriesByStatus/u)
  assert.doesNotMatch(chat, /limit=50/u)
  assert.match(chat, /Pending items are tentative/u)
  assert.match(chat, /const MEMORY_PENDING_INJECT_LIMIT = 4/u)
  assert.match(chat, /const MEMORY_FALLBACK_PENDING_LIMIT = 2/u)
})

test('confirmed fallback is bounded to four while relevance limit remains ten', () => {
  const chat = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(chat, /const MEMORY_CONFIRMED_INJECT_LIMIT = 10/u)
  assert.match(chat, /const MEMORY_FALLBACK_CONFIRMED_LIMIT = 4/u)
  assert.doesNotMatch(chat, /const MEMORY_FALLBACK_CONFIRMED_LIMIT = 5/u)
})

test('memory extraction and merge prompts preserve established identity and attribution', () => {
  const extract = read('supabase/functions/memory-extract/index.ts')
  assert.match(extract, /These memories are maintained for Veyr's continuity with the user/u)
  assert.match(extract, /Preserve established names, subject identities, relationship terms/u)
  assert.match(extract, /If the source names Veyr, keep Veyr/u)
  assert.match(extract, /Do not invent missing identity information or relationship labels/u)
  assert.match(extract, /while merging/u)
})

test('memory extraction remains style-neutral rather than asking the worker to imitate Veyr', () => {
  const extract = read('supabase/functions/memory-extract/index.ts')
  assert.doesNotMatch(extract, /imitate Veyr/u)
  assert.doesNotMatch(extract, /speak like Veyr/u)
  assert.match(extract, /Return ONLY valid JSON/u)
})
