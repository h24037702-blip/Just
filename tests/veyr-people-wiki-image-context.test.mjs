import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('People/Wiki stores model lookup keys and exactly two selected visual slots', () => {
  const migration = read('supabase/migrations/20261126130000_veyr_people_wiki_visual_profiles.sql')
  const page = read('src/pages/WikiPage.tsx')
  const sync = read('src/storage/supabaseSync.ts')
  assert.match(migration, /entry_type text not null default 'note'/)
  assert.match(migration, /aliases text\[\]/)
  assert.match(migration, /machine_keys text\[\]/)
  assert.match(migration, /primary_asset_id uuid/)
  assert.match(migration, /secondary_asset_id uuid/)
  assert.match(migration, /primary_asset_id <> secondary_asset_id/)
  assert.match(page, /entry\.entryType === 'person'/)
  assert.match(page, /visualPicker === 'primary'/)
  assert.match(page, /secondaryAssetId/)
  assert.match(page, /补充视觉/)
  assert.match(page, /machine keys（逗号分隔，不在普通阅读页展开）/)
  assert.match(sync, /entry_type: payload\.entryType/)
  assert.match(sync, /primary_asset_id: payload\.primaryAssetId/)
  assert.match(sync, /secondary_asset_id: payload\.secondaryAssetId/)
  assert.match(sync, /machine_keys: payload\.machineKeys/)
})

test('old images can be searched and re-presented without regenerating them', () => {
  const mcp = read('supabase/functions/hamster-mcp/index.ts')
  const app = read('src/App.tsx')
  assert.match(mcp, /registerTool\('search_image_assets'/)
  assert.match(mcp, /registerTool\('present_asset'/)
  assert.match(mcp, /\.eq\('user_id', USER_ID\)/)
  assert.match(mcp, /\.eq\('kind', 'image'\)/)
  assert.match(app, /PRESENT_ASSET_TOOL_NAME = 'present_asset'/)
  assert.match(app, /call\.name === IMAGE_GENERATION_TOOL_NAME \|\| call\.name === PRESENT_ASSET_TOOL_NAME/)
  assert.match(app, /generatedAssetIds\.push\(parsedResult\.asset_id\)/)
})

test('image generation resolves People/Wiki identity context and selected references', () => {
  const mcp = read('supabase/functions/hamster-mcp/index.ts')
  assert.match(mcp, /character_refs/)
  assert.match(mcp, /entry_type.*person/s)
  assert.match(mcp, /primary_asset_id/)
  assert.match(mcp, /secondary_asset_id/)
  assert.match(mcp, /PEOPLE\/WIKI VISUAL CONTEXT/)
  assert.match(mcp, /resolved_characters/)
})

test('mobile long-message edit scrolls internally and keeps actions reachable', () => {
  const css = read('src/pages/ChatPage.css')
  assert.match(css, /\.branch-edit-dialog textarea[\s\S]*max-height: min\(48vh, 420px\)/)
  assert.match(css, /\.branch-edit-actions[\s\S]*position: sticky/)
  assert.match(css, /@media \(max-width: 520px\)[\s\S]*max-height: 92dvh/)
})

test('in-place edit, manual branch, and assistant regenerate coexist', () => {
  const app = read('src/App.tsx')
  const page = read('src/pages/ChatPage.tsx')
  const storage = read('src/storage/chatStorage.ts')
  assert.match(app, /const editChatMessage = useCallback/)
  assert.match(app, /updateRemoteMessageContent\(target\.id, nextContent\)/)
  assert.match(app, /const branchFromMessage = useCallback/)
  assert.match(app, /const regenerateAssistant = useCallback/)
  assert.match(page, /mode: 'inline' \| 'branch'/)
  assert.match(page, /editMode === 'branch'/)
  assert.match(page, /onEditMessage\(editingMessage\.id, branchDraft\)/)
  assert.match(page, /onBranchFromMessage\(editingMessage\.id, branchDraft\)/)
  assert.match(storage, /export const editMessageContent/)
})
