import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { applyVeyrLikeFeedback, buildVeyrAffectPrompt, initialVeyrAffectSnapshot } from '../src/lib/affectEngine.ts'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('like feedback raises pleasure gently with decay across three likes', () => {
  const base = initialVeyrAffectSnapshot(1_000)
  const first = applyVeyrLikeFeedback(base, 1, 1_000)
  const second = applyVeyrLikeFeedback(first, 2, 1_000)
  const third = applyVeyrLikeFeedback(second, 3, 1_000)

  assert.equal(first.pleasure - base.pleasure, 6)
  assert.equal(first.warmth - base.warmth, 2)
  assert.equal(second.pleasure - first.pleasure, 3)
  assert.equal(second.warmth - first.warmth, 1)
  assert.equal(third.pleasure - second.pleasure, 1)
  assert.equal(third.warmth - second.warmth, 0)
})

test('next affect prompt tells Veyr that Mimi liked a recent reply', () => {
  const state = initialVeyrAffectSnapshot(2_000)
  const prompt = buildVeyrAffectPrompt(state, 2_000, {
    event: 'pleased',
    proposedEvent: 'pleased',
    source: 'feedback',
    reason: 'liked',
    markerPayload: null,
  })
  assert.match(prompt, /咪咪刚刚对我最近的一条回复点了喜欢/u)
})

test('chat UI exposes like only through the recent-response handler', () => {
  const page = read('src/pages/ChatPage.tsx')
  const app = read('src/App.tsx')
  assert.match(page, /\.slice\(-3\)/u)
  assert.match(page, /'喜欢'/u)
  assert.match(page, /likedByUserAt/u)
  assert.match(app, /recentAssistantMessages[\s\S]*\.slice\(-3\)/u)
  assert.match(app, /applyVeyrLikeFeedback/u)
  assert.match(app, /if \(!target \|\| target\.meta\?\.likedByUserAt\) return/u)
})
