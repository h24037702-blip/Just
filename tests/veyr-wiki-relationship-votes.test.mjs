import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('relationship vote migration preserves legacy state and starts a separate direct-vote epoch', () => {
  const migration = read('supabase/migrations/20261128140000_veyr_wiki_relationship_votes.sql')
  for (const token of ['red_votes', 'green_votes', 'blue_votes', 'last_vote_at']) {
    assert.match(migration, new RegExp(token, 'u'))
  }
  assert.match(migration, /red_pushes remains preserved separately/u)
  assert.match(migration, /green_pushes remains preserved separately/u)
  assert.match(migration, /blue_pushes remains preserved separately/u)
  assert.match(migration, /seed the new vote epoch/u)
})

test('new relationship RPC records only direct red green blue votes and hides totals', () => {
  const migration = read('supabase/migrations/20261128140000_veyr_wiki_relationship_votes.sql')
  assert.match(migration, /p_vote not in \('red', 'green', 'blue'\)/u)
  assert.match(migration, /when v_red > v_green and v_red > v_blue then '红'/u)
  assert.match(migration, /when v_green > v_red and v_green > v_blue then '绿'/u)
  assert.match(migration, /else '蓝'/u)
  assert.match(migration, /manual Wiki color edit is authoritative/u)
  assert.match(migration, /Asia\/Singapore/u)

  const returnsSection = migration.slice(
    migration.indexOf('returns table'),
    migration.indexOf('language plpgsql'),
  )
  assert.match(returnsSection, /vote text/u)
  assert.match(returnsSection, /relationship_color text/u)
  assert.doesNotMatch(returnsSection, /red_votes|green_votes|blue_votes|score|pushes/u)
})

test('legacy weighted RPC remains present during the compatibility rollout', () => {
  const schema = read('supabase/schema.sql')
  assert.match(schema, /veyr_record_wiki_relationship_signal/u)
  assert.match(schema, /veyr_record_wiki_relationship_vote/u)
  assert.match(schema, /red_votes/u)
  assert.match(schema, /green_votes/u)
  assert.match(schema, /blue_votes/u)
})


test('long direct-vote histories compress deterministically before the next vote', () => {
  const migration = read('supabase/migrations/20261128141000_veyr_wiki_relationship_vote_compression.sql')
  assert.match(migration, /v_total >= 30/u)
  assert.match(migration, /v_red::numeric \* 15/u)
  assert.match(migration, /v_green::numeric \* 15/u)
  assert.match(migration, /v_blue::numeric \* 15/u)
  assert.match(migration, /greatest\(1/u)
  assert.match(migration, /p_vote not in \('red', 'green', 'blue'\)/u)
  const returnsSection = migration.slice(
    migration.indexOf('returns table'),
    migration.indexOf('language plpgsql'),
  )
  assert.doesNotMatch(returnsSection, /red_votes|green_votes|blue_votes|score|pushes/u)
})
