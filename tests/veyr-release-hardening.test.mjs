import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(path, 'utf8')

const providerSecurity = await import('../supabase/functions/_shared/provider-security.ts')

test('provider secrets cannot be redirected to arbitrary hosts', () => {
  assert.equal(providerSecurity.isAllowedProviderSecretName('OPENAI_API_KEY'), true)
  assert.equal(providerSecurity.isAllowedProviderSecretName('DATABASE_URL'), false)
  assert.equal(providerSecurity.isAllowedProviderSecretName('VEYR_PROVIDER_MY_PROXY_API_KEY'), true)
  assert.equal(
    providerSecurity.assertProviderCredentialBinding('https://api.openai.com/v1', 'OPENAI_API_KEY'),
    'https://api.openai.com/v1',
  )
  assert.throws(
    () => providerSecurity.assertProviderCredentialBinding('https://evil.example/v1', 'OPENAI_API_KEY'),
    /官方 Provider 域名/,
  )
  assert.throws(
    () => providerSecurity.assertProviderCredentialBinding('http://127.0.0.1:8000/v1', 'VEYR_PROVIDER_LOCAL_API_KEY'),
    /HTTPS|内网/,
  )
  assert.equal(
    providerSecurity.assertProviderCredentialBinding('https://proxy.example/v1', 'VEYR_PROVIDER_PROXY_API_KEY'),
    'https://proxy.example/v1',
  )
})

test('canonical provider state changes are atomic and unique', () => {
  const sql = read('supabase/migrations/20261125107900_veyr_release_hardening.sql')
  assert.match(sql, /uq_llm_providers_one_active_per_user/i)
  assert.match(sql, /uq_enabled_models_one_default_per_provider/i)
  assert.match(sql, /function public\.veyr_create_provider/i)
  assert.match(sql, /function public\.veyr_set_active_provider/i)
  assert.match(sql, /function public\.veyr_set_default_model/i)
  assert.match(sql, /function public\.veyr_delete_provider/i)
  assert.match(sql, /pg_advisory_xact_lock/i)
})

test('provider runtime does not silently fall back when canonical config exists', () => {
  const chat = read('supabase/functions/openrouter-chat/index.ts')
  const models = read('supabase/functions/openrouter-models/index.ts')
  assert.match(chat, /PROVIDER_CONFIGURATION_ERROR/)
  assert.match(chat, /已配置 Provider，但当前没有 active Provider/)
  assert.match(models, /hasCanonicalProviders/)
  assert.match(models, /已配置 Provider，但当前没有 active Provider/)
})

test('chat rebuilds the selected branch even when summarization is disabled', () => {
  const chat = read('supabase/functions/openrouter-chat/index.ts')
  const fullHistoryIndex = chat.indexOf('const fullHistory =')
  const disabledIndex = chat.indexOf('if (!compressionEnabled)', fullHistoryIndex)
  assert.ok(fullHistoryIndex >= 0)
  assert.ok(disabledIndex > fullHistoryIndex)
  assert.match(chat.slice(disabledIndex, disabledIndex + 520), /messages: fullRuntimeMessages/)
  assert.match(chat, /contextLengthByModel/)
  assert.match(chat, /configuredContextLength/)
})

