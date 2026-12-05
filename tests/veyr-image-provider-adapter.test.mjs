import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const loadImageAdapter = async () => await import('../supabase/functions/_shared/image-provider.ts')

test('image generation uses the shared provider adapter without changing asset persistence', () => {
  const mcp = read('supabase/functions/hamster-mcp/index.ts')
  const adapter = read('supabase/functions/_shared/image-provider.ts')
  const jobStore = read('supabase/functions/_shared/image-job-store.ts')
  assert.match(mcp, /callImageProvider/u)
  assert.match(mcp, /veyr_image_jobs/u)
  assert.match(mcp, /reference_asset_ids: parentAssetIds/u)
  assert.match(mcp, /provider_id: runtime\.provider\.id/u)
  assert.match(jobStore, /parent_asset_ids: job\.reference_asset_ids/u)
  for (const protocol of [
    'openrouter-unified-images',
    'openai-compatible-images',
    'task-media',
    'gemini-native-image',
    'generic-json-image',
  ]) {
    assert.ok(adapter.includes(protocol), `missing image protocol ${protocol}`)
  }
  assert.match(adapter, /input_references/u)
  assert.match(adapter, /images\/generations/u)
  assert.match(adapter, /images\/edits/u)
  assert.match(adapter, /redirect: 'error'/u)
})

