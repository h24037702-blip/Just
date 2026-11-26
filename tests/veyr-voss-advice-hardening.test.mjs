import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Voss answer conversion is idempotent and validates question provenance', () => {
  const sql = read('supabase/migrations/20261126123000_veyr_voss_advice_hardening.sql')
  assert.match(sql, /question_row\.linked_advice_id is not null/)
  assert.match(sql, /return question_row\.linked_advice_id/)
  assert.match(sql, /for update/)
  assert.match(sql, /veyr_voss_validate_question_refs/)
  assert.match(sql, /session does not belong to owner/)
  assert.match(sql, /message does not belong to owner/)
  assert.match(sql, /p_source_model text default/)
})

test('Voss page supports active lifecycle, history, deletion and per-question answer lock', () => {
  const page = read('src/pages/VossAdvicePage.tsx')
  assert.match(page, /savingAnswerId/)
  assert.match(page, /handleToggleAdvice/)
  assert.match(page, /已停用/)
  assert.match(page, /待问 \$\{questionCounts\.open\}/)
  assert.match(page, /已回答 \$\{questionCounts\.answered\}/)
  assert.match(page, /已忽略 \$\{questionCounts\.dismissed\}/)
  assert.match(page, /handleDeleteQuestion/)
  assert.match(page, /必要背景：/)
  assert.match(page, /source_model: sourceModel\.trim\(\) \|\| 'Voss'/)
  assert.match(page, /p_source_model: sourceModel\.trim\(\) \|\| 'Voss'/)
})

test('Voss mobile actions meet touch target and consult_voss reports actual source models', () => {
  const css = read('src/pages/VossAdvicePage.css')
  const mcp = read('supabase/functions/hamster-mcp/index.ts')
  assert.match(css, /\.voss-panel button \{[^}]*min-height: 44px/s)
  assert.match(css, /\.voss-danger/)
  assert.match(mcp, /source_models: sourceModels/)
  assert.match(mcp, /model: sourceModels\.length === 1 \? sourceModels\[0\]/)
  assert.doesNotMatch(mcp, /model: 'Sonnet 4\.5'/)
})

test('one-shot Supabase release ledger includes Voss hardening migration', () => {
  const release = read('scripts/veyr-remote-release.sh')
  const ledger = read('docs/VEYR_SUPABASE_RELEASE_LEDGER.md')
  assert.match(release, /20261126123000_veyr_voss_advice_hardening\.sql/)
  assert.match(ledger, /20261126123000_veyr_voss_advice_hardening\.sql/)
})
