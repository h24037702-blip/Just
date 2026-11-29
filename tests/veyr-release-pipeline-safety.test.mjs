import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('release workflows use date-independent Veyr migration matching', () => {
  const edge = read('.github/workflows/deploy-edge-functions.yml')
  const database = read('.github/workflows/sync-veyr-database.yml')

  assert.match(edge, /supabase\/migrations\/\*_veyr_\*\.sql/u)
  assert.match(database, /supabase\/migrations\/\*_veyr_\*\.sql/u)
  assert.doesNotMatch(edge, /2026112\(5\|6\|7\)|20261125\*|20261126\*|20261127\*/u)
  assert.doesNotMatch(database, /20261125\*|20261126\*|20261127\*/u)
})

test('database release is pinned to the triggering revision and does not race on release-script-only pushes', () => {
  const database = read('.github/workflows/sync-veyr-database.yml')

  assert.match(database, /ref:\s*\$\{\{ github\.sha \}\}/u)
  assert.doesNotMatch(database, /ref:\s*main/u)
  assert.doesNotMatch(database, /scripts\/veyr-remote-release\.sh/u)
  assert.doesNotMatch(database, /scripts\/veyr-batch02-remote-release\.sh/u)
})

test('Edge migration gate checks the whole push range', () => {
  const edge = read('.github/workflows/deploy-edge-functions.yml')

  assert.match(edge, /github\.event\.before/u)
  assert.match(edge, /git diff --name-only "\$BEFORE_SHA" "\$CURRENT_SHA"/u)
  assert.match(edge, /\[0-9\]\{14\}_veyr_/u)
})

test('PR validation checks every Edge entrypoint while production deploy reuses that result', () => {
  const workflow = read('.github/workflows/validate-main.yml')
  const edgeWorkflow = read('.github/workflows/deploy-edge-functions.yml')
  const checkAll = read('scripts/edge-check-all.sh')
  const smoke = read('scripts/edge-import-smoke.mjs')

  assert.match(workflow, /Check every Edge entrypoint without executing servers/u)
  assert.match(workflow, /bash scripts\/edge-check-all\.sh/u)
  assert.doesNotMatch(edgeWorkflow, /bash scripts\/edge-check-all\.sh/u)
  assert.match(edgeWorkflow, /PR validation already covered tests and Edge import checks/u)
  assert.match(checkAll, /find supabase\/functions/u)
  assert.match(checkAll, /deno@2\.5\.6 check/u)
  assert.match(smoke, /const authSmokeFunctions = \[/u)
  assert.doesNotMatch(smoke, /Deno\.readDir/u)
})

test('Embedding model normalization imports from the module that actually exports it', () => {
  const embedding = read('supabase/functions/_shared/embedding-provider.ts')

  assert.match(
    embedding,
    /import \{ getProviderApiRoot, normalizeModelIdForProvider \} from '\.\/provider-protocol\.ts'/u,
  )
  assert.doesNotMatch(
    embedding,
    /normalizeModelIdForProvider \} from '\.\/llm-provider\.ts'/u,
  )
})


test('chat responses expose the actual Provider transport and client persists it', () => {
  const edge = read('supabase/functions/openrouter-chat/index.ts')
  const app = read('src/App.tsx')
  const types = read('src/types.ts')

  assert.match(edge, /x-veyr-provider/u)
  assert.match(edge, /x-veyr-provider-protocol/u)
  assert.match(edge, /x-veyr-model/u)
  assert.match(app, /response\.headers\.get\('x-veyr-provider'\)/u)
  assert.match(app, /provider: actualProvider/u)
  assert.match(types, /protocol\?: string/u)
})


test('image provider reuses canonical model normalization and blocks unsafe result URLs', () => {
  const imageProvider = read('supabase/functions/_shared/image-provider.ts')
  const mcp = read('supabase/functions/hamster-mcp/index.ts')

  assert.match(imageProvider, /normalizeModelIdForProvider/u)
  assert.match(imageProvider, /parseSafeProviderBaseUrl/u)
  assert.match(imageProvider, /const modelId = normalizeModelIdForProvider\(runtime\.modelId, runtime\.providerName\)/u)
  assert.match(mcp, /Math\.min\(5, Math\.max\(0, Math\.trunc\(configuredMaxReferences\)\)\)/u)
})


test('user-facing reply metadata does not hardcode OpenRouter after routing through canonical Provider', () => {
  const app = read('src/App.tsx')
  const lounge = read('src/pages/LoungeRoomPage.tsx')
  const snacks = read('src/pages/SnacksPage.tsx')

  assert.doesNotMatch(app, /provider:\s*'openrouter'/u)
  assert.doesNotMatch(lounge, /provider:\s*'openrouter'/u)
  assert.doesNotMatch(snacks, /provider:\s*'openrouter'/u)
  assert.match(lounge, /x-veyr-provider/u)
  assert.match(snacks, /x-veyr-provider/u)
})
