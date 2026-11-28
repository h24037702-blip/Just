import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('image generation uses a shared provider adapter without changing asset persistence', () => {
  const mcp = read('supabase/functions/hamster-mcp/index.ts')
  const adapter = read('supabase/functions/_shared/image-provider.ts')
  assert.match(mcp, /callImageProvider/)
  assert.match(mcp, /parent_asset_ids: parentAssetIds/)
  assert.match(mcp, /provider_id: runtime\.provider\.id/)
  assert.match(adapter, /openrouter-unified-images/)
  assert.match(adapter, /openai-compatible-images/)
  assert.match(adapter, /input_references/)
  assert.match(adapter, /images\/generations/)
  assert.match(adapter, /redirect: 'error'/)
})

test('non-OpenRouter reference editing fails closed instead of silently dropping references', () => {
  const adapter = read('supabase/functions/_shared/image-provider.ts')
  assert.match(adapter, /参考图编辑仍需要对应 Provider 的 image-edit adapter/)
  assert.match(adapter, /if \(request\.references\.length > 0\)/)
})


test('image provider reports endpoint status content type and body preview for malformed upstream responses', () => {
  const adapter = read('supabase/functions/_shared/image-provider.ts')
  assert.match(adapter, /getImageApiRoot/u)
  assert.match(adapter, /replace\(\/\\\/images\\\/generations\$\/i/u)
  assert.match(adapter, /readImageJsonResponse/u)
  assert.match(adapter, /生图上游返回非 JSON 成功响应/u)
  assert.match(adapter, /endpoint=\$\{endpoint\}/u)
  assert.match(adapter, /content-type=\$\{contentType\}/u)
  assert.match(adapter, /body=\$\{preview\}/u)
  assert.doesNotMatch(adapter, /parseImagePayload\(await response\.json\(\)/u)
})

test('Drawing Studio preserves original image-tool failures instead of blindly JSON parsing them', () => {
  const page = read('src/pages/DrawingStudioPage.tsx')
  assert.match(page, /const readGeneratedAssetId/u)
  assert.match(page, /if \(!result\.ok\) throw new Error\(result\.text/u)
  assert.match(page, /throw new Error\(raw \|\| '生图工具返回了空结果'\)/u)
  assert.match(page, /readGeneratedAssetId\(result\.text\)/u)
})


test('Image Settings uses a validation-only health probe that cannot intentionally generate or persist an image', () => {
  const settings = read('src/pages/SettingsPage.tsx')
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  const adapter = read('supabase/functions/_shared/image-provider.ts')

  assert.match(settings, /测试生图连接/u)
  assert.match(settings, /mode: 'image_diagnostic'/u)
  assert.match(settings, /故意缺少 prompt/u)
  assert.match(settings, /不会主动生成测试图/u)
  assert.doesNotMatch(settings, /可能产生该 Provider 的一次调用费用/u)

  assert.match(edge, /runImageDiagnostic/u)
  assert.match(edge, /probeImageProvider\(\{/u)
  const diagnosticBlock = edge.slice(edge.indexOf('const runImageDiagnostic'), edge.indexOf('const fetchCompressionCache'))
  assert.doesNotMatch(diagnosticBlock, /callImageProvider/u)
  assert.doesNotMatch(diagnosticBlock, /veyr_chat_assets/u)
  assert.doesNotMatch(diagnosticBlock, /\.insert\(/u)

  assert.match(adapter, /export const probeImageProvider/u)
  assert.match(adapter, /body: JSON\.stringify\(\{ model: target\.modelId \}\)/u)
  assert.match(adapter, /Deliberately omit prompt/u)
  assert.match(adapter, /response\.body\?\.cancel\(\)/u)
  assert.match(adapter, /unexpected-success/u)
  assert.match(adapter, /response\.status === 400 \|\| response\.status === 422/u)
})

test('image settings persist an explicit media protocol without creating another Provider registry', () => {
  const store = read('src/storage/imageGenerationSettings.ts')
  const settings = read('src/pages/SettingsPage.tsx')
  const migration = read('supabase/migrations/20261128170000_veyr_image_protocol.sql')

  assert.ok(store.includes("export type ImageProtocolPreference = 'auto' | 'openrouter' | 'openai' | 'task'"))
  assert.ok(store.includes('image_protocol'))
  assert.ok(store.includes('protocol: next.protocol'))
  assert.ok(settings.includes('Image Protocol'))
  assert.ok(settings.includes('<option value="task">Task</option>'))
  assert.ok(settings.includes('imageProtocol'))
  assert.ok(migration.includes("image_protocol in ('auto', 'openrouter', 'openai', 'task')"))
  assert.ok(migration.includes('Provider identity remains in llm_providers'))
})

test('task media adapter preserves /tasks as the creation endpoint and polls by task id', () => {
  const adapter = read('supabase/functions/_shared/image-provider.ts')

  assert.ok(adapter.includes("'task-media'"))
  assert.ok(adapter.includes("if (/\\/tasks$/iu.test(trimmed)) return trimmed"))
  assert.ok(adapter.includes("preference === 'task' || autoTask"))
  assert.ok(adapter.includes('callTaskImageProvider'))
  assert.ok(adapter.includes("['task_id', 'taskId', 'id']"))
  assert.ok(adapter.includes("['status', 'state']"))
  assert.ok(adapter.includes("['status_url', 'statusUrl', 'poll_url', 'pollUrl', 'task_url', 'taskUrl']"))
  assert.ok(adapter.includes('TASK_SUCCESS_STATES'))
  assert.ok(adapter.includes('TASK_FAILURE_STATES'))
  assert.ok(adapter.includes("method: 'GET'"))
  assert.ok(adapter.includes('Task 生图轮询超时'))
  assert.ok(adapter.includes('当前 Task 生图 adapter 尚未确认参考图字段'))
  assert.ok(!adapter.includes('/tasks/images/generations'))
})

test('image diagnostic carries the selected protocol to the backend probe', () => {
  const settings = read('src/pages/SettingsPage.tsx')
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  const mcp = read('supabase/functions/hamster-mcp/index.ts')

  assert.ok(settings.includes('imageProtocol,'))
  assert.ok(settings.includes("useState<ImageProtocolPreference>('auto')"))
  assert.ok(edge.includes("protocol: 'auto' | 'openrouter' | 'openai' | 'task'"))
  assert.ok(edge.includes('requestedProtocolRaw'))
  assert.ok(edge.includes('protocol,'))
  assert.ok(mcp.includes('image_protocol'))
  assert.ok(mcp.includes("protocol: runtime.settings.image_protocol === 'openrouter'"))
})



test('Task image diagnostic resolves routing without creating a potentially billable task', () => {
  const adapter = read('supabase/functions/_shared/image-provider.ts')
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  const settings = read('src/pages/SettingsPage.tsx')

  assert.ok(adapter.includes("if (target.protocol === 'task-media')"))
  assert.ok(adapter.includes("attempted: false"))
  assert.ok(adapter.includes("parse: 'routing-only'"))
  assert.ok(adapter.includes('本次未向上游发送 POST'))
  assert.ok(edge.includes('result.upstream.attempted = probe.attempted'))
  assert.ok(settings.includes('Task 协议只检查路由解析，不向上游创建任务'))
})

const loadImageAdapter = async () => await import('../supabase/functions/_shared/image-provider.ts')

test('Task media adapter executes pending -> success and returns generated bytes', { concurrency: false }, async () => {
  const { callImageProvider } = await loadImageAdapter()
  const originalFetch = globalThis.fetch
  const calls = []
  let polls = 0

  globalThis.fetch = async (input, init = {}) => {
    const url = String(input)
    const method = String(init.method ?? 'GET').toUpperCase()
    calls.push({ url, method })

    if (method === 'POST') {
      return new Response(JSON.stringify({ task_id: 'task-1', status: 'pending' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }

    polls += 1
    if (polls === 1) {
      return new Response(JSON.stringify({ task_id: 'task-1', status: 'processing' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }

    return new Response(JSON.stringify({
      task_id: 'task-1',
      status: 'success',
      result: {
        images: [{
          b64_json: Buffer.from('veyr-task-image').toString('base64'),
          media_type: 'image/png',
        }],
      },
    }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }

  try {
    const result = await callImageProvider({
      providerName: 'hiapi',
      baseUrl: 'https://api.hiapi.ai/v1/tasks',
      apiKey: 'test-key',
      modelId: 'test-image-model',
      protocol: 'task',
      taskPollIntervalMs: 0,
      taskMaxPollAttempts: 3,
    }, {
      prompt: 'test prompt',
      aspectRatio: '1:1',
      references: [],
    })

    assert.equal(result.upstream, 'task-media')
    assert.equal(Buffer.from(result.bytes).toString(), 'veyr-task-image')
    assert.deepEqual(calls.map((call) => call.url), [
      'https://api.hiapi.ai/v1/tasks',
      'https://api.hiapi.ai/v1/tasks/task-1',
      'https://api.hiapi.ai/v1/tasks/task-1',
    ])
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Task media adapter surfaces terminal task failure detail', { concurrency: false }, async () => {
  const { callImageProvider } = await loadImageAdapter()
  const originalFetch = globalThis.fetch

  globalThis.fetch = async (_input, init = {}) => {
    const method = String(init.method ?? 'GET').toUpperCase()
    if (method === 'POST') {
      return new Response(JSON.stringify({ id: 'task-fail', state: 'queued' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    return new Response(JSON.stringify({
      id: 'task-fail',
      state: 'failed',
      error: { message: 'provider exploded' },
    }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }

  try {
    await assert.rejects(
      () => callImageProvider({
        providerName: 'hiapi',
        baseUrl: 'https://api.hiapi.ai/v1/tasks',
        apiKey: 'test-key',
        modelId: 'test-image-model',
        protocol: 'task',
        taskPollIntervalMs: 0,
        taskMaxPollAttempts: 2,
      }, {
        prompt: 'test prompt',
        aspectRatio: '1:1',
        references: [],
      }),
      /task-fail[\s\S]*provider exploded/iu,
    )
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Task media adapter obeys its bounded polling budget', { concurrency: false }, async () => {
  const { callImageProvider } = await loadImageAdapter()
  const originalFetch = globalThis.fetch

  globalThis.fetch = async (_input, init = {}) => {
    const method = String(init.method ?? 'GET').toUpperCase()
    return new Response(JSON.stringify(
      method === 'POST'
        ? { id: 'task-slow', status: 'pending' }
        : { id: 'task-slow', status: 'processing' },
    ), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }

  try {
    await assert.rejects(
      () => callImageProvider({
        providerName: 'hiapi',
        baseUrl: 'https://api.hiapi.ai/v1/tasks',
        apiKey: 'test-key',
        modelId: 'test-image-model',
        protocol: 'task',
        taskPollIntervalMs: 0,
        taskMaxPollAttempts: 2,
      }, {
        prompt: 'test prompt',
        aspectRatio: '1:1',
        references: [],
      }),
      /Task 生图轮询超时[\s\S]*task-slow/iu,
    )
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Task media adapter never forwards Provider authorization to cross-origin poll_url', { concurrency: false }, async () => {
  const { callImageProvider } = await loadImageAdapter()
  const originalFetch = globalThis.fetch
  const calls = []

  globalThis.fetch = async (input, init = {}) => {
    const url = String(input)
    const method = String(init.method ?? 'GET').toUpperCase()
    calls.push({ url, method })

    if (method === 'POST') {
      return new Response(JSON.stringify({
        id: 'task-origin',
        status: 'pending',
        poll_url: 'https://attacker.example/steal-key',
      }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }

    return new Response(JSON.stringify({
      id: 'task-origin',
      status: 'success',
      result: {
        image_base64: Buffer.from('safe-image').toString('base64'),
      },
    }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }

  try {
    const result = await callImageProvider({
      providerName: 'hiapi',
      baseUrl: 'https://api.hiapi.ai/v1/tasks',
      apiKey: 'secret-key',
      modelId: 'test-image-model',
      protocol: 'task',
      taskPollIntervalMs: 0,
      taskMaxPollAttempts: 1,
    }, {
      prompt: 'test prompt',
      aspectRatio: '1:1',
      references: [],
    })

    assert.equal(Buffer.from(result.bytes).toString(), 'safe-image')
    assert.equal(calls[1].url, 'https://api.hiapi.ai/v1/tasks/task-origin')
    assert.equal(calls.some((call) => call.url.includes('attacker.example')), false)
  } finally {
    globalThis.fetch = originalFetch
  }
})

