import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('manual Memory creation can target confirmed or pending without changing canonical status semantics', () => {
  const storage = read('src/storage/supabaseSync.ts')
  const page = read('src/pages/MemoryVaultPage.tsx')
  assert.match(storage, /createMemory = async \(content: string, status: 'confirmed' \| 'pending' = 'confirmed'\)/u)
  assert.match(storage, /status,/u)
  assert.match(page, /保存为已确认/u)
  assert.match(page, /加入候选/u)
  assert.match(page, /handleCreate\('pending'\)/u)
})

test('pending assistants stay visibly alive and TTS is per-message on demand', () => {
  const page = read('src/pages/ChatPage.tsx')
  const tts = read('src/hooks/useTtsPlayback.ts')
  assert.match(page, /message\.role === 'assistant' && message\.pending[\s\S]*?message-streaming-indicator/u)
  assert.match(page, /message\.content\.trim\(\) \? '正在继续生成…' : '正在生成…'/u)
  assert.doesNotMatch(page, /message\.role === 'assistant'[\s\S]*?message\.pending[\s\S]*?!message\.content\.trim\(\)[\s\S]*?return null/u)
  assert.doesNotMatch(page, /message-tts-estimate/u)
  assert.match(page, /朗读本条/u)
  assert.match(tts, /ttsCacheRef\.current\.clear\(\)/u)
  assert.match(tts, /errorBody\?\.error/u)
  assert.match(tts, /ttsErrors/u)
})

test('retired surfaces and Settings panels no longer read eagerly', () => {
  const home = read('src/pages/HomePage.tsx')
  const settings = read('src/pages/SettingsPage.tsx')
  assert.doesNotMatch(home, /SyzygyFeedEntryCard/u)
  assert.match(settings, /if \(!autoLetterSectionExpanded\)/u)
  assert.match(settings, /if \(\(!syzygySectionExpanded && !letterSectionExpanded\)/u)
  assert.match(settings, /if \(\(!modelSectionExpanded && !functionModelSectionExpanded\) \|\| !user\)/u)
  assert.match(settings, /const needsImageSettings = functionModelSectionExpanded \|\| generationSectionExpanded/u)
  const imageLoad = settings.slice(settings.indexOf('  useEffect(() => {\n    if (!needsImageSettings'), settings.indexOf('  // The compact image editor'))
  assert.match(imageLoad, /if \(!needsImageSettings \|\| !imageSettingsUserId\) \{\s*setImageSettingsLoaded\(false\)\s*return/u)
  assert.match(imageLoad, /fetchImageGenerationSettings\(imageSettingsUserId, \{ force: true \}\)/u)
  assert.match(settings, /\.upsert\(\{[\s\S]*?user_id: user\.id/u)
})

test('Prompt Library mobile layout and PWA shell use Veyr dark geometry', () => {
  const css = read('src/pages/PromptLibraryPage.css')
  const manifest = read('public/manifest.webmanifest')
  const html = read('index.html')
  assert.match(css, /\.prompt-library-page\{[^}]*width:100%[^}]*min-width:0[^}]*overflow-x:hidden/u)
  assert.match(css, /@media\(max-width:760px\)[\s\S]*?\.prompt-library-header\{grid-template-columns:1fr\}/u)
  assert.match(manifest, /"theme_color": "#191822"/u)
  assert.match(manifest, /"background_color": "#191822"/u)
  assert.match(html, /name="theme-color" content="#191822"/u)
})

test('Home settings persist image references without duplicating inline DataURLs', () => {
  const storage = read('src/storage/homeLayout.ts')
  const home = read('src/pages/HomePage.tsx')
  assert.match(storage, /homeBackgroundImageDataUrl: undefined/u)
  assert.match(storage, /stripInlineIconMap/u)
  assert.match(storage, /stripInlineWidgetImage/u)
  assert.match(home, /\[iconId\]: \{ type: "image", imageKey: key \}/u)
  assert.match(home, /setAppIconImageUrls/u)
})

test('Prompt publishing keeps future inactive history bounded without sweeping existing history immediately', () => {
  const migration = read('supabase/migrations/20261129235500_veyr_prompt_retention.sql')
  const release = read('scripts/veyr-remote-release.sh')
  assert.match(migration, /current_setting\('veyr\.prompt_retention_prune', true\) = 'on'/u)
  assert.match(migration, /where user_id = v_owner_id[\s\S]*?and name = v_name[\s\S]*?and not active[\s\S]*?order by version desc[\s\S]*?offset 4/u)
  assert.doesNotMatch(migration, /^delete from public\.prompt_templates/mu)
  assert.match(release, /20261129235500_veyr_prompt_retention\.sql/u)
})


test('Wiki local visuals reuse the shared image library and relationship colors are authoritative', () => {
  const wiki = read('src/pages/WikiPage.tsx')
  const storage = read('src/storage/chatAssets.ts')
  const sync = read('src/storage/supabaseSync.ts')
  assert.match(wiki, /uploadImageLibraryAsset/u)
  assert.match(wiki, /本地图片/u)
  assert.match(wiki, /从已有标签选择/u)
  assert.match(wiki, /未设置/u)
  assert.match(wiki, /setWikiRelationshipColor\(savedEntryId, relationshipColor\)/u)
  assert.match(storage, /uploadImageLibraryAsset/u)
  assert.match(storage, /\.eq\('content_hash', contentHash\)/u)
  assert.match(storage, /return existing/u)
  assert.match(sync, /veyr_wiki_relationship_weights/u)
  assert.match(sync, /red_votes: color === '红' \? 1 : 0/u)
  const relationshipSetterStart = sync.indexOf('export const setWikiRelationshipColor')
  const relationshipSetterEnd = sync.indexOf('export const deleteWikiEntry', relationshipSetterStart)
  const relationshipSetter = sync.slice(relationshipSetterStart, relationshipSetterEnd)
  assert.ok(relationshipSetterStart >= 0 && relationshipSetterEnd > relationshipSetterStart)
  assert.doesNotMatch(relationshipSetter, /as any/u)
})

test('Image Library accepts local images without creating duplicate bytes', () => {
  const page = read('src/pages/ImageLibraryPage.tsx')
  const storage = read('src/storage/chatAssets.ts')
  assert.match(page, /＋ 本地图片/u)
  assert.match(page, /uploadImageLibraryAsset\(file\)/u)
  assert.match(storage, /sessionId: string \| null/u)
  assert.match(storage, /const storageScope = sessionId \?\? 'library'/u)
})

test('Wiki and RP legacy pink surfaces are hard-overridden by the Veyr skin', () => {
  const skin = read('src/styles/veyrSkin.css')
  assert.match(skin, /\/\* Wiki hard guard \*\//u)
  assert.match(skin, /\.wiki-page::before \{ background: none !important; \}/u)
  assert.match(skin, /\/\* RP hard guard/u)
  assert.match(skin, /\.rp-rooms-header,/u)
  assert.match(skin, /\.rp-create-card,/u)
  assert.match(skin, /\.rp-list-card,/u)
})

test('Settings reuses short-lived provider/model catalog caches across route remounts', () => {
  const settings = read('src/pages/SettingsPage.tsx')
  assert.match(settings, /SETTINGS_CACHE_TTL_MS = 5 \* 60 \* 1000/u)
  assert.match(settings, /settingsProviderCache/u)
  assert.match(settings, /settingsModelCatalogCache/u)
  assert.match(settings, /isFreshSettingsCache/u)
  assert.match(settings, /invalidateSettingsProviderCache/u)
})
