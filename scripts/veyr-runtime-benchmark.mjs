import { performance } from 'node:perf_hooks'
import { reconcileChatTimeline } from '../src/lib/stableChatTimeline.ts'

const encoder = new TextEncoder()
const bytes = (value) => encoder.encode(JSON.stringify(value)).byteLength
const now = new Date('2026-12-12T00:00:00.000Z').getTime()
const message = (index, content, pending = false) => ({
  id: `message-${index}`,
  sessionId: 'benchmark-session',
  role: index % 2 === 0 ? 'user' : 'assistant',
  content,
  createdAt: new Date(now + index * 1_000).toISOString(),
  parentMessageId: index > 0 ? `message-${index - 1}` : null,
  pending,
})

const history = Array.from({ length: 100 }, (_, index) =>
  message(index, `${index}: ${'跨线程上下文与连续性。'.repeat(20)}`))
const current = message(100, '继续刚才的工作。')
const baselineRequest = {
  conversationId: 'benchmark-session',
  messages: [...history, current].map(({ role, content }) => ({ role, content })),
}
const incrementalRequest = {
  conversationId: 'benchmark-session',
  branchTipMessageId: current.id,
  messages: [{ role: current.role, content: current.content }],
}

const letters = []
let timeline = reconcileChatTimeline(null, [...history, { ...current, role: 'assistant', pending: true }], letters)
let rebuilds = Number(timeline.metrics.rebuilt)
let sorts = Number(timeline.metrics.sorted)
let patchedRows = timeline.metrics.patchedRows
const startedAt = performance.now()
for (let delta = 1; delta <= 100; delta += 1) {
  const messages = [
    ...history,
    { ...current, role: 'assistant', pending: true, content: '流式增量'.repeat(delta) },
  ]
  timeline = reconcileChatTimeline(timeline, messages, letters)
  rebuilds += Number(timeline.metrics.rebuilt)
  sorts += Number(timeline.metrics.sorted)
  patchedRows += timeline.metrics.patchedRows
}
const elapsedMs = performance.now() - startedAt

console.log(JSON.stringify({
  workload: { historicalMessages: history.length, streamingDeltas: 100 },
  firstRequest: {
    beforeBytes: bytes(baselineRequest),
    afterBytes: bytes(incrementalRequest),
    reductionPercent: Number((100 * (1 - bytes(incrementalRequest) / bytes(baselineRequest))).toFixed(2)),
  },
  streamingTimeline: {
    rebuilds,
    sorts,
    patchedRows,
    elapsedMs: Number(elapsedMs.toFixed(3)),
    baselineSortsForEquivalentDeltas: 100,
  },
}, null, 2))