test('image provider keeps malformed-upstream diagnostics useful', () => {
  const adapter = read('supabase/functions/_shared/image-provider.ts')
  assert.match(adapter, /getImageApiRoot/u)
  assert.match(adapter, /readImageJsonResponse/u)
  assert.match(adapter, /生图上游返回非 JSON 成功响应/u)
  assert.match(adapter, /endpoint=\$\{endpoint\}/u)
  assert.match(adapter, /content-type=\$\{contentType\}/u)
  assert.match(adapter, /body=\$\{preview\}/u)
  assert.doesNotMatch(adapter, /parseImagePayload\(await response\.json\(\)/u)
})

test('Drawing Studio preserves tool failures and follows async image jobs', () => {
  const page = read('src/pages/DrawingStudioPage.tsx')
  assert.match(page, /const readGeneratedResult/u)
  assert.match(page, /if \(!result\.ok\) throw new Error\(result\.text/u)
  assert.match(page, /throw new Error\(raw \|\| '生图工具返回了空结果'\)/u)
  assert.match(page, /readGeneratedResult\(result\.text\)/u)
  assert.match(page, /fetchImageJobs/u)
  assert.match(page, /jobId/u)
})

test('Image Settings keeps diagnostics non-persistent and non-billable for async/native transports', () => {
  const settings = read('src/pages/SettingsPage.tsx')
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  const adapter = read('supabase/functions/_shared/image-provider.ts')

  assert.match(settings, /测试生图连接/u)
  assert.match(settings, /mode: 'image_diagnostic'/u)
  assert.match(settings, /不会写入图库或聊天/u)
  assert.match(settings, /Task、Gemini、Generic 只做路由\/配置检查/u)

  const diagnosticBlock = edge.slice(edge.indexOf('const runImageDiagnostic'), edge.indexOf('const fetchCompressionCache'))
  assert.match(diagnosticBlock, /probeImageProvider\(\{/u)
  assert.doesNotMatch(diagnosticBlock, /callImageProvider/u)
  assert.doesNotMatch(diagnosticBlock, /veyr_chat_assets/u)
  assert.doesNotMatch(diagnosticBlock, /\.insert\(/u)

  assert.match(adapter, /target\.protocol === 'task-media'/u)
  assert.match(adapter, /target\.protocol === 'gemini-native-image'/u)
  assert.match(adapter, /target\.protocol === 'generic-json-image'/u)
  assert.match(adapter, /parse: 'routing-only'/u)
  assert.match(adapter, /本次未向上游发送 POST/u)
})

test('image settings persist complete protocol choices and bounded generic options', () => {
  const store = read('src/storage/imageGenerationSettings.ts')
  const settings = read('src/pages/SettingsPage.tsx')
  const migration = read('supabase/migrations/20261128173000_veyr_image_protocol_completion.sql')

  assert.ok(store.includes("export type ImageProtocolPreference = 'auto' | 'openrouter' | 'openai' | 'task' | 'gemini' | 'generic'"))
  assert.ok(store.includes('image_protocol_options'))
  assert.ok(store.includes('normalizeImageProtocolOptions'))
  assert.ok(store.includes('/key|token|secret|authorization|credential|password|cookie/i'))
  assert.ok(settings.includes('<option value="gemini">Gemini Native Image</option>'))
  assert.ok(settings.includes('<option value="generic">Generic HTTP / Async</option>'))
  assert.ok(settings.includes('高级协议选项（JSON）'))
  assert.ok(migration.includes("image_protocol in ('auto', 'openrouter', 'openai', 'task', 'gemini', 'generic')"))
  assert.ok(migration.includes('image_protocol_options'))
  assert.ok(migration.includes('Never stores credentials'))
})

test('image diagnostic carries complete protocol options to the backend probe', () => {
  const settings = read('src/pages/SettingsPage.tsx')
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  const mcp = read('supabase/functions/hamster-mcp/index.ts')

  assert.ok(settings.includes('imageProtocolOptions: protocolOptions'))
  assert.ok(edge.includes("|| requestedProtocolRaw === 'gemini'"))
  assert.ok(edge.includes("|| requestedProtocolRaw === 'generic'"))
  assert.ok(edge.includes('requestedProtocolOptions'))
  assert.ok(edge.includes('protocolOptions,'))
  assert.ok(mcp.includes('image_protocol_options'))
  assert.ok(mcp.includes('protocolOptions: runtime.settings.image_protocol_options'))
})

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

test('Task media adapter sends callback and idempotency without blocking task identity persistence', { concurrency: false }, async () => {
  const { callImageProvider } = await loadImageAdapter()
  const originalFetch = globalThis.fetch
  let postedBody = null
  let idempotency = null
  const created = []

  globalThis.fetch = async (_input, init = {}) => {
    postedBody = JSON.parse(String(init.body))
    idempotency = new Headers(init.headers).get('Idempotency-Key')
    return new Response(JSON.stringify({
      data: {
        taskId: 'tk-hiapi-callback',
        status: 'success',
        output: [{
          b64_json: Buffer.from('callback-task-image').toString('base64'),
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
      modelId: 'midjourney/niji',
      protocol: 'task',
      protocolOptions: {
        promptField: 'input.prompt',
        aspectRatioField: 'input.size',
        taskIdPaths: ['data.taskId'],
        statusPaths: ['data.status'],
        resultPaths: ['data.output'],
      },
      callbackUrl: 'https://project.supabase.co/functions/v1/veyr-image-callback?job=j&token=t',
      idempotencyKey: 'veyr-image-job-1',
      onTaskCreated: async (taskId, status) => created.push({ taskId, status }),
      taskPollIntervalMs: 0,
      taskMaxPollAttempts: 1,
    }, {
      prompt: 'hello',
      aspectRatio: '1:1',
      references: [],
    })

    assert.deepEqual(postedBody, {
      model: 'midjourney/niji',
      input: { prompt: 'hello', size: '1:1' },
      callback: {
        url: 'https://project.supabase.co/functions/v1/veyr-image-callback?job=j&token=t',
        when: 'final',
      },
    })
    assert.equal(idempotency, 'veyr-image-job-1')
    assert.deepEqual(created, [{ taskId: 'tk-hiapi-callback', status: 'success' }])
    assert.equal(Buffer.from(result.bytes).toString(), 'callback-task-image')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Task media adapter forwards reference URLs through a configurable/default reference field', { concurrency: false }, async () => {
  const { callImageProvider } = await loadImageAdapter()
  const originalFetch = globalThis.fetch
  let postedBody = null

  globalThis.fetch = async (_input, init = {}) => {
    postedBody = JSON.parse(String(init.body))
    return new Response(JSON.stringify({
      data: [{ b64_json: Buffer.from('task-ref-image').toString('base64') }],
    }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }

  try {
    const result = await callImageProvider({
      providerName: 'task-provider',
      baseUrl: 'https://tasks.example.com/v1/tasks',
      apiKey: 'test-key',
      modelId: 'task-model',
      protocol: 'task',
    }, {
      prompt: 'edit this',
      aspectRatio: '1:1',
      references: [{ type: 'image_url', image_url: { url: 'https://assets.example.com/ref.png' } }],
    })
    assert.deepEqual(postedBody.image_urls, ['https://assets.example.com/ref.png'])
    assert.equal(Buffer.from(result.bytes).toString(), 'task-ref-image')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Task media adapter never follows cross-origin poll URLs with Provider credentials', { concurrency: false }, async () => {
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
      result: { image_base64: Buffer.from('safe-image').toString('base64') },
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

test('OpenAI-compatible references switch to multipart /images/edits instead of dropping images', { concurrency: false }, async () => {
  const { callImageProvider } = await loadImageAdapter()
  const originalFetch = globalThis.fetch
  const calls = []

  globalThis.fetch = async (input, init = {}) => {
    const url = String(input)
    calls.push({ url, method: String(init.method ?? 'GET').toUpperCase(), body: init.body })

    if (url === 'https://assets.example.com/ref.png') {
      return new Response(new Uint8Array([1, 2, 3, 4]), {
        status: 200,
        headers: { 'content-type': 'image/png' },
      })
    }

    assert.equal(url, 'https://api.example.com/v1/images/edits')
    assert.ok(init.body instanceof FormData)
    const entries = Array.from(init.body.entries())
    assert.equal(entries.some(([key]) => key === 'image'), true)
    assert.equal(entries.some(([key, value]) => key === 'prompt' && value === 'edit prompt'), true)

    return new Response(JSON.stringify({
      data: [{ b64_json: Buffer.from('openai-edit-image').toString('base64') }],
    }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }

  try {
    const result = await callImageProvider({
      providerName: 'openai-compatible',
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'key',
      modelId: 'gpt-image-test',
      protocol: 'openai',
    }, {
      prompt: 'edit prompt',
      aspectRatio: '1:1',
      references: [{ type: 'image_url', image_url: { url: 'https://assets.example.com/ref.png' } }],
    })

    assert.equal(result.upstream, 'openai-compatible-images')
    assert.equal(Buffer.from(result.bytes).toString(), 'openai-edit-image')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Gemini native image adapter sends reference inlineData and reads image inlineData', { concurrency: false }, async () => {
  const { callImageProvider } = await loadImageAdapter()
  const originalFetch = globalThis.fetch
  let geminiRequest = null

  globalThis.fetch = async (input, init = {}) => {
    const url = String(input)
    if (url === 'https://assets.example.com/gemini-ref.png') {
      return new Response(new Uint8Array([7, 8, 9]), {
        status: 200,
        headers: { 'content-type': 'image/png' },
      })
    }

    assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-image:generateContent')
    assert.equal(new Headers(init.headers).get('x-goog-api-key'), 'gemini-key')
    geminiRequest = JSON.parse(String(init.body))
    return new Response(JSON.stringify({
      candidates: [{
        content: {
          parts: [{
            inlineData: {
              mimeType: 'image/png',
              data: Buffer.from('gemini-image').toString('base64'),
            },
          }],
        },
      }],
      usageMetadata: { totalTokenCount: 12 },
    }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }

  try {
    const result = await callImageProvider({
      providerName: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      apiKey: 'gemini-key',
      modelId: 'gemini-image',
      protocol: 'gemini',
    }, {
      prompt: 'gemini prompt',
      aspectRatio: '16:9',
      references: [{ type: 'image_url', image_url: { url: 'https://assets.example.com/gemini-ref.png' } }],
    })

    const parts = geminiRequest.contents[0].parts
    assert.equal(parts[0].text, 'gemini prompt')
    assert.equal(parts[1].inlineData.mimeType, 'image/png')
    assert.equal(geminiRequest.generationConfig.imageConfig.aspectRatio, '16:9')
    assert.equal(result.upstream, 'gemini-native-image')
    assert.equal(Buffer.from(result.bytes).toString(), 'gemini-image')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Generic JSON adapter maps custom nested fields and custom auth header', { concurrency: false }, async () => {
  const { callImageProvider } = await loadImageAdapter()
  const originalFetch = globalThis.fetch
  let requestBody = null

  globalThis.fetch = async (input, init = {}) => {
    assert.equal(String(input), 'https://images.example.com/v2/generate')
    assert.equal(new Headers(init.headers).get('X-Veyr-Key'), 'generic-key')
    requestBody = JSON.parse(String(init.body))
    return new Response(JSON.stringify({
      result: { image_base64: Buffer.from('generic-sync').toString('base64') },
    }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }

  try {
    const result = await callImageProvider({
      providerName: 'custom',
      baseUrl: 'https://images.example.com/api',
      apiKey: 'generic-key',
      modelId: 'custom-image',
      protocol: 'generic',
      protocolOptions: {
        createPath: '/v2/generate',
        authMode: 'custom-header',
        authHeaderName: 'X-Veyr-Key',
        modelField: 'input.model',
        promptField: 'input.prompt',
        aspectRatioField: 'input.ratio',
        staticBody: { quality: 'high' },
      },
    }, {
      prompt: 'generic prompt',
      aspectRatio: '9:16',
      references: [],
    })

    assert.deepEqual(requestBody, {
      quality: 'high',
      input: {
        model: 'custom-image',
        prompt: 'generic prompt',
        ratio: '9:16',
      },
    })
    assert.equal(result.upstream, 'generic-json-image')
    assert.equal(Buffer.from(result.bytes).toString(), 'generic-sync')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Generic async adapter supports custom task/status/result paths and POST polling', { concurrency: false }, async () => {
  const { callImageProvider } = await loadImageAdapter()
  const originalFetch = globalThis.fetch
  const calls = []

  globalThis.fetch = async (input, init = {}) => {
    const url = String(input)
    const method = String(init.method ?? 'GET').toUpperCase()
    calls.push({ url, method, body: init.body ? JSON.parse(String(init.body)) : null })

    if (url.endsWith('/create')) {
      return new Response(JSON.stringify({
        meta: { request_id: 'job-9', state: 'queued' },
        url: 'https://images.example.com/not-an-image-yet',
      }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }

    return new Response(JSON.stringify({
      meta: { state: 'done' },
      payload: {
        image: { base64: Buffer.from('generic-async').toString('base64') },
      },
    }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }

  try {
    const result = await callImageProvider({
      providerName: 'custom',
      baseUrl: 'https://images.example.com/api',
      apiKey: 'key',
      modelId: 'async-model',
      protocol: 'generic',
      protocolOptions: {
        createPath: '/create',
        pollPathTemplate: '/result/{task_id}',
        taskIdPaths: ['meta.request_id'],
        statusPaths: ['meta.state'],
        resultPaths: ['payload.image'],
        pollMethod: 'POST',
        pollTaskIdField: 'job.id',
      },
      taskPollIntervalMs: 0,
      taskMaxPollAttempts: 2,
    }, {
      prompt: 'async',
      aspectRatio: '1:1',
      references: [],
    })

    assert.deepEqual(calls.map(({ url, method }) => ({ url, method })), [
      { url: 'https://images.example.com/create', method: 'POST' },
      { url: 'https://images.example.com/result/job-9', method: 'POST' },
    ])
    assert.deepEqual(calls[1].body, { job: { id: 'job-9' } })
    assert.equal(Buffer.from(result.bytes).toString(), 'generic-async')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Generic adapter rejects cross-origin configured endpoints before sending credentials', async () => {
  const { resolveImageProviderTarget } = await loadImageAdapter()
  assert.throws(
    () => resolveImageProviderTarget({
      providerName: 'custom',
      baseUrl: 'https://images.example.com/api',
      apiKey: 'secret',
      modelId: 'model',
      protocol: 'generic',
      protocolOptions: { createPath: 'https://attacker.example/create' },
    }),
    /必须与 Provider Base URL 同源/u,
  )
})

test('Generic HTTP supports multipart references and direct binary image responses', { concurrency: false }, async () => {
  const { callImageProvider } = await loadImageAdapter()
  const originalFetch = globalThis.fetch
  let postedForm = null

  globalThis.fetch = async (input, init = {}) => {
    const url = String(input)
    if (url === 'https://assets.example.com/ref.webp') {
      return new Response(new Uint8Array([1, 3, 3, 7]), {
        status: 200,
        headers: { 'content-type': 'image/webp' },
      })
    }

    assert.equal(url, 'https://images.example.com/v1/render')
    assert.ok(init.body instanceof FormData)
    postedForm = init.body
    return new Response(new Uint8Array([9, 8, 7, 6]), {
      status: 200,
      headers: { 'content-type': 'image/webp' },
    })
  }

  try {
    const result = await callImageProvider({
      providerName: 'multipart-provider',
      baseUrl: 'https://images.example.com/api',
      apiKey: 'key',
      modelId: 'multipart-model',
      protocol: 'generic',
      protocolOptions: {
        createPath: '/v1/render',
        requestMode: 'multipart',
        responseMode: 'binary',
        promptField: 'text_prompt',
        modelField: 'engine',
        aspectRatioField: 'size',
        aspectRatioFormat: 'openai_size',
        referenceField: 'init_image',
        referenceShape: 'files',
        staticBody: { output_format: 'webp' },
      },
    }, {
      prompt: 'paint this',
      aspectRatio: '16:9',
      references: [{ type: 'image_url', image_url: { url: 'https://assets.example.com/ref.webp' } }],
    })

    assert.equal(postedForm.get('text_prompt'), 'paint this')
    assert.equal(postedForm.get('engine'), 'multipart-model')
    assert.equal(postedForm.get('size'), '1536x1024')
    assert.equal(postedForm.get('output_format'), 'webp')
    assert.ok(postedForm.get('init_image') instanceof Blob)
    assert.equal(result.mediaType, 'image/webp')
    assert.deepEqual(Array.from(result.bytes), [9, 8, 7, 6])
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Generic HTTP parses SSE data events without requiring a provider-specific adapter', { concurrency: false }, async () => {
  const { callImageProvider } = await loadImageAdapter()
  const originalFetch = globalThis.fetch

  globalThis.fetch = async () => new Response([
    'event: progress',
    'data: {"status":"processing"}',
    '',
    'event: result',
    `data: {"status":"success","result":{"image_base64":"${Buffer.from('sse-image').toString('base64')}"}}`,
    '',
    'data: [DONE]',
    '',
  ].join('\n'), {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  })

  try {
    const result = await callImageProvider({
      providerName: 'sse-provider',
      baseUrl: 'https://images.example.com/generate',
      apiKey: 'key',
      modelId: 'sse-model',
      protocol: 'generic',
      protocolOptions: {
        responseMode: 'sse',
      },
    }, {
      prompt: 'stream me',
      aspectRatio: '1:1',
      references: [],
    })

    assert.equal(result.upstream, 'generic-json-image')
    assert.equal(Buffer.from(result.bytes).toString(), 'sse-image')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Generic HTTP strips credential-like static headers and nested secret fields before persistence/runtime use', async () => {
  const { resolveImageProviderTarget } = await loadImageAdapter()
  const target = resolveImageProviderTarget({
    providerName: 'custom',
    baseUrl: 'https://images.example.com/api',
    apiKey: 'real-key',
    modelId: 'model',
    protocol: 'generic',
    protocolOptions: {
      staticHeaders: {
        'X-Client': 'Veyr',
        Authorization: 'must-not-survive',
        Cookie: 'must-not-survive',
      },
      staticBody: {
        quality: 'high',
        nested: {
          style: 'ink',
          api_key: 'must-not-survive',
        },
      },
    },
  })
  assert.deepEqual(target.options.staticHeaders, { 'X-Client': 'Veyr' })
  assert.deepEqual(target.options.staticBody, {
    quality: 'high',
    nested: { style: 'ink' },
  })
})



test('Task media retries a nested input object only after an explicit schema rejection', { concurrency: false }, async () => {
  const { callImageProvider } = await loadImageAdapter()
  const originalFetch = globalThis.fetch
  const posted = []

  globalThis.fetch = async (_input, init = {}) => {
    const body = init.body ? JSON.parse(String(init.body)) : null
    posted.push(body)
    if (posted.length === 1) {
      return new Response(JSON.stringify({
        error: { message: 'invalid input: must be a JSON object' },
      }), {
        status: 400,
        headers: { 'content-type': 'application/json' },
      })
    }
    assert.equal(body.model, 'image-model')
    assert.deepEqual(body.input, {
      prompt: 'hello nested task',
      aspect_ratio: '16:9',
    })
    return new Response(JSON.stringify({
      data: [{ b64_json: Buffer.from('nested-task-image').toString('base64') }],
    }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }

  try {
    const result = await callImageProvider({
      providerName: 'task-provider',
      baseUrl: 'https://tasks.example.com/v1/tasks',
      apiKey: 'key',
      modelId: 'image-model',
      protocol: 'task',
      taskPollIntervalMs: 0,
      taskMaxPollAttempts: 1,
    }, {
      prompt: 'hello nested task',
      aspectRatio: '16:9',
      references: [],
    })
    assert.equal(posted.length, 2)
    assert.equal(posted[0].prompt, 'hello nested task')
    assert.equal(posted[0].input, undefined)
    assert.equal(Buffer.from(result.bytes).toString(), 'nested-task-image')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Generic JSON requestTemplate maps nested provider schemas without provider-specific code', { concurrency: false }, async () => {
  const { callImageProvider } = await loadImageAdapter()
  const originalFetch = globalThis.fetch
  let postedBody = null

  globalThis.fetch = async (_input, init = {}) => {
    postedBody = JSON.parse(String(init.body))
    return new Response(JSON.stringify({
      output: [{ b64_json: Buffer.from('templated-image').toString('base64') }],
    }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }

  try {
    const result = await callImageProvider({
      providerName: 'templated',
      baseUrl: 'https://images.example.com/create',
      apiKey: 'key',
      modelId: 'owner/model:version',
      protocol: 'generic',
      protocolOptions: {
        requestTemplate: {
          version: '{{model}}',
          input: {
            prompt: '{{prompt}}',
            ratio: '{{aspect_ratio}}',
            width: '{{width}}',
            height: '{{height}}',
            refs: '{{reference_urls}}',
          },
        },
      },
    }, {
      prompt: 'template prompt',
      aspectRatio: '9:16',
      references: [],
    })

    assert.deepEqual(postedBody, {
      version: 'owner/model:version',
      input: {
        prompt: 'template prompt',
        ratio: '9:16',
        width: 1024,
        height: 1536,
        refs: [],
      },
    })
    assert.equal(Buffer.from(result.bytes).toString(), 'templated-image')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Generic async supports queue status -> separate result endpoint and custom Authorization prefix', { concurrency: false }, async () => {
  const { callImageProvider } = await loadImageAdapter()
  const originalFetch = globalThis.fetch
  const calls = []

  globalThis.fetch = async (input, init = {}) => {
    const url = String(input)
    const headers = new Headers(init.headers)
    calls.push({ url, method: String(init.method ?? 'GET').toUpperCase(), auth: headers.get('Authorization') })

    if (url.endsWith('/submit')) {
      return new Response(JSON.stringify({
        request_id: 'req-1',
        status: 'IN_QUEUE',
        status_url: 'https://queue.example.com/jobs/req-1/status',
      }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    if (url.endsWith('/status')) {
      return new Response(JSON.stringify({
        request_id: 'req-1',
        status: 'COMPLETED',
      }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    return new Response(JSON.stringify({
      images: [{ b64_json: Buffer.from('queue-result').toString('base64') }],
    }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }

  try {
    const result = await callImageProvider({
      providerName: 'queue-provider',
      baseUrl: 'https://queue.example.com/submit',
      apiKey: 'queue-key',
      modelId: 'queue-model',
      protocol: 'generic',
      protocolOptions: {
        authMode: 'custom-header',
        authHeaderName: 'Authorization',
        authPrefix: 'Key',
        taskIdPaths: ['request_id'],
        statusPaths: ['status'],
        pollUrlPaths: ['status_url'],
        resultUrlPaths: ['response_url'],
        successStates: ['COMPLETED'],
        failureStates: ['FAILED'],
      },
      taskPollIntervalMs: 0,
      taskMaxPollAttempts: 2,
    }, {
      prompt: 'queued',
      aspectRatio: '1:1',
      references: [],
    })

    assert.deepEqual(calls.map(({ url, method }) => ({ url, method })), [
      { url: 'https://queue.example.com/submit', method: 'POST' },
      { url: 'https://queue.example.com/jobs/req-1/status', method: 'GET' },
      { url: 'https://queue.example.com/jobs/req-1', method: 'GET' },
    ])
    assert.ok(calls.every((call) => call.auth === 'Key queue-key'))
    assert.equal(Buffer.from(result.bytes).toString(), 'queue-result')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Generic multipart can number reference fields for providers that require input_image_0 style names', { concurrency: false }, async () => {
  const { callImageProvider } = await loadImageAdapter()
  const originalFetch = globalThis.fetch
  let postedForm = null

  globalThis.fetch = async (input, init = {}) => {
    const url = String(input)
    if (url.startsWith('https://assets.example.com/')) {
      return new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { 'content-type': 'image/png' },
      })
    }
    postedForm = init.body
    return new Response(new Uint8Array([9, 9, 9]), {
      status: 200,
      headers: { 'content-type': 'image/png' },
    })
  }

  try {
    const result = await callImageProvider({
      providerName: 'multipart',
      baseUrl: 'https://images.example.com/render',
      apiKey: 'key',
      modelId: 'model',
      protocol: 'generic',
      protocolOptions: {
        requestMode: 'multipart',
        responseMode: 'binary',
        referenceShape: 'files',
        referenceFieldTemplate: 'input_image_{index}',
      },
    }, {
      prompt: 'two refs',
      aspectRatio: '1:1',
      references: [
        { type: 'image_url', image_url: { url: 'https://assets.example.com/a.png' } },
        { type: 'image_url', image_url: { url: 'https://assets.example.com/b.png' } },
      ],
    })

    assert.ok(postedForm instanceof FormData)
    assert.ok(postedForm.get('input_image_0') instanceof Blob)
    assert.ok(postedForm.get('input_image_1') instanceof Blob)
    assert.equal(Buffer.from(result.bytes).toString(), Buffer.from([9, 9, 9]).toString())
  } finally {
    globalThis.fetch = originalFetch
  }
})



test('Generic endpoint templates can place model ids in same-origin URL paths', async () => {
  const { resolveImageProviderTarget } = await loadImageAdapter()
  const target = resolveImageProviderTarget({
    providerName: 'path-model-provider',
    baseUrl: 'https://api.example.com/client/v4/accounts/account-1/ai',
    apiKey: 'key',
    modelId: '@cf/black-forest-labs/flux-1-schnell',
    protocol: 'generic',
    protocolOptions: {
      createPath: '/client/v4/accounts/account-1/ai/run/{model_path}',
    },
  })
  assert.equal(
    target.endpoint,
    'https://api.example.com/client/v4/accounts/account-1/ai/run/%40cf/black-forest-labs/flux-1-schnell',
  )
})



test('Generic parser accepts result.image base64 and nested generated_images URLs', { concurrency: false }, async () => {
  const { callImageProvider } = await loadImageAdapter()
  const originalFetch = globalThis.fetch
  let mode = 'base64'

  globalThis.fetch = async (input) => {
    const url = String(input)
    if (url === 'https://cdn.example.com/final.png') {
      return new Response(new Uint8Array([4, 5, 6]), {
        status: 200,
        headers: { 'content-type': 'image/png' },
      })
    }
    if (mode === 'base64') {
      return new Response(JSON.stringify({
        result: {
          image: Buffer.from('cloudflare-style-image'.repeat(8)).toString('base64'),
        },
      }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    return new Response(JSON.stringify({
      generations_by_pk: {
        status: 'COMPLETE',
        generated_images: [{ url: 'https://cdn.example.com/final.png' }],
      },
    }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }

  try {
    const base64Result = await callImageProvider({
      providerName: 'generic',
      baseUrl: 'https://api.example.com/render',
      apiKey: 'key',
      modelId: 'model',
      protocol: 'generic',
    }, {
      prompt: 'base64',
      aspectRatio: '1:1',
      references: [],
    })
    assert.equal(Buffer.from(base64Result.bytes).toString(), 'cloudflare-style-image'.repeat(8))

    mode = 'url'
    const urlResult = await callImageProvider({
      providerName: 'generic',
      baseUrl: 'https://api.example.com/render',
      apiKey: 'key',
      modelId: 'model',
      protocol: 'generic',
    }, {
      prompt: 'nested url',
      aspectRatio: '1:1',
      references: [],
    })
    assert.deepEqual(Array.from(urlResult.bytes), [4, 5, 6])
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('generic image option schema persists request recipes, lifecycle states and result routing', () => {
  const adapter = read('supabase/functions/_shared/image-provider.ts')
  const store = read('src/storage/imageGenerationSettings.ts')
  const settings = read('src/pages/SettingsPage.tsx')

  for (const field of [
    'requestTemplate',
    'authPrefix',
    'referenceFieldTemplate',
    'pollUrlPaths',
    'resultUrlPaths',
    'resultPathTemplate',
    'successStates',
    'failureStates',
  ]) {
    assert.ok(adapter.includes(field), 'adapter missing ' + field)
    assert.ok(store.includes(field), 'settings store missing ' + field)
  }
  assert.ok(adapter.includes("'fail', 'failed'"))
  assert.ok(settings.includes('{{reference_data_urls}}'))
  assert.ok(settings.includes('resultPathTemplate'))
})


test('HiAPI Niji adapter converts native-looking flags into structured input and nests references', { concurrency: false }, async () => {
  const { callImageProvider } = await loadImageAdapter()
  const originalFetch = globalThis.fetch
  let postedBody = null

  globalThis.fetch = async (_input, init = {}) => {
    postedBody = JSON.parse(String(init.body))
    return new Response(JSON.stringify({
      status: 'success',
      result: {
        images: [{
          b64_json: Buffer.from('hiapi-niji-image').toString('base64'),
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
      modelId: 'midjourney/niji',
      protocol: 'task',
      taskPollIntervalMs: 0,
      taskMaxPollAttempts: 1,
    }, {
      prompt: 'flat symbolic character --raw --s 100 --chaos 12 --weird 30 --niji 7 --fast --ar 16:9',
      aspectRatio: '1:1',
      references: [{ type: 'image_url', image_url: { url: 'https://assets.example.com/reference.png' } }],
    })

    assert.deepEqual(postedBody, {
      model: 'midjourney/niji',
      input: {
        prompt: 'flat symbolic character',
        size: '16:9',
        image_urls: ['https://assets.example.com/reference.png'],
        stylize: 100,
        chaos: 12,
        weird: 30,
        version: 'niji 7',
        speed: 'fast',
      },
    })
    assert.equal(result.upstream, 'task-media')
    assert.equal(Buffer.from(result.bytes).toString(), 'hiapi-niji-image')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('HiAPI Niji adapter rejects unsupported double-hyphen flags before upstream submission', { concurrency: false }, async () => {
  const { callImageProvider } = await loadImageAdapter()
  const originalFetch = globalThis.fetch
  let called = false
  globalThis.fetch = async () => {
    called = true
    throw new Error('fetch should not run')
  }

  try {
    await assert.rejects(
      () => callImageProvider({
        providerName: 'hiapi',
        baseUrl: 'https://api.hiapi.ai/v1/tasks',
        apiKey: 'test-key',
        modelId: 'midjourney/niji',
        protocol: 'task',
      }, {
        prompt: 'flat character --style expressive',
        aspectRatio: '1:1',
        references: [],
      }),
      /不能包含 “--” 原生参数/u,
    )
    assert.equal(called, false)
  } finally {
    globalThis.fetch = originalFetch
  }
})
