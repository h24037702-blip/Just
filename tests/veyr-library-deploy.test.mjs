import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const workflow = readFileSync(new URL('../.github/workflows/deploy-library-worker.yml', import.meta.url), 'utf8')
const smoke = readFileSync(new URL('../scripts/veyr-library-r2-smoke.mjs', import.meta.url), 'utf8')
const wrangler = readFileSync(new URL('../cloudflare/library-worker/wrangler.jsonc', import.meta.url), 'utf8')

test('library worker deployment is manual until Cloudflare secrets are configured', () => {
  assert.match(workflow, /workflow_dispatch:/)
  assert.doesNotMatch(workflow, /\npush:/)
})

test('workflow deploys the expected private worker and passes its secret securely', () => {
  assert.match(workflow, /cloudflare\/wrangler-action@v4/)
  assert.match(workflow, /workingDirectory: cloudflare\/library-worker/)
  assert.match(workflow, /CLOUDFLARE_API_TOKEN/)
  assert.match(workflow, /CLOUDFLARE_ACCOUNT_ID/)
  assert.match(workflow, /VEYR_LIBRARY_BRIDGE_SECRET/)
  assert.doesNotMatch(workflow, /VEYR_LIBRARY_BRIDGE_SECRET:\s*['\"][^$]/)
})

test('post-deploy smoke test performs a full temporary-object lifecycle', () => {
  for (const method of ["'PUT'", "'HEAD'", "'GET'", "'POST'", "'DELETE'"]) {
    assert.match(smoke, new RegExp(method.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  }
  assert.match(smoke, /\/health/)
  assert.match(smoke, /finally/)
  assert.match(smoke, /randomUUID/)
})

test('wrangler binding targets the user-created bucket name', () => {
  assert.match(wrangler, /"binding": "LIBRARY"/)
  assert.match(wrangler, /"bucket_name": "veyr-library"/)
})

test('verified Worker URL and secret are wired into Supabase automatically', () => {
  assert.match(workflow, /supabase\/setup-cli@v1/)
  assert.match(workflow, /VEYR_LIBRARY_R2_URL=\$\{VEYR_LIBRARY_R2_URL\}/)
  assert.match(workflow, /VEYR_LIBRARY_R2_SECRET=\$\{VEYR_LIBRARY_BRIDGE_SECRET\}/)
  assert.match(workflow, /SUPABASE_ACCESS_TOKEN/)
  assert.match(workflow, /SUPABASE_PROJECT_REF/)
  assert.match(workflow, /--yes/)
  const smokeIndex = workflow.indexOf('Smoke test deployed bridge')
  const wireIndex = workflow.indexOf('Wire the verified bridge into Supabase Edge Functions')
  assert.ok(smokeIndex >= 0 && wireIndex > smokeIndex, 'Supabase must only be wired after the Worker smoke test passes')
})
