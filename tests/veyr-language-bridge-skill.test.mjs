import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('language bridge is published as a real Skill Library entry', () => {
  const migration = read('supabase/migrations/20261201001000_veyr_language_bridge_skill.sql')
  assert.match(migration, /skill_language_bridge/u)
  assert.match(migration, /2–4 个短候选/u)
  assert.match(migration, /A \/ B \/ C \/ D/u)
  assert.match(migration, /都不是/u)
  assert.match(migration, /退回最后一个已经确认的理解/u)
  assert.match(migration, /每处至少给 A \/ B \/ C 三个可用方向/u)
  assert.match(migration, /3–5 个名词 \/ 动词 \/ 短语/u)
  assert.match(migration, /不因为输入短就缩短回复/u)
})
