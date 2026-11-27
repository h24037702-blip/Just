import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')

test('non-chat model roles read the selected Provider catalog without activating it for chat', async () => {
  const settings = await read('src/pages/SettingsPage.tsx')
  assert.match(settings, /roleProviderCatalogs/u)
  assert.match(settings, /provider_id: providerId/u)
  assert.match(settings, /visionProviderId, imageProviderId, summarizerProviderId, memoryExtractProviderId/u)
  assert.match(settings, /从所选 Provider 模型目录选择/u)
  assert.doesNotMatch(settings, /setActiveProvider\(user\.id, visionProviderId/u)
  assert.doesNotMatch(settings, /setActiveProvider\(user\.id, imageProviderId/u)
})

test('Embedding reads its selected Provider catalog directly', async () => {
  const panel = await read('src/components/EmbeddingSettingsPanel.tsx')
  assert.match(panel, /providerCatalog/u)
  assert.match(panel, /openrouter-models/u)
  assert.match(panel, /provider_id: newProviderId/u)
  assert.match(panel, /从所选 Provider 模型目录选择/u)
})
