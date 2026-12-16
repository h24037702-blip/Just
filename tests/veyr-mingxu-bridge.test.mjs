import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
const page = readFileSync(new URL('../src/pages/MingxuBridgePage.tsx', import.meta.url), 'utf8')

assert.match(app, /MingxuBridgePage/)
assert.match(app, /path="\/mingxu-bridge"/)
assert.match(page, /fetchRemoteSessions/)
assert.match(page, /fetchRemoteMessagesPage/)
assert.match(page, /READ-ONLY BRIDGE/)
assert.match(page, /给明绪/)
assert.doesNotMatch(page, /addRemoteMessage|createRemoteSession|deleteRemoteMessage|updateRemoteMessageContent/)

console.log('Mingxu bridge route and read-only data flow verified.')
