import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('returning to the app reconciles durable generations without a model retry', () => {
  const app = read('src/App.tsx')
  assert.match(app, /const recoverGenerationState = useCallback/u)
  assert.match(app, /generationRecoveryInFlightRef/u)
  assert.match(app, /document\.addEventListener\('visibilitychange', handleVisible\)/u)
  assert.match(app, /window\.addEventListener\('pageshow', handlePageShow\)/u)
  assert.match(app, /window\.addEventListener\('online', handleOnline\)/u)
  assert.match(app, /loadRemoteRecoverableGenerations\(user\.id\)/u)
  assert.match(app, /journalToRecoveredAssistant/u)
  assert.match(app, /const trackedGenerationIds = new Set\(generationIdsBySessionRef\.current\.values\(\)\)/u)
  assert.match(app, /entry\.backgroundMode !== 'detached'[\s\S]*entry\.state === 'generating'/u)
  assert.match(app, /!localGenerationIds\.has\(entry\.generationId\)/u)
  assert.match(app, /云端若已接手会继续完成/u)
  assert.doesNotMatch(app, /handleVisible[\s\S]{0,600}sendMessage\(/u)
})


test('visible detached chat polls durable state only while a detached generation exists', () => {
  const app = read('src/App.tsx')
  assert.match(app, /detachedSessionIds\.size === 0/u)
  assert.match(app, /window\.setInterval\(\(\) => \{/u)
  assert.match(app, /document\.visibilityState === 'visible'/u)
  assert.match(app, /void recoverGenerationState\(\)/u)
  assert.match(app, /4000/u)
  assert.match(app, /window\.clearInterval\(interval\)/u)
})


test('thread refresh preserves all loaded messages and streaming can restore a missing placeholder', () => {
  const app = read('src/App.tsx')
  assert.match(app, /const otherSessionMessages = messagesRef\.current\.filter\([\s\S]*?message\.sessionId !== sessionId/u)
  assert.doesNotMatch(app, /message\.sessionId !== sessionId && message\.pending/u)
  assert.match(app, /const recovered = sortMessages\(\[\.\.\.current, next\]\)/u)
  assert.match(app, /messagesRef\.current = recovered[\s\S]*?setMessages\(recovered\)/u)
})


test('active generations cannot be crowded out by terminal history and diagnostics remain recoverable', () => {
  const app = read('src/App.tsx')
  const storage = read('src/storage/chatGenerations.ts')
  assert.match(storage, /\.in\('state', \['saving_user', 'user_saved', 'generating', 'interrupted'\]\)[\s\S]*?\.limit\(100\)/u)
  assert.match(storage, /\.in\('state', \['completed', 'failed', 'stopped'\]\)[\s\S]*?\.limit\(20\)/u)
  assert.match(app, /entry\.state === 'failed'[\s\S]{0,320}removeGenerationJournal\(entry\.generationId\)/u)
  assert.match(app, /!isGenerationDismissed\(entry\.generationId\)/u)
  assert.match(app, /\[GENERATION DIAGNOSTIC\]/u)
  assert.match(app, /message\.meta\?\.generationError\?\.trim\(\)/u)
})

test('virtual generation error cards are locally dismissible and cannot resurrect on the next recovery pass', () => {
  const app = read('src/App.tsx')
  const journal = read('src/lib/chatGenerationJournal.ts')
  assert.match(journal, /dismissGenerationJournal/u)
  assert.match(journal, /isGenerationDismissed/u)
  assert.match(app, /const isVirtualGenerationMessage = Boolean/u)
  assert.match(app, /dismissGenerationJournal\(targetGenerationId\)/u)
  assert.match(app, /targetMessage\.id === targetMessage\.clientId/u)
  assert.match(app, /targetGenerationState === 'failed'/u)
  assert.match(app, /targetGenerationState === 'interrupted'/u)
  assert.match(app, /messagesRef\.current\.filter\([\s\S]{0,220}message\.id !== messageId/u)
})

test('only silent legacy failed placeholders are scrubbed; real partial replies and reasons survive', () => {
  const app = read('src/App.tsx')
  const page = read('src/pages/ChatPage.tsx')
  assert.match(app, /const isLegacyFailedGenerationGhost/u)
  assert.match(app, /message\.meta\?\.generationState === 'failed'/u)
  assert.match(app, /message\.id === message\.clientId/u)
  assert.match(app, /message\.content\.trim\(\)\.length === 0/u)
  assert.match(app, /!message\.meta\?\.generationError\?\.trim\(\)/u)
  assert.match(app, /messages: sanitizeGenerationArtifacts\(loadedInitialSnapshot\.messages\)/u)
  assert.match(app, /sortMessages\(sanitizeGenerationArtifacts\(nextMessages\)\)/u)
  assert.match(page, /本轮生成失败/u)
  assert.match(page, /message\.meta\.generationError/u)
})


test('failed or interrupted assistant remains visible and advances the branch tip', () => {
  const app = read('src/App.tsx')
  assert.match(app, /const byId = new Map<string, ChatMessage>\(\)/u)
  assert.match(app, /if \(message\.clientId\) byId\.set\(message\.clientId, message\)/u)
  assert.match(app, /terminalVirtualStates = new Set\(\['failed', 'interrupted', 'stopped'\]\)/u)
  assert.match(app, /currentMessageId: assistantClientId/u)
  assert.match(app, /applySnapshot\(failedSessions, failedMessages\)/u)
})


test('chat failures are persistent screenshot-friendly diagnostics and are included in later context', () => {
  const app = read('src/App.tsx')
  assert.match(app, /const formatChatGenerationFailure/u)
  assert.match(app, /余额或额度不足/u)
  assert.match(app, /上游限流或请求过于频繁/u)
  assert.match(app, /连接授权或密钥被上游拒绝/u)
  assert.match(app, /visibleFailureDiagnostic = formatChatGenerationFailure/u)
  assert.match(app, /generationError: visibleFailureDiagnostic/u)
  assert.match(app, /\[GENERATION DIAGNOSTIC\]/u)
  assert.doesNotMatch(app, /window\.alert\(formatChatGenerationFailure/u)
})
