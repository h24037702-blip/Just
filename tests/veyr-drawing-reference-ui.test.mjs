import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(path, 'utf8')

test('Drawing Studio exposes local, library, and previous-turn reference image entry points', () => {
  const page = read('src/pages/DrawingStudioPage.tsx')
  assert.match(page, /＋ 上传参考图/u)
  assert.match(page, /从图库选择/u)
  assert.match(page, /使用上一轮作参考/u)
  assert.match(page, /uploadImageLibraryAsset\(file\)/u)
  assert.match(page, /listChatImageAssets\(\{ source: 'all'/u)
  assert.match(page, /reference_asset_ids: pinnedAssetIds/u)
  assert.match(page, /ChatAssetGallery assetIds=\{pinnedAssetIds\}/u)
})

test('Drawing Studio reports canonical image reference capability without pretending unknown support is known', () => {
  const page = read('src/pages/DrawingStudioPage.tsx')
  assert.match(page, /capabilities\.image_reference === true/u)
  assert.match(page, /capabilities\.image_edit === true/u)
  assert.match(page, /当前模型标记为不支持参考图/u)
  assert.match(page, /接口可传参考图 · 模型能力未标注/u)
  assert.match(page, /参考图能力未知/u)
  assert.match(page, /fetchImageGenerationSettings\(user\.id\)/u)
  assert.match(page, /fetchEnabledModelsWithProviders\(user\.id\)/u)
})

test('Drawing Studio honors the configured reference-image limit', () => {
  const page = read('src/pages/DrawingStudioPage.tsx')
  assert.match(page, /maxReferenceImages = imageSettings\?\.maxReferenceImages \?\? 3/u)
  assert.match(page, /slice\(-maxReferenceImages\)/u)
  assert.match(page, /pinnedAssetIds\.length\}\/\{maxReferenceImages\} 张/u)
})

test('Drawing Studio only offers HiAPI Niji aspect ratios accepted by the upstream API', () => {
  const page = read('src/pages/DrawingStudioPage.tsx')
  assert.match(page, /midjourney\/niji/u)
  assert.match(page, /\['1:1', '16:9', '9:16'\]/u)
  assert.match(page, /getAspectRatioOptions\(imageSettings, imageProvider\)/u)
  assert.match(page, /aspectRatioOptions\.map/u)
})
