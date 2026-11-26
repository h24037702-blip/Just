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
