// Load every actual Edge entrypoint without starting a server or accessing
// production services. Keep the unauthenticated request check for the small set
// whose 401 contract is intentionally part of this smoke test.
const fixtures = {
  HAMSTER_OWNER_USER_ID: '11111111-1111-4111-8111-111111111111',
  AAB_USER_ID: '22222222-2222-4222-8222-222222222222',
  SUPABASE_URL: 'https://edge-smoke.invalid',
  SUPABASE_ANON_KEY: 'local-smoke-anon',
  SUPABASE_SECRET_KEYS: JSON.stringify({ edge_functions_20260715: 'sb_secret_local_smoke' }),
}
for (const [name, value] of Object.entries(fixtures)) Deno.env.set(name, value)

let handler
Object.defineProperty(Deno, 'serve', { value: (callback) => { handler = callback } })
globalThis.fetch = () => { throw new Error('Unauthenticated smoke must not use the network') }

const functionRoot = new URL('../supabase/functions/', import.meta.url)
const functionNames = []
for await (const entry of Deno.readDir(functionRoot)) {
  if (!entry.isDirectory || entry.name.startsWith('_')) continue
  functionNames.push(entry.name)
}
functionNames.sort()

const handlers = new Map()
for (const name of functionNames) {
  handler = undefined
  await import(new URL(`../supabase/functions/${name}/index.ts`, import.meta.url).href)
  if (typeof handler !== 'function') throw new Error(`${name}: no handler registered`)
  handlers.set(name, handler)
  console.log(`${name}: imported successfully`)
}

const authSmokeFunctions = [
  'conversation-dispatch',
  'conversation-task-cancel',
  'runtime-control',
  'tts-generate',
  'device-sync',
  'health-sync',
  'hamster-reading-mcp',
]

for (const name of authSmokeFunctions) {
  const requestHandler = handlers.get(name)
  if (typeof requestHandler !== 'function') throw new Error(`${name}: handler missing after import`)
  const response = await requestHandler(new Request(`https://edge-smoke.invalid/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  }))
  if (response.status !== 401) throw new Error(`${name}: expected 401, got ${response.status}`)
  console.log(`${name}: unauthenticated request rejected`)
}
