import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Settings separates text/memory models from function/media integrations', () => {
  const page = read('src/pages/SettingsPage.tsx')
  assert.match(page, /🧠<\/span>[\s\S]*文字与记忆模型/u)
  assert.match(page, /🧰<\/span>[\s\S]*功能与媒体/u)
  assert.match(page, /聊天、摘要、记忆提取与向量索引集中在这里/u)
  assert.match(page, /识图、生图、搜索、微信读书、External MCP 与 TTS 集中在这里/u)
  assert.doesNotMatch(page, /记忆相关/u)
  assert.doesNotMatch(page, /memorySectionExpanded/u)

  for (const marker of [
    '<EmbeddingSettingsPanel',
    '<WebSearchSettingsPanel',
    '<WeReadSettingsPanel',
    '<ExternalMcpSettingsPanel',
    '<TtsSettingsPanel',
  ]) {
    assert.equal(page.split(marker).length - 1, 1)
  }
})
