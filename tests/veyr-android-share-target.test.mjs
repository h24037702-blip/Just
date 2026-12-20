import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  consumeVeyrShareTargetUrl,
  mergePendingChatDraft,
} from '../src/lib/androidShareTarget.ts'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Android share target composes title text and URL while preserving unrelated query/hash state', () => {
  const result = consumeVeyrShareTargetUrl(
    'https://veyr.example/?noFx=1&veyr_share_target=1&share_title=Title&share_text=Body&share_url=https%3A%2F%2Fexample.com%2Fa%23b#/home',
  )
  assert.ok(result)
  assert.equal(result.draft, 'Title\n\nBody\n\nhttps://example.com/a#b')
  assert.equal(result.cleanedUrl, '/?noFx=1#/home')
})

test('Android share target does not duplicate a URL already present in shared text', () => {
  const result = consumeVeyrShareTargetUrl(
    'https://veyr.example/?veyr_share_target=1&share_text=See%20https%3A%2F%2Fexample.com&share_url=https%3A%2F%2Fexample.com',
  )
  assert.equal(result?.draft, 'See https://example.com')
})

test('pending share content merges with an existing draft instead of overwriting it', () => {
  assert.equal(mergePendingChatDraft('existing', 'shared'), 'existing\n\nshared')
  assert.equal(mergePendingChatDraft('same', 'same'), 'same')
})

test('PWA manifest registers a GET-only text share target', () => {
  const manifest = JSON.parse(read('public/manifest.webmanifest'))
  assert.deepEqual(manifest.share_target, {
    action: './?veyr_share_target=1',
    method: 'GET',
    enctype: 'application/x-www-form-urlencoded',
    params: {
      title: 'share_title',
      text: 'share_text',
      url: 'share_url',
    },
  })
  assert.equal(Object.hasOwn(manifest.share_target.params, 'files'), false)
})

test('App stores shared content as a pending Chat draft and never auto-sends it', () => {
  const app = read('src/App.tsx')
  const chat = read('src/pages/ChatPage.tsx')
  assert.match(app, /consumeVeyrShareTargetUrl\(window\.location\.href\)/u)
  assert.match(app, /mergePendingChatDraft/u)
  assert.match(app, /VEYR_PENDING_CHAT_DRAFT_KEY/u)
  assert.match(app, /VEYR_PENDING_SHARE_ROUTE_KEY/u)
  assert.match(app, /navigate\('\/chat', \{ replace: true \}\)/u)
  assert.match(chat, /sessionStorage\.getItem\('veyr\.chat\.pending-draft\.v1'\)/u)
  assert.doesNotMatch(app, /consumeVeyrShareTargetUrl[\s\S]{0,1000}submitDraft\(/u)
})

test('share-target manifest update advances the PWA cache generation', () => {
  const sw = read('public/sw.js')
  assert.match(sw, /veyr-app-shell-v23/u)
  assert.match(sw, /veyr-runtime-v23/u)
})
