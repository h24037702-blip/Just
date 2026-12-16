import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  buildChatBranchPath,
  diffChatBranches,
  listChatBranchTips,
} from '../src/lib/chatBranchDiff.ts'

const message = (id, parentMessageId, role, content, createdAt) => ({
  id,
  sessionId: 'session-1',
  role,
  content,
  createdAt,
  clientId: id,
  clientCreatedAt: null,
  parentMessageId,
  branchPosition: 0,
})

const tree = [
  message('u1', null, 'user', 'root user', '2026-12-16T01:00:00Z'),
  message('a1', 'u1', 'assistant', 'shared answer', '2026-12-16T01:00:01Z'),
  message('u2a', 'a1', 'user', 'branch A question', '2026-12-16T01:01:00Z'),
  message('a2a', 'u2a', 'assistant', 'branch A answer', '2026-12-16T01:01:01Z'),
  message('u2b', 'a1', 'user', 'branch B question', '2026-12-16T01:02:00Z'),
  message('a2b', 'u2b', 'assistant', 'branch B answer', '2026-12-16T01:02:01Z'),
]

test('Branch Diff reconstructs both ancestry paths and keeps only messages after the common ancestor', () => {
  assert.deepEqual(
    buildChatBranchPath(tree, 'a2a').map((item) => item.id),
    ['u1', 'a1', 'u2a', 'a2a'],
  )
  const diff = diffChatBranches(tree, 'a2a', 'a2b')
  assert.equal(diff.commonAncestor?.id, 'a1')
  assert.deepEqual(diff.leftOnly.map((item) => item.id), ['u2a', 'a2a'])
  assert.deepEqual(diff.rightOnly.map((item) => item.id), ['u2b', 'a2b'])
})

test('Branch Diff lists only persisted leaves as selectable tips', () => {
  const tips = listChatBranchTips([
    ...tree,
    {
      ...message('pending', 'a2a', 'assistant', 'streaming', '2026-12-16T01:03:00Z'),
      pending: true,
    },
  ])
  assert.deepEqual(tips.map((tip) => tip.id), ['a2a', 'a2b'])
  assert.equal(tips[0]?.depth, 4)
  assert.match(tips[1]?.preview ?? '', /branch B answer/u)
})

test('Branch Diff ancestry walk is cycle-safe for malformed imported trees', () => {
  const cyclic = [
    message('x', 'y', 'user', 'x', '2026-12-16T01:00:00Z'),
    message('y', 'x', 'assistant', 'y', '2026-12-16T01:00:01Z'),
  ]
  const path = buildChatBranchPath(cyclic, 'x')
  assert.deepEqual(new Set(path.map((item) => item.id)), new Set(['x', 'y']))
  assert.equal(path.length, 2)
})

test('Chat exposes a read-only branch comparison panel without switching or sending', () => {
  const page = readFileSync(new URL('../src/pages/ChatPage.tsx', import.meta.url), 'utf8')
  assert.match(page, /分支对比/u)
  assert.match(page, /fetchRemoteMessages\(user\.id, session\.id\)/u)
  assert.match(page, /diffChatBranches/u)
  assert.match(page, /只读比较。A 是当前分支/u)

  const start = page.indexOf('const handleOpenBranchDiff = async')
  const end = page.indexOf('const handleOpenCheckpoints', start)
  const handler = page.slice(start, end)
  assert.ok(start >= 0 && end > start)
  assert.doesNotMatch(handler, /onSendMessage|onSwitchBranch|onBranchFromMessage|onRegenerateMessage/u)
})

test('Branch Diff panel has a responsive two-column comparison surface', () => {
  const css = readFileSync(new URL('../src/pages/ChatPage.css', import.meta.url), 'utf8')
  assert.match(css, /\.branch-diff-columns/u)
  assert.match(css, /grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/u)
  assert.match(css, /@media \(max-width: 640px\)[\s\S]*\.branch-diff-columns \{ grid-template-columns: 1fr; \}/u)
})
