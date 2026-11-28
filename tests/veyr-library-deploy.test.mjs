import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const workflow = readFileSync(new URL('../.github/workflows/deploy-library-worker.yml', import.meta.url), 'utf8')
const smoke = readFileSync(new URL('../scripts/veyr-library-r2-smoke.mjs', import.meta.url), 'utf8')
const wrangler = readFileSync(new URL('../cloudflare/library-worker/wrangler.jsonc', import.meta.url), 'utf8')

test('library worker deployment stays manually runnable and auto-runs only for isolated bridge changes', () => {
  assert.match(workflow, /workflow_dispatch:/u)
  assert.match(workflow, /\n\s+push:/u)
  assert.match(workflow, /cloudflare\/library-worker\/\*\*/u)
  assert.match(workflow, /scripts\/veyr-library-r2-smoke\.mjs/u)
  assert.match(workflow, /deploy-veyr-library-r2-production/u)
})

test('workflow verifies the established deployment credentials before changing R2', () => {
  assert.match(workflow, /CLOUDFLARE_API_TOKEN/u)
  assert.match(workflow, /CLOUDFLARE_ACCOUNT_ID/u)
  assert.match(workflow, /VEYR_LIBRARY_BRIDGE_SECRET/u)
  assert.match(workflow, /VEYR_SUPABASE_ACCESS_TOKEN/u)
})

test('workflow creates or verifies the private R2 bucket before deploying the bridge', () => {
  const createIndex = workflow.indexOf('Create R2 bucket when absent')
  const verifyIndex = workflow.indexOf('Verify private R2 bucket')
  const deployIndex = workflow.indexOf('Deploy private R2 bridge')
  assert.ok(createIndex >= 0 && verifyIndex > createIndex && deployIndex > verifyIndex)
  assert.match(workflow, /r2 bucket create veyr-library/u)
  assert.match(workflow, /r2 bucket info veyr-library --json/u)
  assert.match(workflow, /continue-on-error: true/u)
})

test('workflow deploys the expected private worker and passes its secret through the action secret channel', () => {
  assert.match(workflow, /cloudflare\/wrangler-action@v4/u)
  assert.match(workflow, /workingDirectory: cloudflare\/library-worker/u)
  assert.match(workflow, /secrets:\s*\|\s*\n\s*VEYR_LIBRARY_BRIDGE_SECRET/u)
})

test('post-deploy smoke test performs a full temporary-object lifecycle', () => {
  for (const method of ["'PUT'", "'HEAD'", "'GET'", "'POST'", "'DELETE'"]) {
    assert.ok(smoke.includes(method), `smoke test must include ${method}`)
  }
  assert.match(smoke, /\/health/u)
  assert.match(smoke, /finally/u)
  assert.match(smoke, /randomUUID/u)
})

test('wrangler binding targets the private Veyr library bucket', () => {
  assert.match(wrangler, /"binding": "LIBRARY"/u)
  assert.match(wrangler, /"bucket_name": "veyr-library"/u)
})

test('verified Worker URL and secret are wired into the known Veyr Supabase project after smoke', () => {
  assert.match(workflow, /supabase\/setup-cli@v1/u)
  assert.ok(workflow.includes('"VEYR_LIBRARY_R2_URL=${VEYR_LIBRARY_R2_URL}"'))
  assert.ok(workflow.includes('"VEYR_LIBRARY_R2_SECRET=${VEYR_LIBRARY_BRIDGE_SECRET}"'))
  assert.match(workflow, /secrets\.VEYR_SUPABASE_ACCESS_TOKEN/u)
  assert.match(workflow, /SUPABASE_PROJECT_REF: gcefvygjwbgsghleifnk/u)
  assert.match(workflow, /--yes/u)
  const smokeIndex = workflow.indexOf('Smoke test deployed bridge')
  const wireIndex = workflow.indexOf('Wire the verified bridge into Supabase Edge Functions')
  assert.ok(smokeIndex >= 0 && wireIndex > smokeIndex, 'Supabase must only be wired after the Worker smoke test passes')
})
