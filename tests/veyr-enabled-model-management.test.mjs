import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
const read = (path) => fs.readFileSync(path, 'utf8')

test('every enabled model can be disabled or selected as default independently of the catalog', () => {
  const source = read('src/pages/SettingsPage.tsx')
  const block = source.slice(source.indexOf('className="enabled-model-summary"'), source.indexOf('className="system-prompt-actions"', source.indexOf('className="enabled-model-summary"')))
  assert.match(block, /\.sort\(\(a, b\) => Number\(b.isDefault\) - Number\(a.isDefault\)\)/)
  assert.match(block, /handleSetDefault\(row.modelId\)/)
  assert.match(block, /setPendingDisable\(\{ providerId: row.providerId, modelId: row.modelId \}\)/)
  assert.match(block, /row.modelId\}\{row.isDefault/)
  assert.doesNotMatch(block, /catalogMap/)
})

test('disable is scoped to the exact provider and full model ID and verifies persistence', () => {
  const source = read('src/pages/SettingsPage.tsx')
  const block = source.slice(source.indexOf('const handleDisableModel'), source.indexOf('const handleEnableModel'))
  assert.match(block, /providerId !== activeProvider.id/)
  assert.match(block, /disableModelForProvider\(user.id, providerId, modelId\)/)
  const store = read('src/storage/llmProviders.ts')
  const disable = store.slice(store.indexOf('export const disableModelForProvider'), store.indexOf('export const setDefaultModelForProvider'))
  assert.match(disable, /\.eq\('provider_id', providerId\)/)
  assert.match(disable, /\.eq\('model_id', modelId\)/)
  assert.match(disable, /remaining.some\(\(row\) => row.modelId === modelId\)/)
})
