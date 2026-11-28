import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  buildProviderEndpoints,
  normalizeModelIdForProvider,
} from '../supabase/functions/_shared/provider-protocol.ts'

test('unknown multi-vendor gateways preserve provider-native model IDs exactly', () => {
  assert.equal(normalizeModelIdForProvider('Qwen/Qwen3-VL-235B-A22B-Instruct', 'api_siliconflow_cn'), 'Qwen/Qwen3-VL-235B-A22B-Instruct')
  assert.equal(normalizeModelIdForProvider('z-ai/GLM-4.6V', 'zhipu_proxy'), 'z-ai/GLM-4.6V')
  assert.equal(normalizeModelIdForProvider('vendor/custom.model', 'provider'), 'vendor/custom.model')
})

test('known official/bridge providers still normalize vendor-prefixed IDs', () => {
  assert.equal(normalizeModelIdForProvider('openai/gpt-5.6', 'openai'), 'gpt-5.6')
  assert.equal(normalizeModelIdForProvider('anthropic/claude-sonnet-4.5', 'aihubmix'), 'claude-sonnet-4-5')
  assert.equal(normalizeModelIdForProvider('anthropic/claude-sonnet-4.5', 'openrouter'), 'anthropic/claude-sonnet-4.5')
})

test('base URL remains loose: roots auto-fallback while exact endpoints force a protocol', () => {
  assert.deepEqual(buildProviderEndpoints('https://example.com/v1').map((row) => row.protocol), ['chat-completions', 'responses'])
  assert.deepEqual(buildProviderEndpoints('https://example.com/v1/chat/completions').map((row) => row.protocol), ['chat-completions'])
  assert.deepEqual(buildProviderEndpoints('https://example.com/v1/responses').map((row) => row.protocol), ['responses'])
})

test('model catalog accepts common data/models/items/results response containers', async () => {
  const source = await readFile(new URL('../supabase/functions/openrouter-models/index.ts', import.meta.url), 'utf8')
  assert.match(source, /\['data', 'models', 'items', 'results'\]/u)
  assert.match(source, /row\.model_id/u)
  assert.match(source, /context_window/u)
  assert.match(source, /max_context_length/u)
})
