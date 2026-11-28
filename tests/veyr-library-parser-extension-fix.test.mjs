import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const migration = readFileSync(
  new URL('../supabase/migrations/20261128150000_veyr_library_parser_extension_fix.sql', import.meta.url),
  'utf8',
)
const sql = migration.toLowerCase()

test('Library registration uses literal filename suffix matching for every supported parser', () => {
  for (const suffix of ['txt', 'md', 'markdown', 'pdf', 'docx', 'epub']) {
    assert.ok(sql.includes(`like '%.${suffix}'`), `missing suffix mapping for .${suffix}`)
  }
  assert.match(sql, /create or replace function public\.veyr_register_library_file/u)
  assert.doesNotMatch(sql, /lower\(v_file_name\)\s*~\s*'\\\\\./u)
})

test('misclassified supported files are repaired without touching arbitrary unknown extensions', () => {
  assert.match(sql, /where parser is null or lower\(parser\) = 'unknown'/u)
  assert.match(sql, /inferred\.parser_name is not null/u)
  assert.match(sql, /parse_status = case when f\.parse_status = 'unsupported' then 'pending'/u)
  assert.match(sql, /parser_version = null/u)
})

test('only parser-unknown paused jobs are requeued for the repaired files', () => {
  assert.match(sql, /parser unknown is not implemented yet%/u)
  assert.match(sql, /then 'queued'/u)
  assert.match(sql, /j\.parser is null or lower\(j\.parser\) = 'unknown'/u)
  assert.match(sql, /j\.status <> all\(array\['completed'::text, 'cancelled'::text\]\)/u)
})
