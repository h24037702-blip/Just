import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(path, 'utf8')

test('Image Library can hand a stable asset id back to Chat without copying image bytes', () => {
  const page = read('src/pages/ImageLibraryPage.tsx')
  assert.match(page, /veyr\.chat\.pending-reference-assets\.v1/u)
  assert.match(page, /JSON\.stringify\(\[asset\.id\]\)/u)
  assert.match(page, /navigate\('\/chat'\)/u)
  assert.match(page, /onReference=\{handleReference\}/u)
  assert.doesNotMatch(page, /createChatAssetSignedUrl|storage\.from/u)
})

test('Chat consumes the one-shot reference queue into its existing referenceAssets composer state', () => {
  const chat = read('src/pages/ChatPage.tsx')
  assert.match(chat, /sessionStorage\.getItem\('veyr\.chat\.pending-reference-assets\.v1'\)/u)
  assert.match(chat, /sessionStorage\.removeItem\('veyr\.chat\.pending-reference-assets\.v1'\)/u)
  assert.match(chat, /fetchChatAssets\(ids\)/u)
  assert.match(chat, /setReferenceAssets/u)
})


test('Image Library permanent delete inspects references before removing asset bytes', () => {
  const page = read('src/pages/ImageLibraryPage.tsx')
  const storage = read('src/storage/chatAssets.ts')
  const gallery = read('src/components/ChatAssetGallery.tsx')
  assert.match(page, /inspectChatAssetDeleteImpact\(asset\)/u)
  assert.match(page, /永久删除这张图片/u)
  assert.match(page, /deleteChatAsset\(asset\)/u)
  assert.match(storage, /parent_asset_ids/u)
  assert.match(storage, /primary_asset_id/u)
  assert.match(storage, /secondary_asset_id/u)
  assert.match(storage, /source_chat_asset_id/u)
  assert.match(storage, /storage\.from\(BUCKET\)\.remove\(storagePaths\)/u)
  assert.match(gallery, /onDelete\?: \(asset: ChatAsset\) => void/u)
})


test('Chat carries recent branch images for several user turns without re-uploading bytes', () => {
  const app = read('src/App.tsx')
  assert.match(app, /VISION_CARRY_USER_TURNS = 3/u)
  assert.match(app, /VISION_CARRY_MAX_ASSETS = 4/u)
  assert.match(app, /collectVisionCarryAssetIds/u)
  assert.match(app, /let skippedCurrentUser = false/u)
  assert.match(app, /for \(let index = branchMessages\.length - 1; index >= 0; index -= 1\)/u)
  assert.match(app, /message\.meta\?\.attachmentIds/u)
  assert.match(app, /previousUserTurns >= VISION_CARRY_USER_TURNS/u)
  assert.match(app, /\.filter\(\(id\) => byId\.get\(id\)\?\.kind === 'image'\)\s*\.slice\(0, VISION_CARRY_MAX_ASSETS\)/u)
  assert.match(app, /recent_branch_image/u)
  assert.match(app, /requestBody\.visionAssetIds = currentTurnImageAssetIds/u)
  assert.doesNotMatch(app, /uploadChatAsset\([^\n]*recent_branch_image/u)
})
