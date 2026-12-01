import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('AO3 selected source is fixed-host, read-only, rate-aware and independent from ordinary Web', () => {
  const source = read('supabase/functions/_shared/ao3-source.ts')
  const mcp = read('supabase/functions/veyr-web-search-mcp/index.ts')
  const routing = read('src/lib/specialSourceRouting.ts')
  assert.match(source, /https:\/\/archiveofourown\.org/u)
  assert.match(source, /REQUEST_GAP_MS = 1_500/u)
  assert.match(source, /tag_search\[wrangling_status\].*canonical/u)
  assert.match(source, /tag_id/u)
  assert.match(source, /maxChars = 8_000/u)
  assert.doesNotMatch(source, /password|email|cookie|session_token/iu)
  assert.match(mcp, /registerTool\('ao3_search'/u)
  assert.match(mcp, /registerTool\('ao3_tag'/u)
  assert.match(mcp, /registerTool\('ao3_read'/u)
  const ordinaryWebGate = mcp.indexOf('if (!settings.enabled) return')
  assert.ok(mcp.indexOf("server.registerTool('academic_search'") < ordinaryWebGate)
  assert.ok(mcp.indexOf("server.registerTool('ao3_search'") < ordinaryWebGate)
  assert.ok(mcp.indexOf("server.registerTool('web_search'") > ordinaryWebGate)
  assert.match(routing, /ao3: new Set\(\['ao3_search', 'ao3_tag', 'ao3_read'\]\)/u)
})

test('legacy surface prompts are Veyr-native while keeping their original functional contracts', () => {
  const overlays = read('src/constants/aiOverlays.ts')
  const novel = read('src/pages/NovelPage.tsx')
  const forum = read('src/pages/forumShared.ts')
  const rp = read('src/pages/RpRoomPage.tsx')
  assert.match(overlays, /咪咪/u)
  assert.match(overlays, /客服/u)
  assert.match(overlays, /\|\|\|/u)
  assert.match(novel, /严格返回 JSON/u)
  assert.match(novel, /公开\/隐藏信息/u)
  assert.match(novel, /前文真话\/谎言/u)
  assert.match(forum, /咪咪的私人论坛/u)
  assert.match(rp, /角色只知道其经历与现场能够知道的事/u)
  assert.match(rp, /不要替玩家决定行动、思想或感受/u)
})

test('surface-prompt migration only replaces blank or exact legacy defaults', () => {
  const migration = read('supabase/migrations/20261201018000_veyr_surface_prompt_refresh.sql')
  assert.match(migration, /coalesce\(btrim\(snack_system_prompt\), ''\) = ''/u)
  assert.match(migration, /or snack_system_prompt = \$old\$/u)
  assert.match(migration, /where coalesce\(btrim\(system_prompt\), ''\) = ''/u)
  assert.match(migration, /title = '__global_config__'/u)
  assert.match(migration, /model_config #>> '\{prompts,writing_prompt\}' = \$old\$/u)
  assert.doesNotMatch(migration, /update public\.prompt_templates/u)
})
