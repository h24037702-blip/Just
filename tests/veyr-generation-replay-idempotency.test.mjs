import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const edge = readFileSync(
  new URL('../supabase/functions/openrouter-chat/index.ts', import.meta.url),
  'utf8',
)

test('duplicate generation rounds reuse durable state even when reconstructed payload drifts', () => {
  assert.match(edge, /duplicate generation round payload drift; reusing durable round state/u)
  assert.doesNotMatch(edge, /generation round payload does not match the original request/u)

  const mismatchIndex = edge.indexOf("existing.request_fingerprint !== requestFingerprint")
  const replayIndex = edge.indexOf("existing.state === 'completed'", mismatchIndex)
  const pendingIndex = edge.indexOf("return { action: 'pending'", mismatchIndex)

  assert.ok(mismatchIndex >= 0)
  assert.ok(replayIndex > mismatchIndex)
  assert.ok(pendingIndex > replayIndex)
})
