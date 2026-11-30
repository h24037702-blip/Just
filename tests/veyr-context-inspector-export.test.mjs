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


test('Context Inspector exposes local Veyr affect and response-rail state without another model request', () => {
  const page = read('src/pages/ChatPage.tsx')
  const app = read('src/App.tsx')
  const inspector = read('src/storage/contextInspector.ts')
  assert.match(inspector, /veyrState\?:/u)
  assert.match(inspector, /VeyrAffectSnapshot/u)
  assert.match(inspector, /VeyrResponsePatternState/u)
  assert.match(app, /localVeyrState/u)
  assert.match(app, /affect: latestAssistantStateMessage\?\.meta\?\.affectState/u)
  assert.match(app, /responsePattern: latestAssistantStateMessage\?\.meta\?\.responsePatternState/u)
  assert.match(page, /Veyr affect/u)
  assert.match(page, /回应护轨/u)
})
