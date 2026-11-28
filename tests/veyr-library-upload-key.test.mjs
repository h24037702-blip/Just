import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const client = fs.readFileSync('src/storage/libraryFiles.ts', 'utf8')
const ingest = fs.readFileSync('supabase/functions/veyr-library-ingest/index.ts', 'utf8')

test('Library storage keys stay ASCII-safe while display filenames remain unchanged', () => {
  assert.match(client, /const libraryStorageObjectName/u)
  assert.match(client, /`source\$\{safeStorageExtension\(displayFileName\)\}`/u)
  assert.match(client, /libraryStorageObjectName\(name\)/u)
  assert.match(client, /fileName,\s*sizeBytes:\s*blob\.size,\s*metadata/u)
  assert.doesNotMatch(client, /uploads\/\$\{Date\.now\(\)\}-\$\{crypto\.randomUUID\(\)\}\/\$\{name\}/u)
})

test('chat-asset promotion uses the same ASCII-safe Library object naming', () => {
  assert.match(ingest, /const libraryStorageObjectName/u)
  assert.match(ingest, /chat-assets\/\$\{asset\.id\}\/\$\{libraryStorageObjectName\(asset\.filename\)\}/u)
  assert.match(ingest, /p_file_name: asset\.filename/u)
})

test('upload errors preserve non-JSON gateway or storage detail', () => {
  assert.match(client, /text\.slice\(0, 320\)/u)
  assert.match(client, /payload\.details/u)
  assert.match(client, /payload\.hint/u)
})
