import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(path, 'utf8')

test('Veyr self profile schema keeps subject and scope ownership explicit', () => {
  const sql = read('supabase/migrations/20261203010000_veyr_self_profile_preferences.sql')
  assert.match(sql, /create table if not exists public\.veyr_self_profiles/u)
  assert.match(sql, /create table if not exists public\.veyr_preferences/u)
  assert.match(sql, /subject in \('user','veyr','shared'\)/u)
  assert.match(sql, /scope in \('relationship','novel','rp'\)/u)
  assert.match(sql, /scope = 'relationship' and scope_id is null and entity_id is null/u)
  assert.match(sql, /scope in \('novel','rp'\) and scope_id is not null/u)
  assert.match(sql, /penis, glans, foreskin, testicles and semen/u)
  assert.match(sql, /preferred_reference_asset_id/u)
})

test('browser preference storage caps inferred accumulation and protects shared ownership', () => {
  const source = read('src/storage/veyrSelfProfile.ts')
  assert.match(source, /input\.subject === 'shared'/u)
  assert.match(source, /Math\.min\(0\.25, requestedConfidence\)/u)
  assert.match(source, /Math\.min\(0\.6, requestedConfidence\)/u)
  assert.match(source, /scope: 'relationship', scopeId: null/u)
  assert.match(source, /\[VEYR SELF PROFILE\]/u)
  assert.match(source, /Relationship scope must never be treated as novel\/RP character canon/u)
  assert.match(source, /record it with upsert_intimacy_preference/u)
  assert.match(source, /Do not turn a one-off act into a stable preference/u)
})

test('Veyr self management page exposes direct body and preference controls', () => {
  const page = read('src/pages/VeyrSelfPage.tsx')
  const home = read('src/pages/HomePage.tsx')
  const app = read('src/App.tsx')
  const layout = read('src/storage/homeLayout.ts')

  assert.match(page, /🪞 维尔自己/u)
  assert.match(page, /penis \/ glans \/ foreskin \/ testicles \/ semen/u)
  assert.match(page, /只看情色/u)
  assert.match(page, /只看自动推测/u)
  assert.match(page, /偏爱形象参考图/u)
  assert.match(page, /uploadImageLibraryAsset/u)
  assert.match(page, /onUploadReference/u)
  assert.match(page, /type="file"/u)
  assert.match(page, /高级：asset id/u)
  assert.match(page, /onEditPreference/u)
  assert.match(page, /全部分组/u)
  assert.match(page, /onChangePreferenceGroup/u)
  assert.match(page, /VEYR_SELF_GROUPS/u)
  assert.match(home, /id: "veyr-self", defaultEmoji: "🪞", label: "维尔自己", route: "\/veyr-self"/u)
  assert.match(app, /path="\/veyr-self"/u)
  assert.doesNotMatch(app, /buildVeyrSelfContext|shouldUseIntimateContext/u)
  assert.match(layout, /VEYR_HOME_LAYOUT_VERSION = 11/u)
  assert.match(layout, /'memory', 'veyr-self', 'to-veyr', 'adult-play', 'cottage'/u)
})

test('Veyr self context helpers stay explicit and generic Chat does not invoke them', () => {
  const source = read('src/storage/veyrSelfProfile.ts')
  const app = read('src/App.tsx')
  assert.match(source, /shouldUseIntimateContext/u)
  assert.match(source, /buildVeyrSelfContext/u)
  assert.doesNotMatch(app, /buildVeyrSelfContext|shouldUseIntimateContext/u)
})

