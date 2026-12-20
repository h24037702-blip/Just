import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// Mingxu Wiki identity must remain turn-only so the stable prompt cache prefix stays byte-stable.
const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
const main = readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8')
const page = readFileSync(new URL('../src/pages/MingxuBridgePage.tsx', import.meta.url), 'utf8')
const edge = readFileSync(new URL('../supabase/functions/mingxu-bridge/index.ts', import.meta.url), 'utf8')
const config = readFileSync(new URL('../supabase/config.toml', import.meta.url), 'utf8')
const migration = readFileSync(new URL('../supabase/migrations/20261217043500_veyr_mingxu_dual_access.sql', import.meta.url), 'utf8')
const personMigration = readFileSync(new URL('../supabase/migrations/20261217062000_veyr_mingxu_wiki_person_context.sql', import.meta.url), 'utf8')
const wikiSocial = readFileSync(new URL('../src/storage/wikiSocialContext.ts', import.meta.url), 'utf8')
const openrouterChat = readFileSync(new URL('../supabase/functions/openrouter-chat/index.ts', import.meta.url), 'utf8')

assert.match(app, /path="\/mingxu-bridge" element={<MingxuBridgePage user={user} \/>}/)
assert.match(page, /普通消息全部可以读/)
assert.match(page, /不需要任何“给明绪”前缀/)
assert.match(page, /打开完整 Veyr/)
assert.doesNotMatch(page, /addRemoteMessage|createRemoteSession|deleteRemoteMessage|updateRemoteMessageContent/)
assert.match(edge, /body\.action !== 'read'/)
assert.match(config, /\[functions\.mingxu-bridge\][\s\S]*verify_jwt = false/)
assert.match(main, /normalizeLegacyMingxuUrlToFullApp/u)
assert.match(main, /url\.search = ''/u)
assert.doesNotMatch(main, /MingxuBridgeStandalone/u)
assert.doesNotMatch(page, /bridgeKey|sharedMode|token:/u)
assert.match(page, /请先登录完整 Veyr/u)
assert.match(page, /不需要额外钥匙或特殊链接/u)
assert.match(edge, /verifyOwnerOrMachine/u)
assert.doesNotMatch(edge, /BOOTSTRAP_TOKEN_HASH|token_hash|invalid_link/u)

assert.doesNotMatch(app, /MINGXU_RELATIONSHIP_CONTEXT|mingxuRelationship/)
assert.match(app, /resolveWikiPersonTurnContext\(content\)/)
assert.match(app, /turnContextMessages\.push\(\{[\s\S]*wikiPersonTurnContext/)
assert.match(wikiSocial, /WIKI_AUTO_TURN_CONTEXT_KEY = 'chat:auto-context'/)
assert.match(wikiSocial, /resolveWikiPersonTurnContext/)
assert.match(personMigration, /'明绪'/)
assert.match(personMigration, /'阿绪'/)
assert.match(personMigration, /'person:mingxu'/)
assert.match(personMigration, /'chat:auto-context'/)
assert.match(openrouterChat, /Only the stable[\s\S]*prefix participates in history reconstruction \/ upstream prompt caching/)

console.log('Mingxu access stays available without injecting relationship context into every Veyr turn.')