test('RP, council and outbound RLS are owner scoped in the final hardening migration', () => {
  const sql = read('supabase/migrations/20261125107900_veyr_release_hardening.sql')
  assert.match(sql, /agent_council_own[\s\S]*user_id = \(select auth\.uid\(\)\)/i)
  assert.match(sql, /outbound_messages_select_own[\s\S]*user_id = \(select auth\.uid\(\)\)/i)
  assert.match(sql, /rp_sessions_select_own[\s\S]*user_id = \(select auth\.uid\(\)\)/i)
  assert.match(sql, /rp_messages_insert_own[\s\S]*exists\(select 1 from public\.rp_sessions/i)
  assert.match(sql, /rp_npc_cards_insert_own[\s\S]*exists\(select 1 from public\.rp_sessions/i)
})

test('database callbacks use deployment-owned Vault URL instead of original project URL', () => {
  const sql = read('supabase/migrations/20261125107900_veyr_release_hardening.sql')
  assert.match(sql, /veyr_functions_base_url/)
  assert.match(sql, /\/functions\/v1\/push-dispatch/)
  assert.match(sql, /\/functions\/v1\/conversation-dispatch/)
  assert.doesNotMatch(sql, /crfhiumxzmaszkapanrb/)
})

test('Cloudflare root deployment and service worker paths are scope aware', () => {
  const vite = read('vite.config.ts')
  const sw = read('public/sw.js')
  assert.match(vite, /return '\/'/)
  assert.match(vite, /VITE_BASE_PATH/)
  assert.doesNotMatch(vite, /GITHUB_REPOSITORY/)
  assert.doesNotMatch(vite, /\/Hamster-Nest\//)
  assert.match(sw, /self\.registration\.scope/)
  assert.match(sw, /veyr-app-shell-v19/)
  assert.doesNotMatch(sw, /const LETTERS_PATH = '\/#\/letters'/)
})

test('Supabase tooling and cron require this deployment configuration', () => {
  const typesScript = read('scripts/supabase-types.mjs')
  const cron = read('.github/workflows/signal-bus-cron.yml')
  const config = read('supabase/config.toml')
  assert.match(typesScript, /SUPABASE_PROJECT_REF/)
  assert.doesNotMatch(typesScript, /crfhiumxzmaszkapanrb/)
  assert.match(cron, /VITE_SUPABASE_URL/)
  assert.doesNotMatch(cron, /crfhiumxzmaszkapanrb/)
  assert.match(config, /project_id = "veyr"/)
})

test('library parser is ranged/resumable and duplicate workers cannot regress cursor', () => {
  const parser = read('supabase/functions/veyr-library-parse/index.ts')
  const storage = read('supabase/functions/_shared/library_storage.ts')
  const bridge = read('cloudflare/library-worker/worker.js')
  assert.match(parser, /readLibraryObjectRange/)
  // OCR may read a bounded upstream error body for diagnostics. The source document
  // itself must still be consumed through ranged reads rather than whole-file text().
  assert.doesNotMatch(parser, /readLibraryObject\([^)]*\)[\s\S]{0,160}\.text\(\)/)
  assert.match(parser, /body\.slice\(0, 500\)/)
  assert.match(parser, /next_byte_offset/)
  assert.match(parser, /\.eq\('updated_at', claimUpdatedAt\)/)
  assert.match(parser, /status: 'stale'/)
  assert.match(storage, /Range: range/)
  assert.match(bridge, /request\.headers\.get\('range'\)/)
})

test('canonical providers cannot resurrect legacy models outside enabled_models', async () => {
  const llm = await import('../supabase/functions/_shared/llm-provider.ts')
  const provider = {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'openai',
    displayName: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    secretName: 'OPENAI_API_KEY',
    apiKey: 'test',
    defaultModelId: null,
    enabledModelIds: [],
    source: 'database',
  }
  assert.equal(llm.chooseProviderModel(provider, 'gpt-4o'), null)
  provider.enabledModelIds = ['gpt-5.6']
  provider.defaultModelId = 'gpt-5.6'
  assert.equal(llm.chooseProviderModel(provider, 'gpt-4o'), 'gpt-5.6')
})

test('credential-bearing provider fetches reject redirects', () => {
  const shared = read('supabase/functions/_shared/llm-provider.ts')
  const chat = read('supabase/functions/openrouter-chat/index.ts')
  const models = read('supabase/functions/openrouter-models/index.ts')
  const imageProvider = read('supabase/functions/_shared/image-provider.ts')
  assert.match(shared, /redirect:\s*'error'/)
  assert.match(chat, /redirect:\s*'error'/)
  assert.match(models, /redirect:\s*'error'/)
  assert.match(imageProvider, /redirect:\s*'error'/)
})

test('fresh-install schema contains the complete Veyr release tail', () => {
  const schema = read('supabase/schema.sql')
  assert.match(schema, /VEYR RELEASE TAIL \(2026-11-25\)/)
  for (const token of [
    'veyr_embedding_profiles',
    'veyr_library_files',
    'veyr_parse_jobs',
    'veyr_branch_compression_cache',
    'veyr_voss_advice',
    'veyr_chat_assets',
    'veyr_image_settings',
    'veyr_create_provider',
  ]) assert.match(schema, new RegExp(token, 'i'))
  assert.match(schema, /rp_messages_insert_own/)
  assert.match(schema, /veyr_functions_base_url/)
})

test('mail bridge fails closed when deployment variables are absent and never follows redirects', () => {
  const worker = read('cloudflare/mail-worker/worker.js')
  assert.match(worker, /MAIL_INGEST_URL \/ MAIL_INGEST_SECRET is not configured/)
  assert.match(worker, /protocol !== 'https:'/)
  assert.match(worker, /redirect:\s*'error'/)
})

test('owner-only Edge endpoints and MCP reject unrelated authenticated accounts', () => {
  const auth = read('supabase/functions/_shared/auth.ts')
  const mcp = read('supabase/functions/_shared/mcp_common.ts')
  const owner = read('supabase/functions/_shared/owner.ts')
  assert.match(auth, /verifyOwnerOrMachine/)
  assert.match(auth, /getVerifiedUserJwtId/)
  assert.match(mcp, /getVerifiedUserJwtId/)
  assert.match(mcp, /timingSafeEqual\(verifiedUserId, USER_ID\)/)
  for (const file of [
    'supabase/functions/letter-check/index.ts',
    'supabase/functions/letter-generate/index.ts',
    'supabase/functions/wechat-reply/index.ts',
    'supabase/functions/tts-generate/index.ts',
  ]) {
    assert.match(read(file), /verifyOwnerOrMachine\(req, USER_ID\)/)
  }
  assert.match(read('supabase/functions/letter-generate/index.ts'), /user_id does not match configured owner/)
  assert.match(owner, /VEYR_OWNER_USER_ID/)
  assert.match(owner, /HAMSTER_OWNER_USER_ID/)
})

test('library bridge credentials fail closed on invalid URL and redirects', () => {
  const storage = read('supabase/functions/_shared/library_storage.ts')
  assert.match(storage, /parsed\.protocol !== 'https:'/)
  assert.match(storage, /parsed\.username \|\| parsed\.password/)
  assert.match(storage, /redirect:\s*'error'/)
})

test('credential-bearing TTS and third-party MCP calls reject redirects', () => {
  const tts = read('supabase/functions/tts-generate/index.ts')
  const life = read('supabase/functions/hamster-life-mcp/index.ts')
  const letterCheck = read('supabase/functions/letter-check/index.ts')
  assert.match(tts, /encodeURIComponent\(voiceId\)/)
  assert.match(tts, /redirect:\s*'error'/)
  assert.match(life, /redirect:\s*'error'/)
  assert.match(letterCheck, /redirect:\s*'error'/)
})

test('legacy fixed-owner RLS and wallet RPCs are overridden by auth.uid hardening', () => {
  const sql = read('supabase/migrations/20261125108000_veyr_owner_policy_hardening.sql')
  for (const table of [
    'checkin_logs', 'current_context_snapshot', 'daily_status_digest', 'ideas',
    'print_capsules', 'quests', 'scheduled_wakeup', 'todo_categories', 'todos',
    'wallet_transactions', 'wechat_messages', 'weekly_digest',
  ]) assert.match(sql, new RegExp(table, 'i'))
  assert.doesNotMatch(sql, /11111111-1111-1111-1111-111111111111/)
  assert.match(sql, /coalesce\(auth\.uid\(\), p_user_id\)/i)
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.complete_quest[\s\S]*FROM PUBLIC, anon/i)
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.exchange_points_to_coins[\s\S]*FROM PUBLIC, anon/i)
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.spend_coins[\s\S]*FROM PUBLIC, anon/i)
  const schema = read('supabase/schema.sql')
  assert.match(schema, /VEYR RELEASE TAIL · owner policy hardening/)
})
