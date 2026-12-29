import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { buildProviderEndpoints, isZenMuxOpenAiRoute, responsesToChatCompletion } from '../supabase/functions/_shared/provider-protocol.ts'
const edge = readFileSync(new URL('../supabase/functions/openrouter-chat/index.ts', import.meta.url), 'utf8')
const model = 'openai/gpt-5.6-sol:openai'
test('ZenMux OpenAI route prefers Responses, preserving explicitly selected endpoints', () => {
  assert.equal(isZenMuxOpenAiRoute('https://zenmux.ai/api/v1', model), true)
  assert.equal(isZenMuxOpenAiRoute('https://zenmux.ai.example.com/api/v1', model), false)
  assert.deepEqual(buildProviderEndpoints('https://zenmux.ai/api/v1', 'custom', model).map(x => x.protocol), ['responses', 'chat-completions'])
  assert.deepEqual(buildProviderEndpoints('https://zenmux.ai/api/v1', 'custom', model, true).map(x => x.protocol), ['chat-completions', 'responses'])
  assert.deepEqual(buildProviderEndpoints('https://zenmux.ai/api/v1/responses', 'custom', model, true).map(x => x.protocol), ['responses'])
  assert.match(edge, /const preserveSampling = !\(isZenMuxOpenAiRoute\(provider.baseUrl, options.resolvedModelId\) && reasoningRequested\(options.reasoning\)\)/)
  assert.match(edge, /options.resolvedModelId, preserveSampling,/)
  assert.match(edge, /if \(effort\) payload.reasoning_effort = effort/)
  assert.match(edge, /basePayload.temperature = temperature/)
  assert.deepEqual(buildProviderEndpoints('https://zenmux.ai/api/v1/chat/completions', 'custom', model).map(x => x.protocol), ['chat-completions'])
  assert.deepEqual(buildProviderEndpoints('https://zenmux.ai/api/v1', 'custom', 'anthropic/claude-sonnet-4').map(x => x.protocol), ['chat-completions', 'responses'])
  assert.match(edge, /const isOpenAiFamily = isOpenAiModelRoute\(provider, options.resolvedModelId\)/)
  assert.match(edge, /payload.reasoning = \{ \.\.\.\(effort \? \{ effort \} : \{\}\), summary: 'detailed' \}/)
})
test('non-stream Responses exposes returned summary separately from answer', () => {
  const result = responsesToChatCompletion({ output: [{type:'reasoning', summary:[{type:'summary_text', text:'visible summary'}]}, {type:'message',content:[{type:'output_text',text:'answer'}]}] }, model)
  assert.equal(result.choices[0].message.reasoning, 'visible summary')
  assert.equal(result.choices[0].message.content, 'answer')
})
test('existing Chat summary lookup scans beyond unrelated branches and does not require new columns', () => {
  const block = edge.slice(edge.indexOf('const fetchCompressionCache ='), edge.indexOf('const upsertCompressionCache ='))
  assert.match(block, /\.select\('\*'\)/)
  assert.match(block, /\.range\(offset, offset \+ pageSize - 1\)/)
  assert.match(block, /branchPathIds.has\(row.branch_tip_message_id/)
  assert.match(block, /branchPathIds.has\(row.compressed_up_to_message_id/)
  assert.match(edge, /读取 Chat 摘要或当前分支失败/)
})
