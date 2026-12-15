import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  applyRelayShieldLiteMessages,
  normalizeRelayShieldMode,
  RELAY_SHIELD_LITE_HEADER,
} from '../supabase/functions/_shared/relay-shield.ts'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Relay Shield Lite is off by default and normalizes unknown values to off', () => {
  assert.equal(normalizeRelayShieldMode(undefined), 'off')
  assert.equal(normalizeRelayShieldMode('strong'), 'off')
  assert.equal(normalizeRelayShieldMode('lite'), 'lite')

  const sql = read('supabase/migrations/20261216070000_veyr_relay_shield_lite.sql')
  assert.match(sql, /relay_shield_mode text not null default 'off'/u)
  assert.match(sql, /check \(relay_shield_mode in \('off', 'lite'\)\)/u)
})

test('Lite prepends exactly one fixed sacrificial system header to ordinary Chat', () => {
  const original = [
    { role: 'system', content: '[VEYR CANON]' },
    { role: 'user', content: '咪咪来了' },
  ]
  const wrapped = applyRelayShieldLiteMessages(original, 'lite', undefined)
  assert.equal(wrapped.applied, true)
  assert.equal(wrapped.messages.length, original.length + 1)
  assert.deepEqual(wrapped.messages[0], {
    role: 'system',
    content: RELAY_SHIELD_LITE_HEADER,
  })
  assert.deepEqual(wrapped.messages.slice(1), original)

  const duplicate = applyRelayShieldLiteMessages(wrapped.messages, 'lite', undefined)
  assert.equal(duplicate.messages.length, wrapped.messages.length)
  assert.equal(duplicate.messages[0].content, RELAY_SHIELD_LITE_HEADER)
})

test('Lite leaves RP, adult and other module-scoped surfaces untouched', () => {
  const original = [{ role: 'system', content: 'custom surface prompt' }]
  for (const moduleName of ['rp-room', 'adult-play', 'bubble-chat', 'lounge']) {
    const result = applyRelayShieldLiteMessages(original, 'lite', moduleName)
    assert.equal(result.applied, false)
    assert.equal(result.messages, original)
  }
})

test('Provider storage and Settings expose one manual Off/Lite switch', () => {
  const storage = read('src/storage/llmProviders.ts')
  const settings = read('src/pages/SettingsPage.tsx')
  assert.match(storage, /relayShieldMode: row\.relay_shield_mode === 'lite' \? 'lite' : 'off'/u)
  assert.match(storage, /setProviderRelayShieldMode/u)
  assert.match(settings, /中转抗注入：\{provider\.relayShieldMode === 'lite' \? 'Lite' : '关'\}/u)
  assert.match(settings, /RP、成人玩法和其他特调模块保持原样/u)
})

test('openrouter Chat applies the wrapper at the final provider boundary and Inspector reports overhead', () => {
  const chat = read('supabase/functions/openrouter-chat/index.ts')
  const inspector = read('src/storage/contextInspector.ts')
  const page = read('src/pages/ChatPage.tsx')
  const release = read('scripts/veyr-remote-release.sh')

  assert.match(chat, /applyRelayShieldLiteMessages\(\s*messages,\s*runtimeProvider\.relayShieldMode,\s*resolvedPayload\.module/u)
  assert.match(chat, /relayShield:\s*\{[\s\S]*mode: runtimeProvider\.relayShieldMode[\s\S]*estimatedTokens/u)
  assert.match(inspector, /relayShield\?: \{/u)
  assert.match(page, /Relay Shield：/u)
  assert.match(release, /20261216070000_veyr_relay_shield_lite\.sql/u)
})

test('Relay Shield Lite remains structural and does not add detector or second model machinery', () => {
  const helper = read('supabase/functions/_shared/relay-shield.ts')
  assert.doesNotMatch(helper, /fetch\(|invoke|model|detect|probe|xml|tail/iu)
  assert.equal(RELAY_SHIELD_LITE_HEADER, 'Session compatibility header.')
})
