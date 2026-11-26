import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')

test('Stash UI links to Veyr Library without reusing retired Knowledge graph', async () => {
  const [stash, client, migration] = await Promise.all([
    read('src/pages/StashPage.tsx'),
    read('src/storage/libraryFiles.ts'),
  ])
  assert.match(stash, /LibraryShelf/u)
  assert.match(stash, /promoteStashItemToLibrary/u)
  assert.match(client, /veyr-library-files/u)
  assert.match(client, /veyr-library-ingest/u)
  assert.match(client, /veyr-library-parse/u)
  assert.match(client, /veyr_library_files/u)
  assert.match(client, /veyr_parse_jobs/u)
  assert.doesNotMatch(stash, /knowledge_folders|learning_nodes|learning_edges/u)
})

test('Library UI is honest about parser and vector lifecycle', async () => {
  const shelf = await read('src/components/LibraryShelf.tsx')
  assert.match(shelf, /TXT \/ Markdown \/ PDF \/ DOCX \/ EPUB/u)
  assert.match(shelf, /扫描 PDF/u)
  assert.match(shelf, /向量未配置/u)
  assert.match(shelf, /补建向量/u)
  assert.match(shelf, /missingVectorCount/u)
  assert.match(shelf, /staleVectorCount/u)
  assert.match(shelf, /继续解析/u)
})
