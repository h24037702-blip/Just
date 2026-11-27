import assert from 'node:assert/strict'
import test from 'node:test'

const { isAllowedBrowserOrigin, parseAllowedOrigins } = await import(
  '../supabase/functions/_shared/cors.ts'
)

test('default browser origins stay allowed without extra configuration', () => {
  assert.equal(isAllowedBrowserOrigin('https://h24037702-blip.github.io', []), true)
  assert.equal(isAllowedBrowserOrigin('https://just.h24037702.workers.dev', []), true)
  assert.equal(isAllowedBrowserOrigin('https://abc123-just.h24037702.workers.dev', []), true)
  assert.equal(isAllowedBrowserOrigin('https://preview-20261127.h24037702.workers.dev', []), true)
  assert.equal(isAllowedBrowserOrigin('http://localhost:5173', []), true)
  assert.equal(isAllowedBrowserOrigin('http://127.0.0.1:4173', []), true)
  assert.equal(isAllowedBrowserOrigin('https://someone.github.io', []), false)
  assert.equal(isAllowedBrowserOrigin('https://h24037702-blip.github.io.evil.example', []), false)
  assert.equal(isAllowedBrowserOrigin('https://just.someone-else.workers.dev', []), false)
  assert.equal(isAllowedBrowserOrigin('https://evil.h24037702.workers.dev.attacker.example', []), false)
})

test('configured extra origins add exact fork origins', () => {
  const extra = parseAllowedOrigins(' https://someone.github.io/ ,, https://nest.example.com ')
  assert.deepEqual(extra, ['https://someone.github.io', 'https://nest.example.com'])
  assert.equal(isAllowedBrowserOrigin('https://someone.github.io', extra), true)
  assert.equal(isAllowedBrowserOrigin('https://nest.example.com', extra), true)
  assert.equal(isAllowedBrowserOrigin('https://someone.github.io.evil.example', extra), false)
})

test('missing configuration yields no extra origins', () => {
  assert.deepEqual(parseAllowedOrigins(undefined), [])
  assert.deepEqual(parseAllowedOrigins(''), [])
})
