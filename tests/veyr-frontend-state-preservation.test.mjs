import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const client = readFileSync(new URL('../src/supabase/client.ts', import.meta.url), 'utf8')
const workflow = readFileSync(new URL('../.github/workflows/deploy-frontend.yml', import.meta.url), 'utf8')
const hook = readFileSync(new URL('../src/hooks/useEnabledModels.ts', import.meta.url), 'utf8')
const settings = readFileSync(new URL('../src/pages/SettingsPage.tsx', import.meta.url), 'utf8')
const stash = readFileSync(new URL('../src/pages/StashPage.tsx', import.meta.url), 'utf8')
const home = readFileSync(new URL('../src/pages/HomePage.tsx', import.meta.url), 'utf8')

test('Supabase frontend URL is normalized to the project root before client construction', () => {
  assert.match(client, /const normalizeSupabaseProjectUrl/)
  assert.match(client, /return url\.origin/)
  assert.match(workflow, /normalized_url=.*\.origin/)
  assert.match(workflow, /VITE_SUPABASE_URL=\$normalized_url/)
})

test('remote read failures preserve the last known model and library UI state', () => {
  const hookCatch = hook.slice(hook.indexOf("console.warn('读取已启用模型失败"))
  assert.doesNotMatch(hookCatch.slice(0, 260), /setEnabledModelIds\(\[\]\)|setDefaultModelId\(null\)/)
  assert.doesNotMatch(settings, /读取已启用模型失败[\s\S]{0,220}setDraftEnabledModels\(\[\]\)/)
  assert.doesNotMatch(stash, /资料库状态暂不可用[\s\S]{0,160}setLibraryFiles\(\[\]\)/)
})

test('home keeps the last successful checkin summary when remote loading fails', () => {
  assert.match(home, /veyr\.checkin-summary\./)
  assert.match(home, /localStorage\.setItem\(checkinCacheKey/)
  assert.match(home, /setCheckinTotal\(cached\.total\)/)
})