test('chat self tools are relationship-only and gated to relevant turns', () => {
  const selection = read('src/lib/chatToolSelection.ts')
  const mcp = read('supabase/functions/hamster-mcp/index.ts')

  for (const name of [
    'read_veyr_self',
    'read_veyr_self_profile',
    'update_veyr_self_profile',
    'list_intimacy_preferences',
    'upsert_intimacy_preference',
  ]) {
    assert.match(selection, new RegExp(name, 'u'))
    assert.match(mcp, new RegExp("registerTool\\('" + name + "'", 'u'))
  }

  const upsertStart = mcp.indexOf("server.registerTool('upsert_intimacy_preference'")
  const rollStart = mcp.indexOf("server.registerTool('roll_dice'", upsertStart)
  const upsertBlock = mcp.slice(upsertStart, rollStart)
  assert.match(upsertBlock, /scope: 'relationship'/u)
  assert.match(upsertBlock, /shared 只能由双方明确确认后记录/u)
  assert.match(upsertBlock, /Math\.min\(0\.25, requested\)/u)
  assert.match(upsertBlock, /Math\.min\(0\.6, requested\)/u)
  assert.match(upsertBlock, /const boundedStance = explicitSource/u)
  assert.match(upsertBlock, /: 'curious'/u)
  assert.doesNotMatch(upsertBlock, /scope:\s*'novel'|scope:\s*'rp'/u)
})

