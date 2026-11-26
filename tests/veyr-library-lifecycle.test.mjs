import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(path, 'utf8')

test('Library lifecycle migration supports chat provenance, vector cleanup and owner-scoped delete', () => {
  const sql = read('supabase/migrations/20261126110000_veyr_library_lifecycle.sql')
  assert.match(sql, /source_chat_asset_id uuid/)
  assert.match(sql, /veyr_delete_library_file_vectors/)
  assert.match(sql, /veyr_delete_library_file_record/)
  assert.match(sql, /on delete set null/)
  assert.match(sql, /veyr_validate_library_provenance/)
  assert.match(sql, /Stash source must belong to the Library owner/)
  assert.match(sql, /Chat Asset source must belong to the Library owner/)
  assert.match(sql, /auth\.uid\(\)/)
})

test('chat file assets can be promoted without changing Chat Asset lifetime', () => {
  const gallery = read('src/components/ChatAssetGallery.tsx')
  const library = read('src/storage/libraryFiles.ts')
  const edge = read('supabase/functions/veyr-library-ingest/index.ts')
  assert.match(gallery, /存入资料库/)
  assert.match(gallery, /promoteChatAssetToLibrary/)
  assert.match(library, /listPromotedChatAssetIds/)
  assert.match(edge, /promote_chat_asset/)
  assert.match(edge, /veyr-chat-assets/)
  assert.match(edge, /chat-assets\/\$\{asset\.id\}/)
})

test('Library UI exposes per-file vector rebuild, vector cleanup and Library removal', () => {
  const shelf = read('src/components/LibraryShelf.tsx')
  const stash = read('src/pages/StashPage.tsx')
  assert.match(shelf, /重建向量/)
  assert.match(shelf, /清空向量/)
  assert.match(shelf, /移出资料库/)
  assert.match(stash, /mode: 'rebuild'/)
  assert.match(stash, /deleteLibraryFileVectors/)
  assert.match(stash, /deleteLibraryFile\(file\.id\)/)
})
