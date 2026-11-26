import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(path, 'utf8')

test('Context Inspector can be copied and exported without another model request', () => {
  const page = read('src/pages/ChatPage.tsx')
  assert.match(page, /contextInspectorPlainText/u)
  assert.match(page, /navigator\.clipboard\.writeText/u)
  assert.match(page, /application\/json;charset=utf-8/u)
  assert.match(page, /veyr-context-\$\{session\.id\}/u)
  assert.match(page, /复制完整快照/u)
  assert.match(page, /导出 JSON/u)
})

test('export uses the already loaded inspector result and does not call chat or inspector again', () => {
  const page = read('src/pages/ChatPage.tsx')
  const copyStart = page.indexOf('const handleCopyContextInspector')
  const downloadStart = page.indexOf('const handleDownloadContextInspector')
  const returnStart = page.indexOf('\n  return (', downloadStart)
  const exportBlock = page.slice(copyStart, returnStart)
  assert.match(exportBlock, /contextInspectorResult/u)
  assert.doesNotMatch(exportBlock, /onInspectContext\(|openrouter-chat|fetch\(/u)
})
