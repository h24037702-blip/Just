import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8')

test('Scrapling pre-filter is optional, chunk-selecting, and wired after External MCP results', () => {
  const app = read('src/App.tsx')
  const client = read('src/lib/scraplingPrefilter.ts')
  const edge = read('supabase/functions/veyr-scrapling-prefilter/index.ts')
  const migration = read('supabase/migrations/20261201014000_veyr_scrapling_prefilter.sql')
  const settings = read('src/pages/SettingsPage.tsx')
  const panel = read('src/components/ScraplingPrefilterSettingsPanel.tsx')
  const release = read('scripts/veyr-remote-release.sh')
  const config = read('supabase/config.toml')

  assert.match(app, /maybePrefilterScraplingToolResult/u)
  assert.match(client, /ext_scrapling__/u)
  assert.match(client, /PREFILTER_NETWORK_FLOOR_CHARS = 12_000/u)

  assert.match(edge, /Return ONLY valid JSON/u)
  assert.match(edge, /Never rewrite, summarize, paraphrase/u)
  assert.match(edge, /resolveLlmProviderById/u)
  assert.match(edge, /round_robin/u)
  assert.match(edge, /all_candidates_failed/u)
  assert.match(edge, /failure_mode === 'stop'/u)
  assert.match(edge, /sourceText/u)

  assert.match(migration, /veyr_scrapling_prefilter_settings/u)
  assert.match(migration, /failure_mode/u)
  assert.match(migration, /rotation_cursor/u)
  assert.match(migration, /enable row level security/u)

  assert.match(settings, /ScraplingPrefilterSettingsPanel/u)
  assert.match(panel, /至少需要两个不同的候选模型/u)
  assert.match(panel, /过滤层出错默认绕过/u)
  assert.match(panel, /32000/u)

  assert.match(config, /functions\.veyr-scrapling-prefilter/u)
  assert.match(release, /20261201014000_veyr_scrapling_prefilter\.sql/u)
})
