import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('ordinary Chat sends turn-varying injections outside the stable/history message list', () => {
  const app = read('src/App.tsx')
  assert.match(app, /const turnContextMessages: WorkflowRequestMessage\[\] = \[\]/u)
  assert.match(app, /turnContextMessages\.push\(\{[\s\S]*?requestDynamicSystemPromptWithTimeline/u)
  assert.match(app, /turnContextMessages\.push\(libraryTurnSystem\)/u)
  assert.match(app, /turnContextMessages\.push\(\{[\s\S]*?【本轮搜索】/u)
  assert.match(app, /turnContextMessages\.push\(\{[\s\S]*?【Free Gate】/u)
  assert.match(app, /turnContextMessages,/u)
  assert.doesNotMatch(app, /adultRequiredDynamicPrompt/u)
  assert.doesNotMatch(app, /requiredSkillActivationPrompt/u)
})

test('compact first round contains only stable runtime prefix plus the persisted current user', () => {
  const app = read('src/App.tsx')
  const start = app.indexOf('const firstRoundMessages = canRebuildFirstRoundHistory')
  const end = app.indexOf('const firstRoundPinnedPrefixMessageCount', start)
  const block = app.slice(start, end)
  assert.match(block, /runtimePinnedMessageRefs\.has\(message\)/u)
  assert.match(block, /index === latestUserMessageIndex/u)
  assert.doesNotMatch(block, /message\.role === 'system'/u)
  assert.doesNotMatch(block, /message\.role === 'developer'/u)
})

test('server reconstructs or compresses canonical history before adding per-turn context and memory', () => {
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(edge, /turnContextMessages\?: OpenAiMessage\[\]/u)
  assert.match(edge, /if \(Array\.isArray\(payload\.turnContextMessages\)\) return pinned/u)
  const contractStart = edge.indexOf('if (usesTurnContextContract) {')
  const compression = edge.indexOf('const compressionResult = await maybeCompressRuntimeContext(', contractStart)
  const handoff = edge.indexOf("maybeInjectPreviousChatHandoff(resolvedPayload, messages, userId, 'turn')", contractStart)
  const memory = edge.indexOf("maybeInjectMemory(resolvedPayload, messages, userId, injectedMemoryIds, 'turn')", contractStart)
  const turnContext = edge.indexOf('insertTurnContextMessages(messages, resolvedPayload.turnContextMessages)', contractStart)
  assert.ok(contractStart >= 0)
  assert.ok(compression > contractStart)
  assert.ok(memory > compression)
  assert.ok(turnContext > memory)
  assert.ok(handoff > turnContext)
  assert.ok(handoff < edge.indexOf('if (Array.isArray(resolvedPayload.generationTail)', handoff))
})

test('first-turn handoff appends after user and runtime notes without rewriting the cache prefix', () => {
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  const start = edge.indexOf('const maybeInjectPreviousChatHandoff =')
  const end = edge.indexOf('const maybeInjectMemory =', start)
  const handoff = edge.slice(start, end)
  assert.match(handoff, /if \(hasPriorAssistant\) return messages/u)
  assert.match(handoff, /if \(placement === 'turn'\) return \[\.\.\.messages, handoffMessage\]/u)

  const inspectionStart = edge.indexOf('if (contextInspectorMode && userId && !internalLounge)')
  const inspection = edge.slice(inspectionStart, edge.indexOf('if (userId && !internalLounge) {', inspectionStart))
  assert.match(inspection, /const veyrBaseInspection = await applyVeyrBaseInjection\([\s\S]*?maybeInjectPreviousChatHandoff\(\s*resolvedPayload, veyrBaseInspection\.messages, userId, 'turn',[\s\S]*?normalizeMidChatInstructionRolesForProvider\(\s*inspectionWithHandoff,/u)
})


test('plugin and Claude compatibility keep dynamic instructions in the turn-local region', () => {
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  const plugin = read('supabase/functions/_shared/plugin-host-runtime.ts')
  assert.match(edge, /applyPluginMessageMiddleware\(messages, pluginRuntimeContext, 'turn'\)/u)
  assert.match(edge, /usesTurnContextContract \? 'turn' : 'prefix'/u)
  assert.match(edge, /normalizeMidChatInstructionRolesForProvider/u)
  const protocol = read('supabase/functions/_shared/provider-protocol.ts')
  assert.match(protocol, /\[APPLICATION CONTEXT \/ \$\{label\}\]/u)
  assert.match(plugin, /placement: 'prefix' \| 'turn' = 'prefix'/u)
  assert.match(plugin, /const insertTurnMessage/u)
})

test('Context Inspector sends the same turn-context contract as real Chat', () => {
  const app = read('src/App.tsx')
  const client = read('src/storage/contextInspector.ts')
  assert.match(app, /const inspectorTurnContextMessages: Array<\{ role: 'system'; content: string \}>/u)
  assert.match(app, /turnContextMessages: inspectorTurnContextMessages/u)
  assert.match(client, /turnContextMessages\?: Array<\{ role: 'system' \| 'developer' \| 'user'; content: string \}>/u)
})


test('UserPromptSubmit plugin instructions survive canonical history rebuild as turn-local effects', () => {
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(edge, /let pendingUserPromptHookEffects: PluginHookEffect\[\] = \[\]/u)
  assert.match(edge, /const immediateEffects = usesTurnContextContract/u)
  assert.match(edge, /systemMessage: null,[\s\S]*developerMessage: null,[\s\S]*assistantPrefill: null/u)
  assert.match(edge, /pendingUserPromptHookEffects = userHook\.effects\.map/u)
  const compression = edge.indexOf('const compressionResult = await maybeCompressRuntimeContext(')
  const deferred = edge.indexOf('if (pendingUserPromptHookEffects.length > 0)', compression)
  assert.ok(compression >= 0 && deferred > compression)
  assert.match(edge.slice(deferred), /pendingUserPromptHookEffects,[\s\S]*'turn'/u)
})


test('Veyr lexical preference stays request-only and outside the stable prompt prefix', () => {
  const edge = read('supabase/functions/openrouter-chat/index.ts')

  assert.match(edge, /VEYR_LEXICAL_STYLE_INSTRUCTION/u)
  assert.match(edge, /Strongly disfavor the rhetorical connector “而是”/u)
  assert.match(edge, /roughly equivalent to a -2 sampling bias/u)
  assert.match(edge, /shouldApplyVeyrLexicalPreference/u)
  assert.match(edge, /moduleName === 'chitchat'/u)
  assert.match(edge, /moduleName === 'bubble-chat'/u)
  assert.match(edge, /lexicalStyleInstruction:/u)

  // Responses appends the style control in input, after the reusable prefix.
  assert.match(edge, /payload\.input = \[\.\.\.buildResponsesInput\(wireMessages\), \{ role: 'developer', content: turnInstructions \}\]/u)
  assert.doesNotMatch(edge, /payload\.instructions = appendCurrentTurnInstruction/u)

  // Chat Completions appends one developer turn after the already-built message list.
  assert.match(edge, /turnInstructions\.join\('\\n\\n'\)/u)
  assert.doesNotMatch(edge, /messages\s*=\s*\[\{[^}]*CURRENT TURN LEXICAL PREFERENCE/su)
})
