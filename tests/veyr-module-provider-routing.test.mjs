import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(path, 'utf8')

test('openrouter-chat accepts a per-request owner-scoped Provider override', () => {
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(edge, /providerId\?: string/u)
  assert.match(edge, /requestedProviderId/u)
  assert.match(edge, /resolveProviderConfigById\(userId, requestedProviderId\)/u)
  assert.match(edge, /\.eq\('user_id', userId\)[\s\S]*\.eq\('id', providerId\)/u)
  assert.match(edge, /指定 Provider 不存在、已删除或不属于当前用户/u)
  assert.match(edge, /strictProviderRoute/u)
  assert.match(edge, /指定模型没有在指定 Provider 中启用/u)
  assert.match(edge, /code: 'MODEL_ROUTING_ERROR'/u)
  assert.match(edge, /runtimeProvider\.enabledModelIds\.includes\(explicitModelId\)/u)
})

test('module-specific model selectors can see all enabled Providers without changing normal chat scope', () => {
  const hook = read('src/hooks/useEnabledModels.ts')
  const novel = read('src/pages/NovelPage.tsx')
  const adult = read('src/pages/AdultPlaygroundPage.tsx')
  assert.match(hook, /allEnabledModelRecords/u)
  assert.match(hook, /setAllEnabledModelRecords\(rows\)/u)
  assert.match(novel, /allEnabledModelRecords/u)
  assert.match(novel, /explicit_provider_id/u)
  assert.match(adult, /allEnabledModelRecords/u)
  assert.match(adult, /providerId: providerId \|\| undefined/u)
  assert.match(adult, /providerId: providerId \|\| null/u)
  assert.match(novel, /effectiveExplicitProviderId = bookExplicitRouteOverride\.providerId/u)
  assert.doesNotMatch(novel, /effectiveExplicitProviderId[\s\S]{0,180}enabledModelRecords/u)
})
