import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('ordinary Chat stays foreground, preserves partial text, and flushes before mobile suspension', () => {
  const app = read('src/App.tsx')
  assert.match(app, /const CHAT_AUTO_DETACH_ENABLED = false/u)
  assert.match(app, /updateGenerationJournal\(\{ assistantText: assistantContent, state: 'generating' \}\)/u)
  assert.match(app, /const flushGenerationJournalNow/u)
  assert.match(app, /document\.visibilityState === 'hidden'[\s\S]*?flushGenerationJournalNow\(\)/u)
  assert.match(app, /window\.addEventListener\('pagehide', handleGenerationPageHide\)/u)
  assert.doesNotMatch(app, /onActiveSessionChange[\s\S]{0,1200}\.abort\(/u)
})

test('generation persistence is ordered and recovery never shrinks a newer partial', () => {
  const app = read('src/App.tsx')
  assert.match(app, /let remoteGenerationPersistChain: Promise<void> = Promise\.resolve\(\)/u)
  assert.match(app, /queueRemoteGenerationPersist/u)
  assert.match(app, /entryUpdatedAt >= existingUpdatedAt/u)
  assert.match(app, /alternate\.assistantText\.length > selected\.assistantText\.length/u)
  assert.match(app, /selected = \{ \.\.\.selected, assistantText: alternate\.assistantText \}/u)
})

test('foreground generating state is interrupted only when its live local ownership is gone', () => {
  const app = read('src/App.tsx')
  const generations = read('src/storage/chatGenerations.ts')
  assert.doesNotMatch(generations, /row\.state === 'generating'\s*\?\s*'interrupted'/u)
  assert.match(app, /entry\.backgroundMode !== 'detached'/u)
  assert.match(app, /entry\.state === 'generating'/u)
  assert.match(app, /!localGenerationIds\.has\(entry\.generationId\)/u)
  assert.match(app, /!trackedGenerationIds\.has\(entry\.generationId\)/u)
  assert.match(app, /state: 'interrupted' as const/u)
})

test('failed diagnostics keep partial body and exact error context', () => {
  const app = read('src/App.tsx')
  assert.match(app, /content: assistantContent/u)
  assert.match(app, /generationError: visibleFailureDiagnostic/u)
  assert.match(app, /\[GENERATION DIAGNOSTIC\]/u)
  assert.match(app, /余额或额度不足/u)
  assert.match(app, /上游限流或请求过于频繁/u)
  assert.match(app, /连接授权或密钥被上游拒绝/u)
})

test('history rendering fails open when parent metadata is damaged', () => {
  const app = read('src/App.tsx')
  assert.match(app, /const selectVisibleChatMessages/u)
  assert.match(app, /loadedRootIsOutsideBranch \|\| suspiciouslyShortBranch/u)
  assert.match(app, /return sessionMessages/u)
  assert.match(app, /const shouldRunFullHistoryRescue/u)
  assert.match(app, /fetchRemoteMessages\(user\.id, sessionId\)/u)
  assert.match(app, /const branchChainLooksBroken/u)
  assert.match(app, /fetchRemoteMessagesPage\(user\.id, sessionId, \{ limit: 200 \}\)/u)
})

test('remote delete failures do not become local ghost deletes', () => {
  const app = read('src/App.tsx')
  const page = read('src/pages/ChatPage.tsx')
  const drawer = read('src/components/SessionsDrawer.tsx')
  assert.match(app, /删除云端消息失败；保留当前消息，避免刷新后复活/u)
  assert.match(app, /删除云端会话失败；保留当前会话，避免刷新后复活/u)
  assert.match(page, /await onDeleteMessage\(pendingDelete\.id\)/u)
  assert.match(drawer, /await onDeleteSession\(pendingDeleteId\)/u)
})

test('chat local persistence cannot throw through the streaming or draft UI', () => {
  const journal = read('src/lib/chatGenerationJournal.ts')
  const storage = read('src/storage/chatStorage.ts')
  const page = read('src/pages/ChatPage.tsx')
  assert.match(journal, /无法写入本地 generation 现场/u)
  assert.match(storage, /window\.addEventListener\('pagehide', flushWrite\)/u)
  assert.match(storage, /document\.visibilityState === 'hidden'\) flushWrite\(\)/u)
  assert.match(page, /保存聊天草稿失败；输入框内容仍保留在内存中/u)
})

test('stale lazy chunks cannot auto-reload the whole app during active chat generation', () => {
  const main = read('src/main.tsx')
  assert.match(main, /const hasRecentActiveChatGeneration/u)
  assert.match(main, /if \(hasRecentActiveChatGeneration\(\)\)/u)
  assert.match(main, /已延后 stale chunk 整页恢复/u)
  assert.match(main, /event\?\.preventDefault\(\)/u)
})

test('authenticated session creation never falls back to a local shadow thread', () => {
  const app = read('src/App.tsx')
  assert.match(app, /创建云端会话失败；未创建本地影子会话/u)
  assert.match(app, /console\.warn\('创建云端会话失败；未创建本地影子会话', error\)[\s\S]{0,100}throw error/u)
})


test('late generation recovery cannot rewind the active chat branch tip', () => {
  const app = read('src/App.tsx')
  const sync = read('src/storage/supabaseSync.ts')

  assert.match(app, /const currentSessionTip = sessionsRef\.current\.find/u)
  assert.match(app, /currentSessionTip && currentSessionTip !== entry\.userMessageId/u)
  assert.match(app, /recovered\.push\(journalToRecoveredAssistant\(entry\)\)[\s\S]{0,120}continue/u)
  assert.doesNotMatch(sync, /guardStaleParentTip|__veyr_guard_stale_parent_tip/u)
})

test('sessions already rewound by historical recovery expose newer rows and repair the canonical tip', () => {
  const app = read('src/App.tsx')
  assert.match(app, /const isHistoricalRecoveryMessage/u)
  assert.match(app, /recovered-diagnostic/u)
  assert.match(app, /durable-replay/u)
  assert.match(app, /hasLogicallyNewerMessagesOutsideRecoveredBranch/u)
  assert.match(app, /sortMessagesByLogicalTime\(sessionMessages\)/u)
  assert.match(app, /branchTipIsHistoricalRecovery/u)
  assert.match(app, /fetchRemoteMessagesPage\(user\.id, sessionId, \{ limit: 200 \}\)/u)
  assert.match(app, /await setRemoteCurrentBranch\(sessionId, repairTip\.id\)/u)
  assert.match(app, /repairedCurrentMessageId = repairTip\.id/u)
  assert.match(app, /currentMessageId: repairedCurrentMessageId/u)
})
