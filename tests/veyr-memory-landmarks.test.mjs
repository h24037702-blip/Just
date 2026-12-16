import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Landmark is group-local metadata and never prompt text', () => {
  const migration = read('supabase/migrations/20261216184500_veyr_memory_group_landmarks.sql')
  const storage = read('src/storage/memoryGroups.ts')
  const page = read('src/pages/MemoryVaultPage.tsx')
  const chat = read('supabase/functions/openrouter-chat/index.ts')

  assert.match(migration, /is_landmark boolean not null default false/u)
  assert.match(migration, /p_group_id is not null/u)
  assert.match(migration, /a\.is_landmark then 0\.00008/u)
  assert.match(migration, /order by a\.is_landmark desc, m\.updated_at desc/u)
  assert.match(storage, /setMemoryGroupLandmark/u)
  assert.match(storage, /is_landmark: false/u)
  assert.match(page, /★ Landmark/u)
  assert.match(page, /只提高这条 Memory 在当前组内的检索优先级/u)
  assert.doesNotMatch(chat, /\[LANDMARK\]|Landmark:/u)
})

test('moving Memory to another group clears the previous group-local landmark', () => {
  const storage = read('src/storage/memoryGroups.ts')
  assert.match(
    storage,
    /setMemoryGroupAssignment[\s\S]*?assignment_source: 'manual',[\s\S]*?is_landmark: false/u,
  )
})
