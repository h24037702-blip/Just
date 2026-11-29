import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Memory Vault can manually create a tentative pending candidate without changing confirmed creation', () => {
  const storage = read('src/storage/supabaseSync.ts')
  const page = read('src/pages/MemoryVaultPage.tsx')
  assert.match(storage, /createMemory = async \(content: string, status: MemoryStatus = 'confirmed'\)/u)
  assert.match(storage, /source: 'user_created',[\s\S]*?status,/u)
  assert.match(page, /createMemory\(trimmed, 'pending'\)/u)
  assert.match(page, /pending\.length >= 50/u)
  assert.match(page, /加入待确认/u)
})

test('empty pending assistant shells stay hidden and TTS is opt-in per message', () => {
  const page = read('src/pages/ChatPage.tsx')
  const hook = read('src/hooks/useTtsPlayback.ts')
  assert.match(page, /const hasAssistantDisplay =/u)
  assert.match(page, /if \(!hasAssistantDisplay\) return null/u)
  assert.match(page, /朗读本条/u)
  assert.doesNotMatch(page, /message-tts-estimate/u)
  assert.doesNotMatch(page, /estimateTtsCredits/u)
  assert.match(hook, /const \[ttsErrors, setTtsErrors\]/u)
  assert.match(hook, /const payload = await response\.json\(\)/u)
  assert.match(hook, /ttsCacheRef\.current\.delete\(cachedKey\)/u)
})

test('Settings only loads retired and provider-heavy data when its panel is opened', () => {
  const settings = read('src/pages/SettingsPage.tsx')
  assert.match(settings, /if \(!autoLetterSectionExpanded\) \{[\s\S]*?setAutoLetterLoading\(false\)[\s\S]*?return/u)
  assert.doesNotMatch(settings, /const ensureAutoLetterConfig/u)
  assert.match(settings, /\.from\('auto_letter_config'\)[\s\S]*?\.upsert\(/u)
  assert.match(settings, /if \(!syzygySectionExpanded && !letterSectionExpanded\)/u)
  assert.match(settings, /if \(!user \|\| !modelSectionExpanded\)/u)
  assert.match(settings, /if \(!modelSectionExpanded \|\| !user \|\| !client/u)
})

test('optional Skill catalog reads metadata without fetching optional bodies every turn', () => {
  const dispatch = read('supabase/functions/conversation-dispatch/index.ts')
  assert.match(dispatch, /\.select\('name,description,version'\)/u)
  assert.match(dispatch, /\.in\('name', normalizedOptionalSkillNames\)/u)
  assert.match(dispatch, /if \(required && !row\.content\?\.trim\(\)\) return null/u)
  assert.match(dispatch, /OPTIONAL Skill bodies are available only through read_skill/u)
})

test('Provider model catalogs are lazy, cached and deduplicated', () => {
  const settings = read('src/pages/SettingsPage.tsx')
  assert.match(settings, /PROVIDER_MODEL_CATALOG_TTL_MS = 5 \* 60_000/u)
  assert.match(settings, /providerModelCatalogInFlight/u)
  assert.match(settings, /fetchProviderModelCatalog\(providerId\)/u)
  assert.match(settings, /fetchProviderModelCatalog\(activeProvider\.id, \{ force: true \}\)/u)
})

test('Home image persistence stores bytes in IndexedDB and drops redundant DataURL copies when a key exists', () => {
  const storage = read('src/storage/homeLayout.ts')
  assert.match(storage, /store\.put\(blob, key\)/u)
  assert.match(storage, /homeBackgroundImageDataUrl: state\.homeBackgroundImageKey[\s\S]*?\? undefined/u)
  assert.match(storage, /stripImageDataUrlFromIconConfigs/u)
  assert.match(storage, /stripImageDataUrlFromWidgets/u)
  assert.match(storage, /if \(isImageDataUrl\(result\)\)[\s\S]*?store\.put\(migratedBlob, key\)/u)
})

test('retired Feed does not mount a data-reading card on Home Page 3', () => {
  const home = read('src/pages/HomePage.tsx')
  assert.doesNotMatch(home, /import SyzygyFeedEntryCard/u)
  assert.doesNotMatch(home, /<SyzygyFeedEntryCard/u)
})

test('Prompt Library mobile layout owns the full viewport width', () => {
  const css = read('src/pages/PromptLibraryPage.css')
  assert.match(css, /@media \(max-width: 760px\)[\s\S]*?\.prompt-library-page \{[\s\S]*?width: 100%/u)
  assert.match(css, /\.prompt-library-header \{[\s\S]*?flex-direction: column/u)
  assert.match(css, /\.prompt-library-layout,[\s\S]*?min-width: 0/u)
})

test('PWA chrome uses the Veyr dark palette instead of the retired pink-white shell', () => {
  const manifest = read('public/manifest.webmanifest')
  const html = read('index.html')
  assert.match(manifest, /"theme_color": "#1d1c26"/u)
  assert.match(manifest, /"background_color": "#1d1c26"/u)
  assert.match(html, /<meta name="theme-color" content="#1d1c26" \/>/u)
  assert.doesNotMatch(manifest, /#fdf2f8|#f8fafc/u)
})

test('Prompt retention is a gated inactive-only exception to append-only history', () => {
  const sql = read('supabase/migrations/20261129235500_veyr_prompt_retention.sql')
  const release = read('scripts/veyr-remote-release.sh')
  assert.match(sql, /current_setting\('veyr\.prompt_retention', true\) = 'on'/u)
  assert.match(sql, /not old\.active/u)
  assert.match(sql, /where user_id = v_owner_id[\s\S]*?and name = v_name[\s\S]*?and not active[\s\S]*?offset 4/u)
  assert.match(sql, /where not active[\s\S]*?retention_rank > 4/u)
  assert.match(sql, /prompt_templates rows are append-only and cannot be deleted/u)
  assert.match(sql, /name not like 'machine_doc_%'/u)
  assert.match(sql, /name not like 'machine_job_%'/u)
  assert.match(release, /20261129235500_veyr_prompt_retention\.sql/u)
})
