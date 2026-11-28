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
