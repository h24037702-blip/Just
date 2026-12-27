import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(path, 'utf8')

test('chat low-data refresh probes tiny session metadata before refetching message bodies', () => {
  const app = read('src/App.tsx')
  const storage = read('src/storage/supabaseSync.ts')
  assert.match(storage, /fetchRemoteSessionSyncHead/u)
  assert.match(storage, /select\('updated_at,current_message_id'\)/u)
  assert.match(app, /head\.updatedAt === session\.updatedAt/u)
  assert.match(app, /head\.currentMessageId === \(session\.currentMessageId \?\? null\)/u)
  assert.match(app, /return\s*\n\s*\}/u)
  assert.match(app, /会话增量探针失败，回退到最近分支刷新/u)
  assert.match(app, /fetchRemoteBranchSegment\(sessionId, session\.currentMessageId, 50\)/u)
})

test('chat low-data optimization does not alter ChatPage rendering or scrolling code', () => {
  const app = read('src/App.tsx')
  const chat = read('src/pages/ChatPage.tsx')
  assert.doesNotMatch(chat, /fetchRemoteSessionSyncHead/u)
  assert.doesNotMatch(chat, /low-data|dataSaver|DATA_SAVER/u)
  assert.match(app, /mergeMessages\(loadedForSession, refreshedMessages\)/u)
  assert.match(app, /applySnapshot\(repairedSessions, \[\.\.\.otherSessionMessages, \.\.\.nextSessionMessages\]\)/u)
})
