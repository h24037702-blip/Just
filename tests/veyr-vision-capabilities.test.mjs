import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Responses protocol converts current-turn image_url content into input_image parts', async () => {
  const { buildResponsesInput } = await import('../supabase/functions/_shared/provider-protocol.ts')
  const input = buildResponsesInput([{
    role: 'user',
    content: [
      { type: 'text', text: '看这张图' },
      { type: 'image_url', image_url: { url: 'https://example.invalid/private.png', detail: 'auto' } },
    ],
  }])
  assert.deepEqual(input, [{
    role: 'user',
    content: [
      { type: 'input_text', text: '看这张图' },
      { type: 'input_image', image_url: 'https://example.invalid/private.png', detail: 'auto' },
    ],
  }])
})

test('daily Chat sends only opaque image asset ids and never persists signed URLs', () => {
  const app = read('src/App.tsx')
  assert.match(app, /currentTurnImageAssetIds/)
  assert.match(app, /requestBody\.visionAssetIds = currentTurnImageAssetIds/)
  assert.match(app, /Image pixels are injected only when the selected model has runtime vision capability/)
  assert.doesNotMatch(app, /createChatAssetSignedUrl\([^)]*currentTurnImageAssetIds/u)
})

test('openrouter-chat gates vision on canonical enabled_models capabilities and inlines owned image bytes server-side', () => {
  const source = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(source, /select\('model_id,is_default,enabled_at,context_length,capabilities,metadata'\)/)
  assert.match(source, /modelSupportsVision/)
  assert.match(source, /visionAssetIds\?: string\[\]/)
  assert.match(source, /\.from\('veyr_chat_assets'\)/)
  assert.match(source, /\.eq\('user_id', userId\)/)
  assert.match(source, /\.download\(row\.storage_path\)/)
  assert.match(source, /toInlineImageDataUrl\(row\.mime_type, bytes\)/)
  assert.doesNotMatch(source, /createSignedUrl\(row\.storage_path, VISION_SIGNED_URL_TTL_SECONDS\)/)
  assert.match(source, /MAX_VISION_ASSET_BYTES = 12 \* 1024 \* 1024/)
  assert.match(source, /MAX_VISION_TOTAL_BYTES = 24 \* 1024 \* 1024/)
  assert.match(source, /messages = await attachVisionAssetsToMessages/)
})

test('model catalog exposes discovered vision capability and Settings can override it', () => {
  const catalog = read('supabase/functions/openrouter-models/index.ts')
  const settings = read('src/pages/SettingsPage.tsx')
  const storage = read('src/storage/llmProviders.ts')
  assert.match(catalog, /inferModelCapabilities/)
  assert.match(catalog, /result\.vision = true/)
  assert.match(catalog, /result\.image_input = true/)
  assert.match(settings, /视觉输入已启用/)
  assert.match(settings, /handleToggleSelectedVision/)
  assert.match(storage, /capabilities: metadata\.capabilities \?\? \{ text: true \}/)
})

test('Anthropic-native requests translate inline image data URLs to base64 sources with URL fallback', () => {
  const source = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(source, /buildAnthropicMessageContent/)
  assert.match(source, /parseInlineImageDataUrl/)
  assert.match(source, /source: \{ type: 'base64', media_type: inline\.mediaType, data: inline\.data \}/)
  assert.match(source, /source: \{ type: 'url', url: part\.image_url\.url \}/)
  assert.match(source, /isAnthropicNativeEndpoint/)
})
