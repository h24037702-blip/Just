import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
const read=(path)=>fs.readFileSync(path,'utf8')

test('Settings exposes all five reasoning effort controls',()=>{
  const source=read('src/pages/SettingsPage.tsx')
  for(const label of ['自动','低','中','高','XHigh']) assert.match(source,new RegExp(label,'u'))
  assert.match(source,/reasoning-effort-button/u)
  assert.match(source,/reasoning-effort-current/u)
  assert.match(source,/reasoning-effort-save-state/u)
  assert.match(source,/role="radio"/u)
  assert.match(source,/aria-checked=\{isActive\}/u)
  assert.match(source,/isActive \? '✓' : ''/u)
  assert.match(source,/保存思考设置/u)
  assert.match(source,/hasUnsavedReasoning/u)
  assert.match(source,/handleSaveReasoningSettings/u)
  assert.doesNotMatch(source,/draftChatHighThinking|draftRpHighThinking|高触发 Thinking/u)
})

test('Chat and RP delegate provider-specific reasoning to the backend',()=>{
  const app=read('src/App.tsx')
  const rp=read('src/pages/RpRoomPage.tsx')
  assert.match(app,/requestBody\.reasoning = \{ effort: reasoningEffort \}/u)
  assert.match(rp,/requestBody\.reasoning = \{ effort: payload\.reasoningEffort \?\? 'auto' \}/u)
  assert.doesNotMatch(app,/requestBody\.thinking/u)
  assert.doesNotMatch(rp,/requestBody\.thinking/u)
})

test('Auto omits effort and XHigh is capability-aware',()=>{
  const edge=read('supabase/functions/openrouter-chat/index.ts')
  assert.match(edge,/if \(requested === 'auto'\) return undefined/u)
  assert.match(edge,/providerName === 'openrouter'/u)
  assert.match(edge,/gpt-5\\\.6/u)
  assert.match(edge,/if \(effort\) payload\.reasoning_effort = effort/u)
  assert.match(edge,/exclude: false/u)
})
