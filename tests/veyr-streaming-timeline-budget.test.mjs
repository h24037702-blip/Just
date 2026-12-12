import assert from 'node:assert/strict'
import test from 'node:test'

import { reconcileChatTimeline } from '../src/lib/stableChatTimeline.ts'

const message = (id, content, pending = false) => ({
  id,
  sessionId: 's',
  role: id === 'a' ? 'assistant' : 'user',
  content,
  createdAt: id === 'a' ? '2026-12-12T00:00:01.000Z' : '2026-12-12T00:00:00.000Z',
  clientId: id,
  clientCreatedAt: null,
  pending,
})
test('streaming delta patches one row without rebuilding or sorting the timeline', () => {
  const stableUser = message('u', 'hello')
  const initial = reconcileChatTimeline(null, [stableUser, message('a', 'a', true)], [])
  const next = reconcileChatTimeline(
    initial,
    [stableUser, message('a', 'a longer reply', true)],
    [],
  )
  assert.equal(next.metrics.rebuilt, false)
  assert.equal(next.metrics.sorted, false)
  assert.equal(next.metrics.patchedRows, 1)
  assert.equal(next.items[1].type === 'message' && next.items[1].message.content, 'a longer reply')
})
