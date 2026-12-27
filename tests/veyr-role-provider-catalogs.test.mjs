import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')

test('non-chat model roles read the selected Provider catalog without activating it for chat', async () => {
  const settings = await read('src/pages/SettingsPage.tsx')
  assert.match(settings, /roleProviderCatalogs/u)
  assert.match(settings, /provider_id: providerId/u)
  const start = settings.indexOf('    const providerIds = Array.from(new Set(')
  const end = settings.indexOf('    if (providerIds.length === 0)', start)
  assert.ok(start >= 0 && end > start)
  const readProviderIds = new Function('modelSectionExpanded', 'functionModelSectionExpanded', 'imageProviderId', 'visionProviderId', 'summarizerProviderId', 'memoryExtractProviderId', settings.slice(start, end) + '\nreturn providerIds')
  // Generation-only loads the image catalog; opening the model/role editor
  // loads every assigned role catalog, without duplicate requests.
  assert.deepEqual(readProviderIds(false, false, 'i', 'v', 's', 'm'), ['i'])
  for (const flags of [[true,false],[false,true],[true,true]]) {
    assert.deepEqual(new Set(readProviderIds(...flags, 'i','v','s','m')), new Set(['i','v','s','m']))
  }
  assert.deepEqual(readProviderIds(true, true, 'p','p','','p'), ['p'])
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
