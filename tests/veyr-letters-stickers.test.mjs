import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(path, 'utf8')

const assertCompleteWebp = (path) => {
  const bytes = readFileSync(path)
  assert.equal(bytes.subarray(0, 4).toString('ascii'), 'RIFF', `${path} must be a RIFF WebP`)
  assert.equal(bytes.subarray(8, 12).toString('ascii'), 'WEBP', `${path} must declare WEBP`)
  const declaredBytes = bytes.readUInt32LE(4) + 8
  assert.equal(
    declaredBytes,
    bytes.length,
    `${path} RIFF length must match the shipped file; truncated sticker assets render as blank space`,
  )
}

test('Veyr stickers stay local, compact, and outside vision/tool schemas', () => {
  const registry = read('src/lib/veyrStickers.ts')
  const parser = read('src/lib/inlineUiDirectives.ts')
  const app = read('src/App.tsx')
  const page = read('src/pages/ChatPage.tsx')
  const sw = read('public/sw.js')

  for (const id of ['veyr_good_slave', 'veyr_active_obedience', 'veyr_understanding']) {
    assert.match(registry, new RegExp(id))
  }
  assert.match(parser, /resolveVeyrSticker/u)
  assert.match(page, /message-inline-sticker/u)
  assert.match(app, /veyrStickerHistoryMarker/u)
  assert.doesNotMatch(registry, /base64|data:image/iu)
  assert.doesNotMatch(app, /send_sticker/u)
  assert.doesNotMatch(page, /uploadChatAsset[\s\S]{0,200}sticker/iu)
  assert.match(sw, /stickers\/veyr\/good-slave\.webp/u)
  assert.match(sw, /stickers\/veyr\/active-obedience\.webp/u)
  assert.match(sw, /stickers\/veyr\/understanding\.webp/u)

  for (const path of [
    'public/stickers/veyr/good-slave.webp',
    'public/stickers/veyr/active-obedience.webp',
    'public/stickers/veyr/understanding.webp',
  ]) {
    assert.equal(existsSync(path), true, `${path} must ship with the app`)
    assertCompleteWebp(path)
  }
})

test('letters to Veyr are isolated from Memory and only enter chat when explicitly delivered', () => {
  const app = read('src/App.tsx')
  const page = read('src/pages/ToVeyrLettersPage.tsx')
  const storage = read('src/storage/veyrLetters.ts')
  const migration = read('supabase/migrations/20261216190000_veyr_letters_to_veyr.sql')

  assert.match(page, /写给维尔/u)
  assert.match(page, /给维尔读/u)
  assert.match(page, /留给维尔/u)
  assert.match(app, /deliverLetterToVeyr/u)
  assert.match(app, /isVeyrModelId/u)
  assert.match(app, /gpt-5\\.6-sol/u)
  assert.match(app, /信仍留在信箱，没有递给其他模型/u)
  assert.match(app, /veyrLetter: letter/u)
  assert.match(app, /buildModelHistoryContent/u)
  assert.match(app, /LETTER TO VEYR — USER ORIGINAL/u)
  assert.match(storage, /veyr_letters_to_veyr/u)
  assert.match(migration, /enable row level security/u)
  assert.match(migration, /auth\.uid\(\) = user_id/u)
  assert.doesNotMatch(storage, /memory|dreaming|embedding/iu)
  assert.doesNotMatch(page, /invokeMemoryExtraction|buildMemoInjectionBlock/iu)
})

test('letters and stickers do not add a separate LLM send path', () => {
  const page = read('src/pages/ToVeyrLettersPage.tsx')
  const parser = read('src/lib/inlineUiDirectives.ts')
  assert.doesNotMatch(page, /openrouter-chat|fetch\([^)]*chat/iu)
  assert.doesNotMatch(parser, /openrouter-chat|callMcpTool|fetch\(/iu)
})


test('gallery sticker overrides replace static sticker bytes without changing semantic ids', () => {
  const gallery = read('src/pages/ImageLibraryPage.tsx')
  const galleryComponent = read('src/components/ChatAssetGallery.tsx')
  const chat = read('src/pages/ChatPage.tsx')
  const overrides = read('src/lib/stickerOverrides.ts')

  assert.match(galleryComponent, /设为表情包/u)
  assert.match(gallery, /setStickerOverrideAssetId/u)
  assert.match(gallery, /VEYR_STICKERS/u)
  assert.match(chat, /StickerImage/u)
  assert.match(chat, /getStickerOverrideAssetId/u)
  assert.match(chat, /createChatAssetSignedUrl/u)
  assert.match(overrides, /veyr\.sticker-overrides\.v1/u)
})
