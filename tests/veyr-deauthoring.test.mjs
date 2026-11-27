import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(path, 'utf8')

test('Veyr is the active product identity while upstream MIT attribution remains intact', () => {
  const pkg = JSON.parse(read('package.json'))
  const lock = JSON.parse(read('package-lock.json'))
  const privacy = read('public/privacy.html')
  const readme = read('README.md')
  const license = read('LICENSE')

  assert.equal(pkg.name, 'veyr')
  assert.equal(lock.name, 'veyr')
  assert.equal(lock.packages[''].name, 'veyr')
  assert.match(privacy, /<title>Veyr 隐私说明<\/title>/u)
  assert.doesNotMatch(privacy, /Hamster Nest|仓鼠小窝/u)
  assert.match(readme, /^# Veyr$/mu)
  assert.doesNotMatch(readme, /^# .*Hamster Nest$/mu)
  assert.match(license, /Copyright \(c\) 2025-2026 chuan-101 \(串串\)/u)
  assert.equal(existsSync('CITATION.cff'), false)
})

test('new UI/storage routes use Veyr names with explicit legacy compatibility aliases', () => {
  const app = read('src/App.tsx')
  const home = read('src/storage/homeLayout.ts')
  const homePage = read('src/pages/HomePage.tsx')
  const prompts = read('src/constants/aiOverlays.ts')

  assert.match(app, /path="\/console"/u)
  assert.match(app, /path="\/hamster-console"/u)
  assert.match(app, /veyr\.app\.display-mode\.v1/u)
  assert.match(app, /LEGACY_APP_DISPLAY_MODE_STORAGE_KEY/u)
  assert.match(home, /veyr\.home\.settings\.v2/u)
  assert.match(home, /veyr\.home\.assets\.fallback\.v1/u)
  assert.match(home, /LEGACY_HOME_SETTINGS_STORAGE_KEYS/u)
  assert.match(home, /iconOrder: \['search', 'prompts', 'memo', 'wiki', 'novels', 'council', 'console', 'export'\]/u)
  assert.match(homePage, /id: "console"[\s\S]*?route: "\/console"/u)
  assert.match(homePage, /id: "wallet"[\s\S]*?route: "\/wallet"/u)
  assert.doesNotMatch(homePage, /id: "hamster-wallet"/u)
  assert.doesNotMatch(homePage, /id: "hamster-console"/u)
  assert.match(prompts, /你是 Veyr/u)
  assert.doesNotMatch(prompts, /住在仓鼠小窝里的仓鼠伙伴/u)
})

test('active visible chrome no longer emits upstream product or persona branding', () => {
  const activeFiles = [
    'src/pages/SettingsPage.tsx',
    'src/pages/MemoryVaultPage.tsx',
    'src/pages/CheckinPage.tsx',
    'src/pages/ArchivePage.tsx',
    'src/pages/StashPage.tsx',
    'src/pages/AuthPage.tsx',
    'src/pages/WalletPage.tsx',
    'src/pages/ForumPage.tsx',
    'src/pages/LoungePage.tsx',
    'src/pages/AgentFeedPage.tsx',
    'src/pages/TravelPage.tsx',
    'src/pages/TravelTripPage.tsx',
    'src/pages/SnacksPage.tsx',
    'src/pages/SyzygyFeedPage.tsx',
    'src/components/SyzygyFeedEntryCard.tsx',
    'src/game/ui/GameTopBar.tsx',
    'src/game/ui/GameBubbleInputBar.tsx',
    'src/game/ui/BubbleChatHistoryModal.tsx',
    'supabase/functions/conversation-dispatch/index.ts',
    'supabase/functions/push-dispatch/preview.ts',
    'supabase/functions/wechat-reply/index.ts',
  ]
  const combined = activeFiles.map(read).join('\n')
  assert.doesNotMatch(combined, /Hamster Nest|仓鼠小窝|仓鼠客厅|小窝论坛|HAMSTER WALLET|Hamster Stash/u)
  assert.doesNotMatch(combined, />Syzygy<|>串串<|Syzygy · 陪伴回复了你/u)
})
