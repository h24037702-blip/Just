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
