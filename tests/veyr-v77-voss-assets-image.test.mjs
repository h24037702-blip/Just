import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Voss Advice has a dedicated icon, route, page and two tiny MCP tools', () => {
  assert.ok(existsSync(new URL('../public/assets/voss-advice/icon-128.png', import.meta.url)))
  assert.ok(existsSync(new URL('../public/assets/voss-advice/icon-64.png', import.meta.url)))
  assert.ok(existsSync(new URL('../public/assets/voss-advice/icon-32.png', import.meta.url)))
  const app = read('src/App.tsx')
  const home = read('src/pages/HomePage.tsx')
  const mcp = read('supabase/functions/hamster-mcp/index.ts')
  assert.match(app, /path="\/voss-advice"/)
  assert.match(home, /id:\s*["']voss-advice["']/)
  assert.match(mcp, /registerTool\(['"]consult_voss['"]/)
  assert.match(mcp, /registerTool\(['"]leave_voss_question['"]/)
})

test('Voss Advice SQL is owner-scoped and answer conversion is atomic', () => {
  const sql = read('supabase/migrations/20261125107500_veyr_voss_advice.sql')
  assert.match(sql, /create table if not exists public\.veyr_voss_advice/)
  assert.match(sql, /create table if not exists public\.veyr_voss_questions/)
  assert.match(sql, /user_id = \(select auth\.uid\(\)\)/)
  assert.match(sql, /create or replace function public\.veyr_voss_answer_question/)
  assert.match(sql, /linked_advice_id = advice_id/)
})

test('chat assets store bytes outside message text and preserve branch-aware image lookup', () => {
  const sql = read('supabase/migrations/20261125107600_veyr_chat_assets.sql')
  const storage = read('src/storage/chatAssets.ts')
  assert.match(sql, /create table if not exists public\.veyr_chat_assets/)
  assert.match(sql, /thumbnail_path text/)
  assert.match(sql, /parent_asset_ids uuid\[\]/)
  assert.match(sql, /with recursive session_tip/)
  assert.match(sql, /join public\.messages parent on parent\.id = branch\.parent_message_id/)
  assert.match(sql, /not \(parent\.id = any\(branch\.path\)\)/)
  assert.match(storage, /THUMB_MAX_EDGE = 512/)
  assert.match(storage, /createSignedUrl/)
  assert.equal((storage.match(/export const ensureChatAssetThumbnail/g) ?? []).length, 1)
})

test('chat asset rendering is lazy and does not place base64 into messages', () => {
  const gallery = read('src/components/ChatAssetGallery.tsx')
  const app = read('src/App.tsx')
  assert.match(gallery, /IntersectionObserver/)
  assert.match(gallery, /rootMargin:\s*['"]600px 0px['"]/)
  assert.match(gallery, /loading="lazy"/)
  assert.match(gallery, /decoding="async"/)
  assert.match(app, /meta\.attachmentIds/)
  assert.doesNotMatch(app, /data:image\/[a-z+.-]+;base64/i)
})


test('explicit chat file references expose the transient document reader only for that turn', () => {
  const app = read('src/App.tsx')
  const mcp = read('supabase/functions/hamster-mcp/index.ts')
  assert.match(mcp, /registerTool\(['"]read_chat_asset_text['"]/)
  assert.match(mcp, /超过 2MB/)
  assert.match(mcp, /openPdfDocument/)
  assert.match(mcp, /parseDocxDocument/)
  assert.match(mcp, /parseEpubDocument/)
  assert.match(mcp, /不会自动存入资料库/)
  assert.match(app, /currentTurnHasTextFileAsset/)
  assert.match(app, /alwaysOnNames\.add\(CHAT_ASSET_TEXT_TOOL_NAME\)/)
})

test('image generation is independent, persisted, reference-aware and bounded', () => {
  const sql = read('supabase/migrations/20261125107700_veyr_image_settings.sql')
  const mcp = read('supabase/functions/hamster-mcp/index.ts')
  const imageProvider = read('supabase/functions/_shared/image-provider.ts')
  const imageJobStore = read('supabase/functions/_shared/image-job-store.ts')
  const app = read('src/App.tsx')
  assert.match(sql, /create table if not exists public\.veyr_image_settings/)
  assert.match(mcp, /registerTool\(['"]generate_image['"]/)
  assert.match(mcp, /callImageProvider/)
  assert.match(imageProvider, /input_references/)
  assert.match(imageProvider, /\/images`/)
  assert.match(imageProvider, /\/images\/generations`/)
  assert.match(imageProvider, /b64_json/)
  assert.match(imageProvider, /first\.url/)
  assert.match(mcp, /veyr_chat_latest_image_asset/)
  assert.match(mcp, /MAX_REFERENCE_IMAGE_BYTES = 12 \* 1024 \* 1024/)
  assert.match(mcp, /MAX_TOTAL_REFERENCE_BYTES = 24 \* 1024 \* 1024/)
  assert.match(imageJobStore, /MAX_GENERATED_IMAGE_BASE64_CHARS = 32 \* 1024 \* 1024/)
  assert.match(imageJobStore, /generated\.bytes\.byteLength \* 4 \/ 3 > MAX_GENERATED_IMAGE_BASE64_CHARS/)
  assert.match(app, /imageGenerationSucceeded/)
  assert.match(app, /本轮已经成功生成过一张图片/)
})

test('image generation has a longer bounded MCP timeout than ordinary tools', () => {
  const client = read('src/lib/mcpTools.ts')
  const imageProvider = read('supabase/functions/_shared/image-provider.ts')
  assert.match(client, /IMAGE_GENERATION_TIMEOUT_MS = 120 \* 1000/)
  assert.match(client, /name === 'generate_image' \? IMAGE_GENERATION_TIMEOUT_MS : REQUEST_TIMEOUT_MS/)
  assert.match(imageProvider, /AbortSignal\.timeout\(110 \* 1000\)/)
})

test('Game Mode relayout prevents narrow-screen character overlap after resize', () => {
  const scene = read('src/game/scenes/HomeScene.ts')
  assert.match(scene, /layoutCharacters\(\)/)
  assert.match(scene, /minimumSpacing = 72/)
  assert.match(scene, /this\.scale\.on\(['"]resize['"], \(\) => \{\s*this\.layoutCharacters\(\)/s)
})


test('uploaded images reuse private Storage bytes by content hash while keeping separate asset rows', () => {
  const assets = read('src/storage/chatAssets.ts')
  const migration = read('supabase/migrations/20261128120000_veyr_chat_asset_content_hash.sql')
  assert.match(migration, /add column if not exists content_hash text/u)
  assert.match(migration, /idx_veyr_chat_assets_content_hash/u)
  assert.match(assets, /crypto\.subtle\.digest\('SHA-256'/u)
  assert.match(assets, /\.eq\('content_hash', contentHash\)/u)
  assert.match(assets, /storage_path: reusableAsset\.storagePath/u)
  assert.match(assets, /content_hash: contentHash/u)
  assert.match(assets, /isMissingContentHashColumn/u)
  assert.match(assets, /\.eq\('storage_path', asset\.storagePath\)/u)
  assert.match(assets, /sharedRows/u)
})


test('low-data gallery refuses to download originals just to backfill missing thumbnails', () => {
  const gallery = read('src/components/ChatAssetGallery.tsx')
  assert.match(gallery, /getDataSaverEnabled\(\)/u)
  assert.match(gallery, /setThumbnailUnavailable\(true\)/u)
  assert.match(gallery, /无缩略图 · 点开原图/u)
  assert.match(gallery, /ensureChatAssetThumbnail/u)
})
