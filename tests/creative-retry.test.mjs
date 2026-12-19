import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('creative retry stays narrow and budget aware', () => {
  const helper = read('supabase/functions/_shared/creative-retry.ts')
  assert.match(helper, /const LONG_CONTEXT_TOKENS = 16_000/u)
  assert.match(helper, /retryLimit: contextTokens >= LONG_CONTEXT_TOKENS \? 1 : 3/u)
  assert.match(helper, /const ADULT_FICTION_RX/u)
  assert.match(helper, /const DARK_FICTION_RX/u)
  assert.match(helper, /const CREATIVE_SHAPE_RX/u)
  assert.match(helper, /const EXCLUDED_RX/u)
  assert.match(helper, /options\?\.hasTools/u)
  assert.match(helper, /const STREAM_MAX_BUFFER_BYTES = 16 \* 1024/u)
})

test('creative retry reuses the original request and only adds a retry tail after refusal', () => {
  const helper = read('supabase/functions/_shared/creative-retry.ts')
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(helper, /\[创作重试\]/u)
  assert.match(helper, /buildCreativeRetryMessages/u)
  assert.match(helper, /isCreativeRetryRefusal/u)
  assert.match(edge, /requestProviderWithCreativeRetry/u)
  assert.match(edge, /inspectCreativeRetryStream/u)
  assert.match(edge, /await inspected\.stream\.cancel\('creative-refusal-retry'\)/u)
  assert.match(edge, /resolvedPayload\.extra\?\.creativeRetry === false/u)
})

test('creative retry exposes retry count without disturbing normal streaming', () => {
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(edge, /x-veyr-creative-retries/u)
  assert.match(edge, /providerResult\.guardedStreamBody/u)
  assert.match(edge, /buildProviderTraceHeaders\(\s*providerResult\.protocol,\s*providerResult\.creativeRetries/u)
})
