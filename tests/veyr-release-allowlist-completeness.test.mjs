import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'

const release = readFileSync(new URL('../scripts/veyr-remote-release.sh', import.meta.url), 'utf8')
const migrationDir = new URL('../supabase/migrations/', import.meta.url)

test('every Veyr migration is explicitly approved by the remote release allowlist', () => {
  const migrations = readdirSync(migrationDir)
    .filter((name) => /^20\d{12}_veyr_.*\.sql$/u.test(name))
    .sort()

  const missing = migrations.filter((name) => !release.includes(`  ${name}\n`))
  assert.deepEqual(
    missing,
    [],
    `Veyr migration(s) missing from scripts/veyr-remote-release.sh approved_migrations: ${missing.join(', ')}`,
  )
})

test('the release-retrigger migration records why the 011000 and 012000 gap was repaired', () => {
  const marker = readFileSync(
    new URL('../supabase/migrations/20261201013000_veyr_release_allowlist_retrigger.sql', import.meta.url),
    'utf8',
  )
  assert.match(marker, /Library tag \+ partial-edit migrations/u)
  assert.match(release, /20261201011000_veyr_library_tags_and_scope\.sql/u)
  assert.match(release, /20261201012000_veyr_partial_file_editing\.sql/u)
  assert.match(release, /20261201013000_veyr_release_allowlist_retrigger\.sql/u)
})
