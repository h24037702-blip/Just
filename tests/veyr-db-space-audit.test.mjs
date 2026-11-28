import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('../scripts/veyr-db-space-audit.mjs', import.meta.url), 'utf8')

test('database space audit uses the Supabase Management API in read-only mode', () => {
  assert.match(source, /database\/query/)
  assert.match(source, /read_only:\s*true/)
  assert.match(source, /pg_total_relation_size/)
  assert.match(source, /pg_database_size/)
})

test('database space audit contains no mutating SQL verbs', () => {
  const queryMatch = source.match(/const query = `([\s\S]*?)`/)
  assert.ok(queryMatch, 'query template should exist')
  const sql = queryMatch[1].toUpperCase()
  for (const verb of ['INSERT ', 'UPDATE ', 'DELETE ', 'DROP ', 'ALTER ', 'TRUNCATE ', 'CREATE ']) {
    assert.equal(sql.includes(verb), false, `unexpected mutating SQL verb: ${verb.trim()}`)
  }
})

test('database space audit reports table and index bytes separately', () => {
  assert.match(source, /pg_table_size/)
  assert.match(source, /pg_indexes_size/)
  assert.match(source, /public_relation_bytes/)
  assert.match(source, /Approximate feature-family footprint/)
})
