import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')

test('saving an existing Vision role upgrades its capability flags instead of skipping it', async () => {
  const source = await read('src/pages/SettingsPage.tsx')
  assert.match(source, /allEnabledModels\.find\(\(row\) => row\.providerId === providerId && row\.modelId === normalized\)/u)
  assert.match(source, /mergedCapabilities = \{ \.\.\.existing\.capabilities, \.\.\.capabilities \}/u)
  assert.match(source, /updateModelMetadataForProvider\(user\.id, providerId, normalized, \{ capabilities: mergedCapabilities \}\)/u)
  assert.match(source, /\{ text: true, vision: true, image_input: true \}/u)
})
