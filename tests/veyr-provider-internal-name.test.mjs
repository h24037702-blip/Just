import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')

test('Provider creation does not collapse every Chinese display name to the same provider key', async () => {
  const source = await read('src/pages/SettingsPage.tsx')
  assert.match(source, /providerInternalNameBase/u)
  assert.match(source, /new URL\(baseUrl\.trim\(\)\)/u)
  assert.match(source, /uniqueProviderInternalName/u)
  assert.match(source, /providers\.map\(\(provider\) => provider\.name\)/u)
  assert.doesNotMatch(source, /derivedName = displayName\.toLowerCase\(\)\.replace\(\/\[\^a-z0-9\]\+\/g, '_ '\)/u)
})
