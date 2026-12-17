import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('ordinary chat hands compatible turns to detached worker without full-history upload', () => {
  const app = read('src/App.tsx')
  assert.match(app, /isDetachedChatWorkerAvailable\(\)/u)
  assert.match(app, /enqueueDetachedChatGeneration\(generationId/u)
  assert.match(app, /requestBody:\s*detachedRequestBody/u)
  assert.match(app, /messages:\s*firstRoundMessages/u)
  assert.match(app, /branchTipMessageId:\s*savedUserMessageId/u)
  assert.match(app, /snapshotMcpToolRoutes/u)
  assert.match(app, /DETACHED_CHAT_UNSUPPORTED_TOOL_NAMES/u)
  assert.match(app, /detachedPassiveUnsupportedToolNames/u)
  assert.match(app, /detachedTools = \(mcpTools \?\? \[\]\)\.filter/u)
  assert.match(app, /detachedPassiveUnsupportedToolNames\.has\(name\) && !imageToolRequested/u)
  assert.match(app, /detachedTools\.length > 0 \? \{ tools: detachedTools \}/u)
  assert.match(app, /!libraryFileScopeLocked/u)
  assert.match(app, /detachedAccepted = true/u)
  assert.doesNotMatch(app, /detachedRequestBody[\s\S]{0,1200}messages:\s*messagesPayload/u)
})

test('detached stop is explicit and ordinary navigation is not a stop request', () => {
  const app = read('src/App.tsx')
  const storage = read('src/storage/detachedChat.ts')
  assert.match(app, /requestStopChatGeneration\(generationId\)/u)
  assert.match(storage, /veyr_request_stop_chat_generation/u)
  assert.doesNotMatch(app, /visibilitychange[\s\S]{0,800}requestStopChatGeneration/u)
  assert.doesNotMatch(app, /pageshow[\s\S]{0,800}requestStopChatGeneration/u)
})

test('worker follow-up rounds keep canonical reconstruction plus a bounded generation tail', () => {
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  const worker = read('scripts/veyr-chat-worker/worker.py')
  assert.match(edge, /generationTail\?: OpenAiMessage\[\]/u)
  assert.match(edge, /internalWorker && Array\.isArray\(resolvedPayload\.generationTail\)/u)
  assert.match(edge, /tailBytes > 256 \* 1024/u)
  assert.match(worker, /body\["generationTail"\] = snapshot\.get\("tail", \[\]\)/u)
  assert.match(worker, /body\["generationRound"\] = round_index \* 10/u)
  assert.doesNotMatch(worker, /full.*history/iu)
})

test('worker offline remains a foreground fail-soft path', () => {
  const app = read('src/App.tsx')
  assert.match(app, /if \(detachedEligible && await isDetachedChatWorkerAvailable\(\)\)/u)
  assert.match(app, /Fail-soft: no fresh worker heartbeat/u)
  assert.match(app, /acceptSend\(\)[\s\S]{0,600}const postChatRound/u)
})


test('detached UI only promises page freedom after a real cloud handoff', () => {
  const app = read('src/App.tsx')
  const page = read('src/pages/ChatPage.tsx')
  assert.match(app, /detachedAccepted = true[\s\S]{0,200}setSessionDetached\(sessionId, true\)/u)
  assert.match(app, /isDetached=\{detachedSessionIds\.has\(activeSession\.id\)\}/u)
  assert.match(page, /isDetached \? '已交给云端 · 可以离开页面' : '生成中…'/u)
})


test('tool compatibility fallback never retries quota or auth failures', () => {
  const app = read('src/App.tsx')
  const worker = read('scripts/veyr-chat-worker/worker.py')
  assert.match(app, /\[400, 404, 405, 415, 422\]\.includes\(response\.status\)/u)
  assert.doesNotMatch(app, /response\.status >= 400 && response\.status < 500/u)
  assert.match(worker, /status in \(400, 404, 405, 415, 422\)/u)
  assert.doesNotMatch(worker, /400 <= status < 500/u)
})


test('Bilibili External MCP reads stay foreground so local purification cannot be bypassed', () => {
  const app = read('src/App.tsx')
  assert.match(app, /detachedHasUnsupportedTool = detachedToolNames\.some/u)
  assert.match(app, /name\.startsWith\('ext_bilibili__'\)/u)
  assert.match(app, /&& !detachedHasUnsupportedTool/u)
})
