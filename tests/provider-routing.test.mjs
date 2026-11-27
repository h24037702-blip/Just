import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

const auxiliaryFunctions = [
  'supabase/functions/memory-extract/index.ts',
  'supabase/functions/letter-generate/index.ts',
  'supabase/functions/wechat-reply/index.ts',
]

test('auxiliary LLM functions route through the shared active Provider helper', () => {
  for (const path of auxiliaryFunctions) {
    const source = read(path)
    assert.match(source, /resolveActiveLlmProvider/)
    assert.match(source, /callProviderChat/)
    assert.doesNotMatch(source, /https:\/\/openrouter\.ai\/api\/v1\/chat\/completions/)
    assert.doesNotMatch(source, /Deno\.env\.get\(['"]OPENROUTER_API_KEY['"]\)/)
  }
})

test('shared Provider helper retains OpenRouter only as an explicit backwards-compatible fallback', () => {
  const source = read('supabase/functions/_shared/llm-provider.ts')
  assert.match(source, /llm_providers/)
  assert.match(source, /enabled_models/)
  assert.match(source, /OPENROUTER_API_KEY/)
  assert.match(source, /openrouter-fallback/)
})

test('provider protocol adapter supports both Chat Completions and Responses API', () => {
  const source = read('supabase/functions/_shared/provider-protocol.ts')
  assert.match(source, /chat-completions/)
  assert.match(source, /responses/)
  assert.match(source, /buildResponsesInput/)
  assert.match(source, /responsesToChatCompletion/)
  assert.match(source, /transformResponsesSseToChat/)
  assert.match(source, /response\.output_text\.delta/)
  assert.match(source, /response\.function_call_arguments\.delta/)
})

test('main chat and auxiliary calls share Responses compatibility', () => {
  const main = read('supabase/functions/openrouter-chat/index.ts')
  const shared = read('supabase/functions/_shared/llm-provider.ts')
  assert.match(main, /buildProviderEndpoints/)
  assert.match(main, /buildResponsesRequestPayload/)
  assert.match(main, /transformResponsesSseToChat/)
  assert.match(shared, /buildProviderEndpoints/)
  assert.match(shared, /buildResponsesInput/)
})

test('model catalog strips explicit chat/responses endpoint suffix before /models', () => {
  const models = read('supabase/functions/openrouter-models/index.ts')
  const protocol = read('supabase/functions/_shared/provider-protocol.ts')
  assert.match(models, /getProviderApiRoot/)
  assert.match(protocol, /replace\(\/\\\/chat\\\/completions\$\/i/)
  assert.match(protocol, /replace\(\/\\\/responses\$\/i/)
})

test('reasoning intent is adapted by provider protocol instead of injected into prompts', () => {
  const main = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(main, /applyChatReasoningPayload/)
  assert.match(main, /applyResponsesReasoningPayload/)
  assert.match(main, /payload\.reasoning = reasoningPayload/)
  assert.match(main, /payload\.thinking = \{/)
  assert.match(main, /payload\.reasoning_effort = effort/)
  assert.match(main, /capabilities\.has\('reasoning_effort'\)/)
  assert.match(main, /capabilities\.has\('reasoning'\)/)
  assert.doesNotMatch(main, /show your reasoning|chain of thought|write your reasoning/iu)
})

test('model catalog records provider-advertised reasoning capabilities', () => {
  const models = read('supabase/functions/openrouter-models/index.ts')
  assert.match(models, /supported_parameters/)
  assert.match(models, /result\.reasoning = true/)
  assert.match(models, /result\.reasoning_effort = true/)
  assert.match(models, /result\.thinking = true/)
})

