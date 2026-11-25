import assert from 'node:assert/strict'
import test from 'node:test'
import worker from '../cloudflare/library-worker/worker.js'

const OWNER = '11111111-1111-4111-8111-111111111111'
const OTHER = '22222222-2222-4222-8222-222222222222'
const SECRET = 'test-bridge-secret'

class FakeR2 {
  constructor() { this.items = new Map() }
  async put(key, body, options = {}) {
    const bytes = new Uint8Array(await new Response(body).arrayBuffer())
    const etag = `\"${bytes.length}-${key.length}\"`
    this.items.set(key, { bytes, etag, uploaded: new Date('2026-11-25T00:00:00Z'), httpMetadata: options.httpMetadata || {} })
    return { etag, httpEtag: etag }
  }
  async get(key) {
    const item = this.items.get(key)
    if (!item) return null
    return {
      body: new Blob([item.bytes]),
      size: item.bytes.length,
      etag: item.etag,
      httpEtag: item.etag,
      uploaded: item.uploaded,
      httpMetadata: item.httpMetadata,
    }
  }
  async head(key) {
    const item = this.items.get(key)
    if (!item) return null
    return { size: item.bytes.length, etag: item.etag, httpEtag: item.etag, uploaded: item.uploaded, httpMetadata: item.httpMetadata }
  }
  async delete(key) { this.items.delete(key) }
  async list({ prefix = '', cursor, limit = 100 }) {
    const all = [...this.items.keys()].filter((key) => key.startsWith(prefix)).sort()
    const start = cursor ? Number(cursor) : 0
    const selected = all.slice(start, start + limit)
    const next = start + selected.length
    return {
      objects: selected.map((key) => {
        const item = this.items.get(key)
        return { key, size: item.bytes.length, etag: item.etag, httpEtag: item.etag, uploaded: item.uploaded }
      }),
      truncated: next < all.length,
      cursor: next < all.length ? String(next) : undefined,
    }
  }
}

const makeEnv = () => ({ LIBRARY: new FakeR2(), VEYR_LIBRARY_BRIDGE_SECRET: SECRET })
const headers = (owner = OWNER) => ({ authorization: `Bearer ${SECRET}`, 'x-veyr-owner': owner })

test('worker rejects requests without the machine secret', async () => {
  const env = makeEnv()
  const response = await worker.fetch(new Request('https://example.test/v1/list', {
    method: 'POST', headers: { 'x-veyr-owner': OWNER }, body: '{}',
  }), env)
  assert.equal(response.status, 401)
})

test('worker rejects malformed owners before touching R2', async () => {
  const env = makeEnv()
  const response = await worker.fetch(new Request('https://example.test/v1/list', {
    method: 'POST', headers: headers('not-a-uuid'), body: '{}',
  }), env)
  assert.equal(response.status, 400)
  assert.equal(env.LIBRARY.items.size, 0)
})

test('object keys are forcibly scoped to the authenticated owner prefix', async () => {
  const env = makeEnv()
  const put = await worker.fetch(new Request(`https://example.test/v1/object?key=${encodeURIComponent(`${OTHER}/novel.txt`)}`, {
    method: 'PUT', headers: { ...headers(), 'content-type': 'text/plain' }, body: 'hello',
  }), env)
  assert.equal(put.status, 200)
  assert.equal(env.LIBRARY.items.has(`${OTHER}/novel.txt`), false)
  assert.equal(env.LIBRARY.items.has(`${OWNER}/${OTHER}/novel.txt`), true)
})

test('put, get, head, list and delete round-trip under one owner', async () => {
  const env = makeEnv()
  const key = 'books/test.txt'
  const url = `https://example.test/v1/object?key=${encodeURIComponent(key)}`

  const put = await worker.fetch(new Request(url, {
    method: 'PUT', headers: { ...headers(), 'content-type': 'text/plain' }, body: 'Veyr library',
  }), env)
  assert.equal(put.status, 200)

  const head = await worker.fetch(new Request(url, { method: 'HEAD', headers: headers() }), env)
  assert.equal(head.status, 200)
  assert.equal(Number(head.headers.get('content-length')), 12)

  const get = await worker.fetch(new Request(url, { method: 'GET', headers: headers() }), env)
  assert.equal(get.status, 200)
  assert.equal(await get.text(), 'Veyr library')

  const list = await worker.fetch(new Request('https://example.test/v1/list', {
    method: 'POST', headers: { ...headers(), 'content-type': 'application/json' }, body: JSON.stringify({ prefix: 'books/' }),
  }), env)
  assert.equal(list.status, 200)
  const listing = await list.json()
  assert.deepEqual(listing.objects.map((item) => item.key), [`${OWNER}/books/test.txt`])

  const del = await worker.fetch(new Request(url, { method: 'DELETE', headers: headers() }), env)
  assert.equal(del.status, 204)
  assert.equal(env.LIBRARY.items.size, 0)
})

test('path traversal is rejected', async () => {
  const env = makeEnv()
  const response = await worker.fetch(new Request(`https://example.test/v1/object?key=${encodeURIComponent('../other.txt')}`, {
    method: 'GET', headers: headers(),
  }), env)
  assert.equal(response.status, 400)
})


test('safe filenames containing double dots are allowed while traversal segments stay blocked', async () => {
  const env = makeEnv()
  const url = `https://example.test/v1/object?key=${encodeURIComponent('books/volume..2.txt')}`
  const put = await worker.fetch(new Request(url, {
    method: 'PUT', headers: { ...headers(), 'content-type': 'text/plain' }, body: 'ok',
  }), env)
  assert.equal(put.status, 200)
  assert.equal(env.LIBRARY.items.has(`${OWNER}/books/volume..2.txt`), true)
})


test('unexpected R2 failures are reported as server errors, not invalid-client errors', async () => {
  const env = makeEnv()
  env.LIBRARY.get = async () => { throw new Error('temporary R2 failure') }
  const response = await worker.fetch(new Request(`https://example.test/v1/object?key=${encodeURIComponent('books/test.txt')}`, {
    method: 'GET', headers: headers(),
  }), env)
  assert.equal(response.status, 500)
})
