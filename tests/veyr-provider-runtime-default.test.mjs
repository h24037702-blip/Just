import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(path, 'utf8')

test('chat session default resolves from canonical enabled_models default', () => {
  const app = read('src/App.tsx')
  const block = app.match(/const resolveSessionModel = useCallback\([\s\S]*?\n  \)/u)?.[0] ?? ''
  assert.match(block, /defaultModelId,/u)
  assert.match(block, /\[defaultModelId\]/u)
  assert.doesNotMatch(block, /settings\.defaultModel/u)
})

test('main chat runtime enforces active provider enabled_models as canonical catalog', () => {
  const source = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(source, /\.from\('enabled_models'\)/u)
  assert.match(source, /runtimeProvider\.enabledModelIds\.includes\(explicitModelId\)/u)
  assert.match(source, /runtimeProvider\.defaultModelId/u)
  assert.match(source, /source: 'database'/u)
  assert.match(source, /source: 'openrouter-fallback'/u)
})
