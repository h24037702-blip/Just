import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(path, 'utf8')

test('context inspector is read-only and bypasses chat quota', () => {
  const source = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(source, /contextInspectorMode = payload\.mode === 'context_inspector'/u)
  assert.match(source, /imageDiagnosticMode = payload\.mode === 'image_diagnostic'/u)
  assert.match(source, /const rpSummaryNeedsModel = rpSummaryMode && rpSummaryAction === 'summarize'/u)
  assert.match(source, /const chatSummaryNeedsModel = chatSummaryMode && chatSummaryAction === 'summarize'/u)
  assert.match(source, /if \(\s*userId\s*&& !contextInspectorMode\s*&& !visionDiagnosticMode\s*&& !imageDiagnosticMode\s*&& !\(rpSummaryMode && !rpSummaryNeedsModel\)\s*&& !\(chatSummaryMode && !chatSummaryNeedsModel\)\s*\) \{\s*const quota = await consumeQuota/u)
  assert.match(source, /Read-only inspector: never calls the summarizer and never writes compression_cache/u)
  assert.match(source, /source: 'would-resummarize'/u)
})

test('context inspector returns message preview before vision signing or provider request', () => {
  const source = read('supabase/functions/openrouter-chat/index.ts')
  const inspectIndex = source.indexOf("if (contextInspectorMode && userId && !internalLounge)")
  const visionIndex = source.indexOf('messages = await attachVisionAssetsToMessages', inspectIndex)
  const upstreamIndex = source.indexOf('const providerResult = await requestProvider', inspectIndex)
  assert.ok(inspectIndex >= 0)
  assert.ok(visionIndex > inspectIndex)
  assert.ok(upstreamIndex > inspectIndex)
  assert.match(source.slice(inspectIndex, visionIndex), /return new Response\(JSON\.stringify/u)
  assert.doesNotMatch(source.slice(inspectIndex, visionIndex), /createSignedUrl/u)
})

test('chat UI exposes a read-only context inspector through the existing header menu', () => {
  const app = read('src/App.tsx')
  const page = read('src/pages/ChatPage.tsx')
  const client = read('src/storage/contextInspector.ts')
  assert.match(app, /inspectSessionContext/u)
  assert.match(app, /resolveConversationRuntimePrompt\(sessionId\)/u)
  assert.match(app, /branchTipMessageId/u)
  assert.match(page, />\s*上下文检查\s*</u)
  assert.match(page, /只读预览。不会调用聊天模型、不会重算摘要/u)
  assert.match(client, /mode: 'context_inspector'/u)
})


test('complete Chat history bypasses database reconstruction only with compression disabled', () => {
  const source = read('supabase/functions/openrouter-chat/index.ts')
  const client = read('src/storage/contextInspector.ts')
  assert.match(client, /clientHistoryComplete\?: boolean/u)
  assert.match(source, /clientHistoryComplete\?: boolean/u)
  assert.match(source, /payload\.clientHistoryComplete === true/u)
  assert.match(source, /payload\.clientHistoryComplete === true\s*&& !compressionEnabled/u)
  assert.match(source, /resolveChatCompressionPlan\(\{/u)
  const fastPath = source.indexOf('const canUseCompleteClientHistory')
  const fullFetch = source.indexOf('const fullHistory = compressionModule')
  assert.ok(fastPath >= 0 && fastPath < fullFetch)
})


test('Context Inspector always pins the stable prompt even without a Workflow preset', () => {
  const app = read('src/App.tsx')
  assert.match(app, /const inspectorPinnedPrefixMessageCount = Math\.max\([\s\S]*?messagesPayload\.length - inspectorHistoryMessageCount/u)
  assert.match(app, /pinnedPrefixMessageCount: inspectorPinnedPrefixMessageCount/u)
  assert.doesNotMatch(app, /workflowPinnedPrefixMessageCount/u)
})


test('Context Inspector reports cache locality from the stable baseline to the final turn request', () => {
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  const client = read('src/storage/contextInspector.ts')
  const page = read('src/pages/ChatPage.tsx')
  assert.match(edge, /const baselineInspectionMessages = inspection\.messages/u)
  assert.match(edge, /scope: 'messages-only'/u)
  assert.match(edge, /const stablePrefixTokens = estimateTotalTokens/u)
  assert.match(edge, /const canonicalHistoryTokens = estimateTotalTokens/u)
  assert.match(edge, /commonPrefixMessageCount/u)
  assert.match(edge, /reusablePrefixRatio/u)
  assert.match(edge, /firstChangedLayer/u)
  assert.match(edge, /toolSchemaTokens: null/u)
  assert.match(client, /cacheBreakdown\?:/u)
  assert.match(page, /稳定前缀：/u)
  assert.match(page, /本轮动态层：/u)
  assert.match(page, /消息共同前缀：/u)
  assert.match(page, /只读快照不报伪精确值/u)
})
