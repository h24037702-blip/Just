import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Model Library becomes two sibling Settings functions with complete contents', () => {
  const page = read('src/pages/SettingsPage.tsx')
  const text = page.indexOf('<h2 className="ui-title">文字与记忆模型</h2>')
  const tools = page.indexOf('<h2 className="ui-title">功能与媒体</h2>')
  assert.ok(text > 0 && tools > text)
  assert.doesNotMatch(page, /<h2 className="ui-title">模型库<\/h2>/u)
  assert.doesNotMatch(page, /<h2 className="ui-title">记忆相关<\/h2>/u)
  assert.doesNotMatch(page, /memorySectionExpanded/u)
  for (const marker of ['Memory Extract Provider','Summarizer Provider','<EmbeddingSettingsPanel']) {
    const at=page.indexOf(marker)
    assert.ok(at>text && at<tools)
  }
  for (const marker of ['Vision Provider','Image Provider','<WebSearchSettingsPanel','<WeReadSettingsPanel','<ExternalMcpSettingsPanel','<TtsSettingsPanel']) {
    assert.ok(page.indexOf(marker)>tools)
  }
})
