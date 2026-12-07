import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const chatAssets = fs.readFileSync('src/storage/chatAssets.ts', 'utf8')

test('chat attachment storage paths use an ASCII-safe object name', () => {
  assert.ok(chatAssets.includes('const chatAssetStorageObjectName'))
  assert.ok(chatAssets.includes('source${safeStorageExtension(displayFilename)}'))
  assert.ok(chatAssets.includes('storagePath = `${userId}/${storageScope}/${assetId}/${chatAssetStorageObjectName(filename)}`'))
  assert.ok(!chatAssets.includes('storagePath = `${userId}/${storageScope}/${assetId}/${filename}`'))
})

test('chat attachment display filenames remain separate metadata', () => {
  assert.ok(chatAssets.includes('const filename = sanitizeFilename(file.name)'))
  assert.ok(chatAssets.includes('filename,'))
  assert.ok(chatAssets.includes('mime_type: file.type'))
})
