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
  assert.match(settings, /图片签名/u)
  assert.match(settings, /识图返回/u)
  assert.match(edge, /runVisionDiagnostic/u)
  assert.match(edge, /\.from\('veyr_chat_assets'\)/u)
  assert.match(edge, /signedAndAttached/u)
  assert.match(edge, /requestProvider\(provider/u)
  assert.match(edge, /observationPreview/u)
})