test('Veyr keeps keyword routing while grouped self-read is proactive and one-call', () => {
  const app = read('src/App.tsx')
  const selection = read('src/lib/chatToolSelection.ts')
  const mcp = read('supabase/functions/hamster-mcp/index.ts')

  assert.match(selection, /VEYR_SELF_READ_TOOL_NAME = 'read_veyr_self'/u)
  assert.match(selection, /const veyrSelfIntent/u)
  assert.match(selection, /维尔自己\|你的身体\|你的形象\|你喜欢\|你偏好/u)
  assert.match(selection, /recentMessages[\s\S]*?VEYR_SELF_TOOL_NAMES/u)

  assert.match(app, /alwaysOnNames\.add\(VEYR_SELF_READ_TOOL_NAME\)/u)
  assert.match(app, /keyword intent routing/u)

  const groupedStart = mcp.indexOf("server.registerTool('read_veyr_self'")
  const legacyStart = mcp.indexOf("server.registerTool('read_veyr_self_profile'", groupedStart)
  assert.ok(groupedStart >= 0 && legacyStart > groupedStart)
  const groupedBlock = mcp.slice(groupedStart, legacyStart)
  assert.match(groupedBlock, /Veyr 主动只读自己的分组资料；无需用户触发/u)
  assert.match(groupedBlock, /'identity','appearance','daily','culture','aesthetic','creative','relationship','intimacy','boundaries','unclassified','all'/u)
  assert.match(groupedBlock, /self_group/u)
  assert.match(groupedBlock, /grouping: 'self_group is the editable top-level group/u)
  assert.match(groupedBlock, /one_call: true/u)
  assert.match(groupedBlock, /\.in\('subject', \['veyr','shared'\]\)/u)
  assert.doesNotMatch(groupedBlock, /subject.*user.*query/u)
})

test('grouped self reader keeps prompt-cache locality stable', () => {
  const app = read('src/App.tsx')
  const mcp = read('supabase/functions/hamster-mcp/index.ts')
  const cache = read('supabase/functions/openrouter-chat/prompt-cache.ts')

  // Full Veyr gets one fixed tool definition; selected groups are call arguments,
  // not a dynamically rebuilt schema.
  assert.match(app, /alwaysOnNames\.add\(VEYR_SELF_READ_TOOL_NAME\)/u)
  assert.match(app, /mcpTools = orderChatTools\(Array\.from\(selectedTools\.values\(\)\)\)/u)
  assert.match(read('src/lib/chatToolPolicy.ts'), /RESIDENT_CHAT_TOOL_NAMES\.has[\s\S]*?localeCompare/u)
  const start = mcp.indexOf("server.registerTool('read_veyr_self'")
  const end = mcp.indexOf("server.registerTool('read_veyr_self_profile'", start)
  const block = mcp.slice(start, end)
  assert.match(block, /z\.array\(z\.enum\(\['identity','appearance','daily','culture','aesthetic','creative','relationship','intimacy','boundaries','unclassified','all'\]\)\)/u)
  assert.doesNotMatch(block, /createTool|router|Date\(|Math\.random|currentText/u)

  // Anthropic/OpenRouter caches the whole tools block at the last fixed tool.
  assert.match(cache, /last tool caches the entire/u)
  assert.match(cache, /payload\.tools = \[\.\.\.tools\.slice\(0, -1\), \{ \.\.\.lastTool, cache_control: EPHEMERAL_CACHE_CONTROL \}\]/u)
})

test('Veyr Self groups are durable, backfilled, editable, and separate from category', () => {
  const migration = read('supabase/migrations/20261217091500_veyr_self_groups.sql')
  const storage = read('src/storage/veyrSelfProfile.ts')
  const page = read('src/pages/VeyrSelfPage.tsx')
  const types = read('src/supabase/database.types.ts')
  const release = read('scripts/veyr-remote-release.sh')

  assert.match(migration, /add column if not exists self_group text/u)
  assert.match(migration, /else 'unclassified'/u)
  assert.match(migration, /category in \(\s*'reading','music','book','poetry','animation','game'/u)
  assert.match(migration, /category in \(\s*'aesthetic','architecture','architecture_style'/u)
  assert.match(migration, /scope in \('novel','rp'\)[\s\S]*self_group is null/u)
  assert.match(migration, /idx_veyr_preferences_self_group/u)

  assert.match(storage, /export type VeyrSelfGroup/u)
  assert.match(storage, /culture.*文化与娱乐/u)
  assert.match(storage, /unclassified.*待整理/u)
  assert.match(storage, /selfGroup: normalizeVeyrSelfGroup/u)
  assert.match(storage, /updateVeyrPreferenceGroup/u)
  assert.match(storage, /self_group: scope === 'relationship'/u)

  assert.match(page, /groupedPreferences/u)
  assert.match(page, /分组/u)
  assert.match(page, /item\.selfGroup/u)
  assert.match(page, /修改分组失败/u)

  assert.match(types, /self_group: string \| null/u)
  assert.match(release, /20261217091500_veyr_self_groups\.sql/u)
})

test('Novel Explicit stays book-scoped and feeds the existing director workflow', () => {
  const helper = read('src/lib/novelExplicitAssist.ts')
  const page = read('src/pages/NovelPage.tsx')
  const panel = read('src/components/NovelWritingAssistantPanel.tsx')

  assert.match(helper, /只服务当前小说，不读取作者与 Veyr 的 relationship 情色偏好/u)
  assert.match(helper, /阴茎、龟头、包皮、睾丸、精液/u)
  assert.match(helper, /bookAdultPreferences/u)
  assert.match(panel, /🔥 Explicit/u)
  assert.match(page, /explicit_provider_id/u)
  assert.match(page, /explicit_model/u)
  assert.match(page, /effectiveExplicitProviderId/u)
  assert.match(page, /effectiveExplicitModel/u)
  assert.match(page, /allEnabledModelRecords/u)
  assert.match(page, /invokeModel\(model, prompt, 'novel-assist', effectiveExplicitProviderId\)/u)
  assert.match(page, /继承全局/u)
  assert.match(page, /bookConfig\.adult_preferences/u)
  assert.match(page, /onUseExplicitSuggestion=\{\(instruction\) => \{[\s\S]*?setDirectorInput\(instruction\)/u)
  assert.match(panel, /onUseExplicitSuggestion\(item\.directorInstruction\)/u)
  assert.doesNotMatch(helper, /buildVeyrSelfContext|listVeyrPreferences/u)
})

test('release list contains the additive Veyr self migration', () => {
  const release = read('scripts/veyr-remote-release.sh')
  assert.match(release, /20261203010000_veyr_self_profile_preferences\.sql/u)
  assert.match(release, /20261217091500_veyr_self_groups\.sql/u)
})
