import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const source = fs.readFileSync('supabase/functions/openrouter-chat/index.ts', 'utf8')

test('XHigh stays a single UI intent while provider adapters translate upstream dialects', () => {
  assert.match(source, /type ProviderReasoningEffort = 'low' \| 'medium' \| 'high' \| 'xhigh' \| 'max'/u)
  assert.match(source, /reasoning_effort_max/u)
  assert.match(source, /max_reasoning_effort/u)
  assert.match(source, /gpt-6-astra/u)
  assert.match(source, /isClaudeModelId\(upstreamModelId\)\) return 'xhigh'/u)
  assert.match(source, /providerName === 'openrouter'/u)
  assert.match(source, /gpt-5\\\.6/u)
  assert.match(source, /return 'high'/u)
})

test('Auto still omits effort-specific provider fields', () => {
  assert.match(source, /if \(requested === 'auto'\) return undefined/u)
  assert.match(source, /if \(effort\) payload\.reasoning_effort = effort/u)
  assert.match(source, /if \(!effort\) return/u)
})
