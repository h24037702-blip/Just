import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')

test('PDF parser uses incremental page OCR with canonical vision capabilities', async () => {
  const [edge, binary] = await Promise.all([
    read('supabase/functions/veyr-library-parse/index.ts'),
    read('supabase/functions/_shared/library_binary_document_parser.ts'),
  ])
  assert.match(edge, /pdf-v2-page-ocr/u)
  assert.match(edge, /resolveOcrVisionModel/u)
  assert.match(edge, /vision.*image.*images.*image_input.*multimodal/us)
  assert.match(edge, /module: 'library-ocr'/u)
  assert.match(edge, /PDF_OCR_PAGES_PER_BATCH/u)
  assert.match(edge, /next_page/u)
  assert.match(edge, /status: 'paused'/u)
  assert.match(edge, /openrouter-chat/u)
  assert.match(binary, /extractPdfScanImage/u)
  assert.match(binary, /extractImages/u)
  assert.match(binary, /format: 'png'/u)
})

test('OCR keeps page provenance and does not create a separate provider system', async () => {
  const edge = await read('supabase/functions/veyr-library-parse/index.ts')
  assert.match(edge, /pageStart: pageNumber/u)
  assert.match(edge, /pageEnd: pageNumber/u)
  assert.match(edge, /ocr_model/u)
  assert.match(edge, /\.from\('llm_providers'\)/u)
  assert.match(edge, /\.from\('enabled_models'\)/u)
  assert.doesNotMatch(edge, /ocr_providers|ocr_provider_settings/u)
})

test('Library client stops repeated parse calls when OCR pauses for configuration', async () => {
  const [client, shelf] = await Promise.all([
    read('src/storage/libraryFiles.ts'),
    read('src/components/LibraryShelf.tsx'),
  ])
  assert.match(client, /\['completed', 'cancelled', 'paused'\]/u)
  assert.match(shelf, /扫描 PDF 会复用当前视觉模型做 OCR/u)
  assert.match(shelf, /继续 OCR \/ 解析/u)
})

test('parser-version upgrade resets old chunks atomically through a database RPC', async () => {
  const [edge, migration] = await Promise.all([
    read('supabase/functions/veyr-library-parse/index.ts'),
    read('supabase/migrations/20261126103000_veyr_parser_upgrade_reset.sql'),
  ])
  assert.match(edge, /veyr_reset_library_parse_for_version/u)
  assert.doesNotMatch(edge, /chunkResetError/u)
  assert.match(migration, /for update/u)
  assert.match(migration, /delete from public\.veyr_library_chunks/u)
  assert.match(migration, /parser_upgraded_from/u)
  assert.match(migration, /user_id = owner_id/u)
})
