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
