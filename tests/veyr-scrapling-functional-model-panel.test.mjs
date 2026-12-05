import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8')

test('legacy Scrapling model-pool UI is no longer mounted in realtime Settings', () => {
  const settings = read('src/pages/SettingsPage.tsx')
  const client = read('src/lib/scraplingPrefilter.ts')
  const legacyPanel = read('src/components/ScraplingPrefilterSettingsPanel.tsx')

  assert.doesNotMatch(settings, /ScraplingPrefilterSettingsPanel/u)
  assert.match(client, /selectRelevantScraplingOriginalText/u)
  assert.doesNotMatch(client, /veyr-scrapling-prefilter/u)
  assert.match(legacyPanel, /模型只返回“保留哪些原文块”的编号，不负责重写或总结网页事实/u)
})
