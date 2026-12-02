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
  assert.match(page, /偏爱形象参考图 asset id/u)
  assert.match(page, /onEditPreference/u)
  assert.match(home, /id: "veyr-self", defaultEmoji: "🪞", label: "维尔自己", route: "\/veyr-self"/u)
  assert.match(app, /path="\/veyr-self"/u)
  assert.match(app, /buildVeyrSelfContext/u)
  assert.match(layout, /VEYR_HOME_LAYOUT_VERSION = 8/u)
  assert.match(layout, /'memory', 'veyr-self', 'adult-play', 'cottage'/u)
})

test('intimate Veyr self context survives continuation turns and has an explicit exit', () => {
  const source = read('src/storage/veyrSelfProfile.ts')
  const app = read('src/App.tsx')
  assert.match(source, /shouldUseIntimateContext/u)
  assert.match(source, /recentMessages\.slice\(-4\)\.reverse/u)
  assert.match(source, /message\.affectEvent === 'desire'/u)
  assert.match(source, /isIntimateConversationExitText/u)
  assert.match(source, /换/u)
  assert.match(source, /聊别的/u)
  assert.match(app, /const intimateContextActive = shouldUseIntimateContext/u)
  assert.match(app, /affectEvent: message\.meta\?\.affectDiagnostic\?\.event/u)
  assert.match(app, /desire: message\.meta\?\.affectState\?\.desire/u)
})

test('chat self tools are relationship-only and gated to relevant turns', () => {
  const selection = read('src/lib/chatToolSelection.ts')
  const mcp = read('supabase/functions/hamster-mcp/index.ts')

  for (const name of [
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

test('Novel Explicit stays book-scoped and feeds the existing director workflow', () => {
  const helper = read('src/lib/novelExplicitAssist.ts')
  const page = read('src/pages/NovelPage.tsx')

  assert.match(helper, /只服务当前小说，不读取作者与 Veyr 的 relationship 情色偏好/u)
  assert.match(helper, /阴茎、龟头、包皮、睾丸、精液/u)
  assert.match(helper, /bookAdultPreferences/u)
  assert.match(page, /🔥 Explicit/u)
  assert.match(page, /explicit_provider_id/u)
  assert.match(page, /explicit_model/u)
  assert.match(page, /effectiveExplicitProviderId/u)
  assert.match(page, /effectiveExplicitModel/u)
  assert.match(page, /allEnabledModelRecords/u)
  assert.match(page, /invokeModel\(model, prompt, 'novel-assist', effectiveExplicitProviderId\)/u)
  assert.match(page, /继承全局/u)
  assert.match(page, /bookConfig\.adult_preferences/u)
  assert.match(page, /setDirectorInput\(item\.directorInstruction\)/u)
  assert.doesNotMatch(helper, /buildVeyrSelfContext|listVeyrPreferences/u)
})

test('release list contains the additive Veyr self migration', () => {
  const release = read('scripts/veyr-remote-release.sh')
  assert.match(release, /20261203010000_veyr_self_profile_preferences\.sql/u)
})
