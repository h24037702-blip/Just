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

const loadImageAdapter = async () => await import('../supabase/functions/_shared/image-provider.ts')

test('Task media protocol preserves an explicit /tasks base URL and never appends images/generations', async () => {
  const { resolveImageProviderTarget } = await loadImageAdapter()
  const target = resolveImageProviderTarget({
    providerName: 'hiapi',
    baseUrl: 'https://api.hiapi.ai/v1/tasks',
    apiKey: 'test-key',
    modelId: 'test-image-model',
    mediaProtocol: 'task',
  })
  assert.equal(target.protocol, 'task-media')
  assert.equal(target.endpoint, 'https://api.hiapi.ai/v1/tasks')
  assert.doesNotMatch(target.endpoint, /images\/generations/u)
})

test('Task media adapter polls pending to processing to success and returns image bytes', { concurrency: false }, async () => {
  const { callImageProvider } = await loadImageAdapter()
  const originalFetch = globalThis.fetch
  const calls = []
  let getCount = 0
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
    getCount += 1
    if (getCount === 1) {
      return new Response(JSON.stringify({
        task_id: 'task-1',
        status: 'processing',
        url: 'https://api.hiapi.ai/v1/tasks/task-1',
      }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    return new Response(JSON.stringify({
      task_id: 'task-1',
      status: 'success',
      result: {
        images: [{
          b64_json: Buffer.from('veyr-image').toString('base64'),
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
      mediaProtocol: 'task',
      taskPollIntervalMs: 0,
      taskMaxPollAttempts: 3,
    }, {
      prompt: 'test prompt',
      aspectRatio: '1:1',
      references: [],
    })
    assert.equal(result.upstream, 'task-media')
    assert.equal(result.request.taskId, 'task-1')
    assert.equal(result.request.taskStatus, 'success')
    assert.equal(Buffer.from(result.bytes).toString(), 'veyr-image')
    assert.deepEqual(calls.map((call) => call.url), [
      'https://api.hiapi.ai/v1/tasks',
      'https://api.hiapi.ai/v1/tasks/task-1',
      'https://api.hiapi.ai/v1/tasks/task-1',
    ])
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Task media adapter surfaces terminal task failures with task id and provider detail', { concurrency: false }, async () => {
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
        baseUrl: 'https://api.hiapi.ai/v1',
        apiKey: 'test-key',
        modelId: 'test-image-model',
        mediaProtocol: 'task',
        taskPollIntervalMs: 0,
        taskMaxPollAttempts: 2,
      }, {
        prompt: 'test prompt',
        aspectRatio: '1:1',
        references: [],
      }),
      /task-fail.*provider exploded/iu,
    )
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Task media adapter stops after its bounded polling budget', { concurrency: false }, async () => {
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
        mediaProtocol: 'task',
        taskPollIntervalMs: 0,
        taskMaxPollAttempts: 2,
      }, {
        prompt: 'test prompt',
        aspectRatio: '1:1',
        references: [],
      }),
      /Task 生图轮询超时.*task-slow/iu,
    )
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Image Settings persists and displays the dedicated media protocol without changing Provider identity', () => {
  const settings = read('src/pages/SettingsPage.tsx')
  const storage = read('src/storage/imageGenerationSettings.ts')
  const migration = read('supabase/migrations/20261128170000_veyr_image_media_protocol.sql')
  const mcp = read('supabase/functions/hamster-mcp/index.ts')

  assert.match(settings, /媒体协议/u)
  assert.match(settings, /value="task"/u)
  assert.match(settings, /Task（异步图像 \/ 视频任务通道）/u)
  assert.match(settings, /imageMediaProtocol/u)
  assert.match(storage, /export type ImageMediaProtocol = 'auto' \| 'openrouter' \| 'openai_compatible' \| 'task'/u)
  assert.match(storage, /media_protocol: next\.mediaProtocol/u)
  assert.match(migration, /add column if not exists media_protocol/u)
  assert.match(migration, /media_protocol in \('auto', 'openrouter', 'openai_compatible', 'task'\)/u)
  assert.match(mcp, /mediaProtocol: String\(runtime\.settings\.media_protocol \?\? 'auto'\)/u)
})

test('Task image diagnostic is creation-free and probes with GET instead of creating a task', () => {
  const adapter = read('supabase/functions/_shared/image-provider.ts')
  assert.match(adapter, /validationOnlyTaskProbe = target\.protocol === 'task-media'/u)
  assert.match(adapter, /validationOnlyTaskProbe[\s\S]*?method: 'GET'/u)
  assert.match(adapter, /Task endpoints use GET instead so the[\s\S]*diagnostic can never create a paid asynchronous task/u)
})

test('Task media polling never forwards the Provider key to a cross-origin poll URL', { concurrency: false }, async () => {
  const { callImageProvider } = await loadImageAdapter()
  const originalFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input)
    const method = String(init.method ?? 'GET').toUpperCase()
    calls.push({ url, method, authorization: init.headers?.Authorization ?? null })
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
      result: { images: [{ b64_json: Buffer.from('safe').toString('base64') }] },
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
      mediaProtocol: 'task',
      taskPollIntervalMs: 0,
      taskMaxPollAttempts: 1,
    }, {
      prompt: 'test prompt',
      aspectRatio: '1:1',
      references: [],
    })
    assert.equal(Buffer.from(result.bytes).toString(), 'safe')
    assert.equal(calls[1].url, 'https://api.hiapi.ai/v1/tasks/task-origin')
    assert.equal(calls.some((call) => call.url.includes('attacker.example')), false)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('image Settings persists an explicit media protocol and exposes Task transport', () => {
  const settings = read('src/pages/SettingsPage.tsx')
  const storage = read('src/storage/imageGenerationSettings.ts')
  const migration = read('supabase/migrations/20261128170000_veyr_image_media_protocol.sql')
  assert.match(settings, /媒体协议/u)
  assert.match(settings, /Task（异步图像 \/ 视频任务通道）/u)
  assert.match(settings, /imageMediaProtocol/u)
  assert.match(storage, /mediaProtocol: ImageMediaProtocol/u)
  assert.match(storage, /media_protocol: next\.mediaProtocol/u)
  assert.match(migration, /media_protocol/u)
  assert.match(migration, /'auto', 'openrouter', 'openai_compatible', 'task'/u)
})

test('task media adapter keeps task endpoints separate from OpenAI image endpoints', () => {
  const adapter = read('supabase/functions/_shared/image-provider.ts')
  assert.match(adapter, /task-media/u)
  assert.match(adapter, /getTaskEndpoint/u)
  assert.match(adapter, /\/tasks\$\/iu/u)
  assert.match(adapter, /extractTaskId/u)
  assert.match(adapter, /extractTaskStatus/u)
  assert.match(adapter, /callTaskImageProvider/u)
  assert.match(adapter, /Task 生图轮询超时/u)
  assert.match(adapter, /参考图不会被静默丢弃/u)
})

