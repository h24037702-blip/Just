import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(path, 'utf8')

test('Language Bridge carries one positive and one negative boundary example in a versioned migration', () => {
  const migration = read('supabase/migrations/20261206111500_veyr_language_bridge_boundary_examples.sql')
  assert.match(migration, /\[LANGUAGE BRIDGE BOUNDARY EXAMPLES V2\]/u)
  assert.match(migration, /正例/u)
  assert.match(migration, /反例/u)
  assert.match(migration, /总数最多两个/u)
  assert.match(migration, /1B 2C/u)
  assert.match(migration, /不得继续追加第三个例子/u)
  assert.match(migration, /v_current\.content \|\| E'\\n\\n' \|\| v_block/u)
  assert.doesNotMatch(migration, /create table/u)
})
