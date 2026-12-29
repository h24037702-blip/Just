import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { parsePluginPackageBytes } from '../src/lib/pluginHost.ts'
import {
  normalizeWorkflowInstructionConfig,
  resolveWorkflowInstructionLayers,
} from '../src/lib/workflowInstructions.ts'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const bytes = (value) => new TextEncoder().encode(value)

test('workflow prefill is a deterministic single slot', () => {
  const config = normalizeWorkflowInstructionConfig({
    schemaVersion: 1,
    items: [
      { id: 'prompt', title: 'Prompt', enabled: true, mount: 'prefix', role: 'system', content: 'SYSTEM', examples: [] },
      { id: 'p1', title: 'Old', enabled: true, mount: 'prefill', role: 'system', content: 'ONE', examples: [] },
      { id: 'p2', title: 'New', enabled: true, mount: 'prefill', role: 'system', content: 'TWO', examples: [] },
    ],
    presets: [],
    defaultPresetId: null,
    sessionPresetIds: {},
  })
  const layers = resolveWorkflowInstructionLayers(config, 's')
  assert.equal(layers.assistantPrefill, 'TWO')
  assert.equal(layers.assistantPrefillSourceId, 'p2')
  assert.deepEqual(layers.assistantPrefillShadowedIds, ['p1'])
  assert.deepEqual(layers.prefixMessages, [{ role: 'system', content: 'SYSTEM' }])
})

test('standalone prefill.txt imports as prefill only, not as a system prompt', async () => {
  const parsed = await parsePluginPackageBytes(
    'prefill.txt',
    bytes('Continue directly:\n\n'),
  )
  assert.equal(parsed.runtimeConfig.middleware.assistantPrefill, 'Continue directly:')
  assert.equal(parsed.runtimeConfig.middleware.systemMessages.length, 0)
  assert.equal(parsed.runtimeConfig.middleware.developerMessages.length, 0)
  assert.equal(
    parsed.compatibility.items.find((item) => item.id === 'assistant-prefill-file')?.status,
    'supported',
  )
})

test('prefill stays outside persistent middleware history and is resolved once', () => {
  const runtime = read('supabase/functions/_shared/plugin-host-runtime.ts')
  const edge = read('supabase/functions/openrouter-chat/index.ts')

  assert.match(runtime, /collectPluginAssistantPrefills/u)
  assert.match(runtime, /assistantPrefills\.push/u)
  assert.doesNotMatch(runtime, /result\.push\(\{ role: 'assistant', content: plugin\.middleware\.assistantPrefill/u)

  assert.match(edge, /const MAX_ASSISTANT_PREFILL_CHARS = 512/u)
  assert.match(edge, /workflowAssistantPrefill\?: string/u)
  assert.match(edge, /effectiveAssistantPrefill = allPrefillCandidates\[0\]/u)
  assert.match(edge, /normalizeAssistantPrefill\(candidate\.content\)/u)
  assert.match(edge, /assistantPrefill: effectiveAssistantPrefill\?\.content \?\? null/u)
})

test('prefill is appended after Anthropic cache breakpoints and restored visibly once', () => {
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  const cache = edge.indexOf('applyAnthropicPromptCaching(basePayload)')
  const append = edge.indexOf('basePayload.messages = [', cache)
  assert.ok(cache >= 0)
  assert.ok(append > cache)

  assert.match(edge, /restoreAssistantPrefillInPayload/u)
  assert.match(edge, /restoreAssistantPrefillInSse/u)
  assert.match(edge, /if \(!row\.content\.startsWith\(prefix\)\) row\.content = prefix \+ row\.content/u)
  assert.match(edge, /!visible && data !== '\[DONE\]'/u)
  assert.match(edge, /controller\.enqueue\(encoder\.encode\(rawEvent \+ '\\n\\n'\)\)/u)
})

test('prefill puzzle piece does not reintroduce automatic retry or rewrite', () => {
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  assert.doesNotMatch(edge, /requestProviderWithCreativeRetry/u)
  assert.doesNotMatch(edge, /creativeRetryPolicy/u)
  assert.doesNotMatch(edge, /buildCreativeRewriterMessages/u)
  assert.doesNotMatch(edge, /VEYR CREATIVE DELIVERY MODE/u)
})


test('OpenAI GPT routes prefill as a current-turn instruction, never as prior assistant history', () => {
  const edge = read('supabase/functions/openrouter-chat/index.ts')

  assert.match(edge, /const isOpenAiModelRoute/u)
  assert.match(edge, /'turn-instruction'/u)
  assert.match(edge, /buildTurnInstructionPrefill/u)
  assert.match(edge, /not as a prior assistant message or prior commitment/u)
  assert.match(edge, /options\.assistantPrefillMode === 'turn-instruction'/u)
  assert.match(edge, /payload\.input = \[\.\.\.buildResponsesInput\(wireMessages\), \{ role: 'developer', content: turnInstructions \}\]/u)
  assert.doesNotMatch(edge, /payload\.instructions = appendCurrentTurnInstruction/u)
  assert.match(edge, /assistantPrefillMode === 'assistant-continuation'/u)

  const streamRestore = edge.match(/const responseBody = assistantPrefillMode === 'assistant-continuation'[\s\S]{0,500}: normalizedStreamBody/u)
  assert.ok(streamRestore, 'GPT/instruction mode must bypass synthetic prefill echo restoration')
})

test('OpenAI GPT-compatible developer roles are preserved on custom gateways', () => {
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(edge, /isOpenAiGptLikeModelId\(upstreamModelId\)/u)
  assert.match(edge, /return isGpt5FamilyModelId\(upstreamModelId\) \|\| isOpenAiGptLikeModelId\(upstreamModelId\)/u)
})
