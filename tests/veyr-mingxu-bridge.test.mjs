import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
const page = readFileSync(new URL('../src/pages/MingxuBridgePage.tsx', import.meta.url), 'utf8')
const edge = readFileSync(new URL('../supabase/functions/mingxu-bridge/index.ts', import.meta.url), 'utf8')
const config = readFileSync(new URL('../supabase/config.toml', import.meta.url), 'utf8')
const migration = readFileSync(new URL('../supabase/migrations/20261217034000_veyr_mingxu_readonly_link.sql', import.meta.url), 'utf8')

assert.match(app, /path="\/mingxu-bridge"/)
assert.match(app, /element={<MingxuBridgePage user={user} \/>}/)
assert.match(app, /path="\\/mingxu-bridge"\\s*\\n\\s*element=\{<MingxuBridgePage user=\{user\} \\/>\}/)
assert.match(page, /fetchRemoteSessions/)
assert.match(page, /fetchRemoteMessagesPage/)
assert.match(page, /生成明绪只读链接/)
assert.match(page, /action: 'read'/)
assert.doesNotMatch(page, /addRemoteMessage|createRemoteSession|deleteRemoteMessage|updateRemoteMessageContent/)
assert.match(edge, /veyr_mingxu_bridge_tokens/)
assert.match(edge, /getVerifiedUserJwtId/)
assert.match(edge, /action === 'read'/)
assert.match(config, /\[functions\.mingxu-bridge\][\s\S]*verify_jwt = false/)
assert.match(migration, /enable row level security/)
assert.match(migration, /revoke all .* from anon/)

console.log('Mingxu bridge supports a revocable password-free read-only link.')
