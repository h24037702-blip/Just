import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { summaryWriteRange, knownContextMaximum, readChatContextUsage, mergeChatContextUsage, chatContextNotice, readSummaryRefreshError } from '../supabase/functions/_shared/chat-capacity.ts'
import { responsesToChatCompletion } from '../supabase/functions/_shared/provider-protocol.ts'
const read = path => readFileSync(new URL('../'+path, import.meta.url), 'utf8')

test('summary range is proportional and keeps a safe small-budget floor', () => {
  for (const [cap, lower, upper, reserve] of [[15000,12825,14250,750],[1000,855,950,50],[500,421,468,32],[128,92,103,25]]) {
    assert.deepEqual(summaryWriteRange(cap), {lower,upper,reserve})
  }
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  assert.ok(edge.includes('需要压缩摘要时，依次合并重复信息、精简过时事项、压缩次要细节。优先保留重要事实、关系经历、关键原话、决策缘由与未竟事项。'))
  assert.ok(edge.includes('writeRange.lower}–${writeRange.upper} tokens'))
  assert.ok(edge.includes('信息较少时可短于下限'))
})

test('custom context warns only after actual input crosses the configured budget', () => {
  const trace = JSON.stringify({contextBudgetTokens:222000, knownMaxContextTokens:1050000,inputTokensEstimate:250000})
  const under = readChatContextUsage(trace,{prompt_tokens:221999,completion_tokens:16000},200000)
  assert.equal(chatContextNotice(under),null)
  assert.equal(chatContextNotice(readChatContextUsage(trace,{prompt_tokens:222000,completion_tokens:16000})),null)
  const over = readChatContextUsage(trace,{prompt_tokens:222001,completion_tokens:800})
  assert.match(chatContextNotice(over),/已超过/)
  assert.equal(mergeChatContextUsage(over,under),over)
  assert.match(chatContextNotice(readChatContextUsage(trace,null)),/估算/)
  assert.equal(chatContextNotice(readChatContextUsage(JSON.stringify({contextBudgetTokens:222000,inputTokensEstimate:221999}),{prompt_tokens:221999,completion_tokens:16000})),null)
})

test('forecast applies only when effective budget equals independently stored known maximum', () => {
  assert.equal(knownContextMaximum({context_mode:'custom',custom_context_length:222000}),null)
  assert.equal(knownContextMaximum({known_max_context_length:1050000,reported_context_length:222000}),1050000)
  const trace = JSON.stringify({contextBudgetTokens:222000,knownMaxContextTokens:222000})
  assert.match(chatContextNotice(readChatContextUsage(trace,{prompt_tokens:220000,completion_tokens:1100})),/一两轮/)
  assert.equal(chatContextNotice(readChatContextUsage(trace,{prompt_tokens:210000,completion_tokens:100})),null)
})

test('summary truncation and advisory warnings do not introduce a second generation or block paid tool continuation', () => {
  assert.equal(responsesToChatCompletion({status:'incomplete',incomplete_details:{reason:'max_output_tokens'}},'test').choices[0].finish_reason,'length')
  assert.equal(readSummaryRefreshError(JSON.stringify({summaryRefreshError:encodeURIComponent('摘要输出达到上限')})),'摘要输出达到上限')
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  const run = edge.slice(edge.indexOf('const runPlannedChatCompression ='),edge.indexOf('const maybeCompressRuntimeContext ='))
  assert.equal((run.match(/await summarizeCompressedWindow\(/g)||[]).length,1)
  assert.doesNotMatch(run,/blockedReason:|projectedTokens > args\.hardInputLimit/)
  assert.doesNotMatch(edge,/最终上下文估算为/)
  assert.match(edge,/const resolveChatPlanningLimit =/)
  const page = read('src/pages/ChatPage.tsx')
  assert.match(page,/generationState === 'completed' && !message.pending/)
  const app = read('src/App.tsx')
  assert.match(app,/readChatContextUsage\(wireContextEstimate, roundUsage, previousInputTokens\)/)
})
