import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
const read = path => readFileSync(new URL('../'+path, import.meta.url), 'utf8')
const app = read('src/App.tsx')
const edge = read('supabase/functions/openrouter-chat/index.ts')
test('chat fixed prefix excludes history regardless of special message metadata and avoids duplicate tail reminder', () => {
  assert.match(app, /const runtimePinnedPrefixMessageCount = Number\(Boolean\(modelSystemPrompt.trim\(\)\)\)/)
  assert.match(app, /const inspectorPinnedPrefixMessageCount = Number\(Boolean\(inspectorSystemPrompt.trim\(\)\)\)/)
  assert.match(app, /'daily-chat\/openrouter-chat',\s*undefined,\s*workflowLayers,\s*false,/)
})
test('tool continuation overhead is included in summary planning without resummarizing each round', () => {
  assert.match(edge, /const generationTailTokens = estimateTotalTokens/)
  assert.match(edge, /const turnOverhead = estimateTotalTokens[\s\S]*?\+ generationTailTokens/)
  assert.match(edge, /if \(!plan.refresh \|\| \(args.payload.generationRound \?\? 0\) > 0\) return unchanged\(\)/)
})
test('actual branch summary and final runtime token estimates are available without model calls', () => {
  assert.match(edge, /summaryTokens: summaryIndex >= pinnedCount/)
  assert.match(edge, /protectedTokens: summaryIndex >= pinnedCount/)
  assert.match(edge, /rawHistoryTokens: estimateTotalTokens/)
  assert.match(edge, /toolTailTokens: toolTailEstimate/)
  assert.match(edge, /otherTurnTokens: finalTokens - canonicalTokens - toolTailEstimate/)
  assert.match(edge, /inputTokensEstimate: estimateTotalTokens\(messages\) \+ estimateToolSchemaTokens\(tools\)/)
  assert.match(edge, /contextBudgetTokens: runtimeProvider.contextLengthByModel\[resolvedModelId\]/)
  assert.match(app, /serverContextEstimate: response.headers.get\('x-veyr-context-estimate'\)/)
})
