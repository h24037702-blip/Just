import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')

test('Vision Settings exposes a real end-to-end diagnostic', async () => {
  const [settings, edge] = await Promise.all([
    read('src/pages/SettingsPage.tsx'),
    read('supabase/functions/openrouter-chat/index.ts'),
  ])
  assert.match(settings, /测试识图连接/u)
  assert.match(settings, /vision_diagnostic/u)
  assert.match(settings, /Vision capability/u)
  assert.match(settings, /图像字节/u)
  assert.match(settings, /识图返回/u)
  assert.match(edge, /runVisionDiagnostic/u)
  assert.match(edge, /\.from\('veyr_chat_assets'\)/u)
  assert.match(edge, /signedAndAttached/u)
  assert.match(edge, /delivery: 'inline-base64'/u)
  assert.match(edge, /requestProvider\(provider/u)
  assert.match(edge, /observationPreview/u)
})

test('Vision sends actual image bytes inline instead of asking the Provider to fetch private Storage URLs', async () => {
  const edge = await read('supabase/functions/openrouter-chat/index.ts')
  assert.match(edge, /\.download\(row\.storage_path\)/u)
  assert.match(edge, /toInlineImageDataUrl\(row\.mime_type, bytes\)/u)
  assert.match(edge, /data:\$\{normalizedMime\};base64/u)
  assert.doesNotMatch(edge, /vision signed URL failed/u)
  assert.match(edge, /part\.image_url\.url\.startsWith\('data:image\/'\)/u)
})

test('Anthropic native transport converts inline image data URLs into base64 image sources', async () => {
  const edge = await read('supabase/functions/openrouter-chat/index.ts')
  assert.match(edge, /parseInlineImageDataUrl/u)
  assert.match(edge, /source: \{ type: 'base64', media_type: inline\.mediaType, data: inline\.data \}/u)
})
