import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const settings = readFileSync('src/pages/SettingsPage.tsx', 'utf8')
const providers = readFileSync('src/storage/llmProviders.ts', 'utf8')
const chat = readFileSync('supabase/functions/openrouter-chat/index.ts', 'utf8')
const migration = readFileSync('supabase/migrations/20261127070000_veyr_visible_provider_keys_and_model_roles.sql', 'utf8')
const gameCss = readFileSync('src/game/gameHud.css', 'utf8')
const web = readFileSync('src/components/WebSearchSettingsPanel.tsx', 'utf8')

test('Provider keys are visible/editable in Veyr and no longer require dashboard-only secrets', () => {
  assert.match(settings, /API Key/)
  assert.match(settings, /编辑 \/ 查看 Key/)
  assert.match(settings, /showNewProviderApiKey/)
  assert.match(settings, /showEditProviderApiKey/)
  assert.match(providers, /apiKey: String\(row\.api_key/)
  assert.match(migration, /add column if not exists api_key text not null default ''/)
})

test('Vision is a preprocessing role and the selected chat model remains the final speaker', () => {
  assert.match(settings, /识图 \/ Vision/)
  assert.match(chat, /runVisionPrepass/)
  assert.match(chat, /injectVisionObservation/)
  assert.match(chat, /requestProvider(?:WithCreativeRetry)?\(runtimeProvider/)
  assert.doesNotMatch(chat, /runtimeProvider\s*=\s*visionProvider/)
})

test('Image and Web Search credentials/settings are visible product controls', () => {
  assert.match(settings, /生图 \/ Image/)
  assert.match(settings, /Image Provider/)
  assert.match(settings, /Image Model/)
  assert.match(web, /web-search-api-key/)
  assert.match(web, /showApiKey/)
})

test('Game Mode uses the Veyr low-saturation palette', () => {
  assert.match(gameCss, /--game-shell-base:\s*#242624/)
  assert.match(gameCss, /--game-accent-deep:\s*#75878d/)
  assert.match(gameCss, /--game-text:\s*#d7d4cb/)
})
