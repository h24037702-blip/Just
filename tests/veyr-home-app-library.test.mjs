import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(path, 'utf8')

test('retired apps stay out of defaults while still-useful legacy apps remain recoverable through the App Library', () => {
  const home = read('src/pages/HomePage.tsx')
  const storage = read('src/storage/homeLayout.ts')
  assert.match(home, /home-app-library/u)
  assert.match(home, /handleAddAppIcon/u)
  assert.match(home, /handleRemoveAppIcon/u)
  for (const id of ['forum','letters','lounge','wallet','syzygy-feed','snacks']) {
    assert.match(home, new RegExp(`id: [\"']${id}[\"']`), `${id} should remain available in the app catalog`)
  }
  assert.doesNotMatch(home, /id: [\"']knowledge[\"']/, 'retired Learning Library should not remain in the app catalog')
  const defaults = storage.slice(storage.indexOf('export const createDefaultHomePageLayouts'), storage.indexOf('const DEFAULT_PAGE_LAYOUTS'))
  for (const id of ['forum','letters','lounge','wallet','syzygy-feed','snacks','knowledge']) {
    assert.doesNotMatch(defaults, new RegExp(`[\"']${id}[\"']`), `${id} should remain retired from defaults`)
  }
})

test('legacy wallet/console ids migrate to current catalog ids without dropping icon configs', () => {
  const storage = read('src/storage/homeLayout.ts')
  assert.match(storage, /'hamster-console': 'console'/u)
  assert.match(storage, /'hamster-wallet': 'wallet'/u)
  assert.match(storage, /appIconConfigs\[nextId\] = appIconConfigs\[legacyId\]/u)
})
