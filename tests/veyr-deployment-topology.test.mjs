import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'

test('frontend deployment uses Cloudflare Static Assets and not GitHub Pages', () => {
  assert.equal(existsSync('.github/workflows/deploy-pages.yml'), false)
  assert.equal(existsSync('.github/workflows/mcp-tools-snapshot.yml'), false)
  assert.equal(existsSync('wrangler.jsonc'), true)
  const wrangler = readFileSync('wrangler.jsonc', 'utf8')
  const validate = readFileSync('.github/workflows/validate-main.yml', 'utf8')
  assert.match(wrangler, /"name"\s*:\s*"just"/)
  assert.match(wrangler, /"directory"\s*:\s*"\.\/dist"/)
  assert.match(wrangler, /"not_found_handling"\s*:\s*"single-page-application"/)
  assert.match(validate, /npm run check/)
  assert.match(validate, /npm test/)
  assert.match(validate, /npm run build -- --base=\//)
  assert.doesNotMatch(validate, /configure-pages|deploy-pages|github-pages/)
})

test('edge push validates without failing solely because deploy secrets are absent', () => {
  const workflow = readFileSync('.github/workflows/deploy-edge-functions.yml', 'utf8')
  assert.match(workflow, /Detect deploy credentials/)
  assert.match(workflow, /ready=false/)
  assert.match(workflow, /Supabase deployment skipped/)
  assert.match(workflow, /VEYR_SUPABASE_ACCESS_TOKEN is not configured/)
  assert.match(
    workflow,
    /if: steps\.migration_changes\.outputs\.changed != 'true' && steps\.deploy_credentials\.outputs\.ready == 'true'/,
  )
})
