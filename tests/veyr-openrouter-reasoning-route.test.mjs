import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { isOpenRouterApiUrl } from '../supabase/functions/_shared/provider-protocol.ts'
test('OpenRouter reasoning uses actual endpoint identity even for custom provider names', () => {
  assert.equal(isOpenRouterApiUrl('https://openrouter.ai/api/v1'), true)
  assert.equal(isOpenRouterApiUrl('https://openrouter.ai.example.com/api/v1'), false)
  const edge = readFileSync(new URL('../supabase/functions/openrouter-chat/index.ts', import.meta.url), 'utf8')
  assert.match(edge, /providerName === 'openrouter' \|\| isOpenRouterApiUrl\(provider.baseUrl\)/)
  assert.match(edge, /\.\.\.reasoningPayload, enabled: true, exclude: false,/)
  assert.match(edge, /isOpenAiFamily \? \{ summary: 'detailed' \}/)
  const settings = readFileSync(new URL('../src/pages/SettingsPage.tsx', import.meta.url), 'utf8')
  assert.match(settings, /setDraftChatReasoningEffort\(effort\)\s*if \(effort !== 'auto'\) setDraftChatReasoning\(true\)/)
})
