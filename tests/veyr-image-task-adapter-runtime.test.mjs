import assert from 'node:assert/strict'
import test from 'node:test'
import { callImageProvider, resolveImageProviderTarget } from '../supabase/functions/_shared/image-provider.ts'

const runtime = {
  providerName: 'custom',
  baseUrl: 'https://example.com/v1/tasks',
  apiKey: 'test-key',
  modelId: 'image-model',
  mediaProtocol: 'task',
  taskPollIntervalMs: 0,
  taskMaxPollAttempts: 3,
}

test('task media target preserves a /tasks base URL instead of appending /images/generations', () => {
  const target = resolveImageProviderTarget(runtime)
  assert.equal(target.protocol, 'task-media')
  assert.equal(target.endpoint, 'https://example.com/v1/tasks')
})

test('task media polls pending task to successful image result', async () => {
  const originalFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input)
    calls.push({ url, method: init.method ?? 'GET' })
    if ((init.method ?? 'GET') === 'POST') {
      return new Response(JSON.stringify({ task_id: 'task-1', status: 'pending' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    return new Response(JSON.stringify({
      task_id: 'task-1',
      status: 'completed',
      data: [{ b64_json: 'aGVsbG8=', media_type: 'image/png' }],
    }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }
  try {
    const result = await callImageProvider(runtime, {
      prompt: 'test image',
      aspectRatio: '1:1',
      references: [],
    })
    assert.equal(result.upstream, 'task-media')
    assert.equal(result.request.taskId, 'task-1')
    assert.equal(result.request.taskStatus, 'completed')
    assert.deepEqual(calls, [
      { url: 'https://example.com/v1/tasks', method: 'POST' },
      { url: 'https://example.com/v1/tasks/task-1', method: 'GET' },
    ])
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('task media surfaces terminal task failure with id and status', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (_input, init = {}) => {
    if ((init.method ?? 'GET') === 'POST') {
      return new Response(JSON.stringify({ id: 'task-bad', status: 'queued' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    return new Response(JSON.stringify({
      id: 'task-bad',
      status: 'failed',
      error: { message: 'provider rejected image' },
    }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }
  try {
    await assert.rejects(
      () => callImageProvider(runtime, { prompt: 'x', aspectRatio: '1:1', references: [] }),
      /Task 生图失败.*task-bad.*failed.*provider rejected image/u,
    )
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('task media times out without silently converting a pending task to success', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (_input, init = {}) => new Response(JSON.stringify(
    (init.method ?? 'GET') === 'POST'
      ? { task_id: 'task-wait', status: 'queued' }
      : { task_id: 'task-wait', status: 'processing' },
  ), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
  try {
    await assert.rejects(
      () => callImageProvider({ ...runtime, taskMaxPollAttempts: 2 }, {
        prompt: 'x',
        aspectRatio: '1:1',
        references: [],
      }),
      /Task 生图轮询超时.*task-wait/u,
    )
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('task media reference input fails closed until provider-specific reference mapping exists', async () => {
  await assert.rejects(
    () => callImageProvider(runtime, {
      prompt: 'edit',
      aspectRatio: '1:1',
      references: [{ type: 'image_url', image_url: { url: 'https://example.com/ref.png' } }],
    }),
    /参考图.*不会被静默丢弃/u,
  )
})
