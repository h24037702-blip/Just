// Production re-verification trigger: keep this smoke tied to the deployed R2 bridge and Supabase wiring.
import { randomUUID } from 'node:crypto'

const baseUrl = String(process.env.VEYR_LIBRARY_R2_URL || '').trim().replace(/\/+$/, '')
const secret = String(process.env.VEYR_LIBRARY_R2_SECRET || '').trim()
const owner = String(process.env.VEYR_LIBRARY_TEST_OWNER || randomUUID()).trim()

if (!baseUrl) throw new Error('VEYR_LIBRARY_R2_URL is required')
if (!secret) throw new Error('VEYR_LIBRARY_R2_SECRET is required')

const authHeaders = {
  authorization: `Bearer ${secret}`,
  'x-veyr-owner': owner,
}

const request = async (path, init = {}) => {
  const headers = new Headers(init.headers || {})
  for (const [key, value] of Object.entries(authHeaders)) headers.set(key, value)
  return fetch(`${baseUrl}${path}`, { ...init, headers })
}

const ensure = async (response, expected, label) => {
  if (response.status !== expected) {
    const body = await response.text().catch(() => '')
    throw new Error(`${label}: expected ${expected}, got ${response.status}${body ? `: ${body}` : ''}`)
  }
  return response
}

const health = await fetch(`${baseUrl}/health`)
await ensure(health, 200, 'health')
const healthJson = await health.json()
if (healthJson?.service !== 'veyr-library-bridge') throw new Error('unexpected health payload')

const key = `smoke/${Date.now()}-${randomUUID()}.txt`
const objectPath = `/v1/object?key=${encodeURIComponent(key)}`
const payload = `Veyr R2 smoke ${new Date().toISOString()}`

try {
  const put = await request(objectPath, {
    method: 'PUT',
    headers: { 'content-type': 'text/plain; charset=utf-8' },
    body: payload,
  })
  await ensure(put, 200, 'put')

  const head = await request(objectPath, { method: 'HEAD' })
  await ensure(head, 200, 'head')
  if (Number(head.headers.get('content-length')) !== new TextEncoder().encode(payload).byteLength) {
    throw new Error('head content-length mismatch')
  }

  const get = await request(objectPath, { method: 'GET' })
  await ensure(get, 200, 'get')
  const text = await get.text()
  if (text !== payload) throw new Error('get payload mismatch')

  const list = await request('/v1/list', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ prefix: 'smoke/', limit: 100 }),
  })
  await ensure(list, 200, 'list')
  const listing = await list.json()
  const expectedKey = `${owner}/${key}`
  if (!Array.isArray(listing?.objects) || !listing.objects.some((item) => item?.key === expectedKey)) {
    throw new Error('uploaded object missing from list')
  }
} finally {
  const del = await request(objectPath, { method: 'DELETE' })
  if (![204, 404].includes(del.status)) {
    const body = await del.text().catch(() => '')
    throw new Error(`delete cleanup failed (${del.status})${body ? `: ${body}` : ''}`)
  }
}

console.log(`Veyr R2 smoke test passed for ${baseUrl}`)
