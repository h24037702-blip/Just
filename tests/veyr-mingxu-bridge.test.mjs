import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// Mingxu Wiki identity must remain turn-only so the stable prompt cache prefix stays byte-stable.
const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
const page = readFileSync(new URL('../src/pages/MingxuBridgePage.tsx', import.meta.url), 'utf8')
const edge = readFileSync(new URL('../supabase/functions/mingxu-bridge/index.ts', import.meta.url), 'utf8')
const config = readFileSync(new URL('../supabase/config.toml', import.meta.url), 'utf8')
const migration = readFileSync(new URL('../supabase/migrations/20261217043500_veyr_mingxu_dual_access.sql', import.meta.url), 'utf8')
const personMigration = readFileSync(new URL('../supabase/migrations/20261217062000_veyr_mingxu_wiki_person_context.sql', import.meta.url), 'utf8')
const wikiSocial = readFileSync(new URL('../src/storage/wikiSocialContext.ts', import.meta.url), 'utf8')
const openrouterChat = readFileSync(new URL('../supabase/functions/openrouter-chat/index.ts', import.meta.url), 'utf8')

assert.match(app, /path="\/mingxu-bridge" element={<MingxuBridgePage user={user} \/>}/)
assert.doesNotMatch(app, /path="\/mingxu-bridge"[\s\S]{0,120}<RequireAuth/)
assert.match(page, /普通消息全部可以读/)
assert.match(page, /不需要任何“给明绪”前缀/)
assert.match(page, /打开完整 Veyr/)
assert.match(page, /action: 'read'/)
assert.doesNotMatch(page, /addRemoteMessage|createRemoteSession|deleteRemoteMessage|updateRemoteMessageContent/)
assert.match(edge, /veyr_mingxu_bridge_tokens/)
assert.match(edge, /BOOTSTRAP_TOKEN_HASH/)
assert.match(edge, /body\.action !== 'read'/)
assert.match(config, /\[functions\.mingxu-bridge\][\s\S]*verify_jwt = false/)
assert.match(migration, /enable row level security/)
assert.match(migration, /revoke all .* from anon/)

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


assert.match(page, /【维尔→阿绪\\s*\[·•\]\?\\s*指令】/)
assert.match(page, /维尔给阿绪 · 指令/)
