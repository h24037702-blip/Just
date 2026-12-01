import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Scrapling prefilter models stay in the function-model panel and do not depend on chat enabled_models', () => {
  const panel = read('src/components/ScraplingPrefilterSettingsPanel.tsx')
  const settings = read('src/pages/SettingsPage.tsx')
  assert.doesNotMatch(panel, /EnabledModelRecord|enabledModels|modelMap/u)
  assert.match(panel, /直接填写预过滤模型 ID/u)
  assert.match(panel, /不需要先加入聊天模型库/u)
  assert.match(settings, /<ScraplingPrefilterSettingsPanel[\s\S]*?providers=\{providers\}[\s\S]*?\/>/u)
  assert.doesNotMatch(settings, /<ScraplingPrefilterSettingsPanel[\s\S]*?enabledModels=/u)
})
