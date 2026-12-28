import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('ordinary chat stays on foreground streaming instead of silently auto-detaching', () => {
  const app = read('src/App.tsx')
  assert.match(app, /const CHAT_AUTO_DETACH_ENABLED = false/u)
  assert.match(app, /if \(CHAT_AUTO_DETACH_ENABLED && detachedEligible && await isDetachedChatWorkerAvailable\(\)\)/u)
  assert.match(app, /const postChatRound = \(body: Record<string, unknown>\) =>[\s\S]*?fetch\(/u)
  assert.match(app, /updateGenerationJournal\(\{ assistantText: assistantContent, state: 'generating' \}\)/u)
  assert.match(app, /document\.visibilityState === 'hidden'[\s\S]*?flushGenerationJournalNow\(\)/u)
  assert.match(app, /window\.addEventListener\('pagehide', handleGenerationPageHide\)/u)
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
  assert.match(edge, /Array\.isArray\(resolvedPayload\.generationTail\)[\s\S]*?&& \(internalWorker \|\| \(userId && !internalLounge && compressionModule === 'chat'/u)
  assert.match(edge, /tail.length > 64 \|\| tailBytes > 256 \* 1024/u)
  assert.match(edge, /tailBytes > 256 \* 1024/u)
  assert.match(worker, /body\["generationTail"\] = snapshot\.get\("tail", \[\]\)/u)
  assert.match(worker, /body\["generationRound"\] = round_index \* 10/u)
  assert.doesNotMatch(worker, /full.*history/iu)
})

test('legacy detached worker remains gated behind explicit disabled auto-handoff', () => {
  const app = read('src/App.tsx')
  assert.match(app, /const CHAT_AUTO_DETACH_ENABLED = false/u)
  assert.match(app, /if \(CHAT_AUTO_DETACH_ENABLED && detachedEligible && await isDetachedChatWorkerAvailable\(\)\)/u)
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
