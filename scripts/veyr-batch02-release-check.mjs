import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'

const migrations = [
  ['20261126073000_veyr_embedding_worker_control.sql', ['veyr_enqueue_embedding_job', 'veyr_set_active_embedding_profile']],
  ['20261126080000_veyr_hybrid_retrieval.sql', ['veyr_library_search_hybrid', 'veyr_library_chunk_neighbors']],
  ['20261126090000_veyr_context_exclusion.sql', ['veyr_set_message_context_excluded']],
  ['20261126091000_veyr_skill_library.sql', ['skill_prompt_names', 'veyr_set_session_skills']],
  ['20261126092000_veyr_web_search.sql', ['veyr_web_search_settings']],
  ['20261130103000_veyr_memory_hybrid_retrieval.sql', ['veyr_memory_search_hybrid', 'veyr_enqueue_memory_embedding_job']],
  ['20261130110000_veyr_minimal_prompt_suite.sql', ['app_chat_minimal', 'veyr_minimal_core', 'veyr_minimal_behavior', 'veyr_minimal_constraints']],
  ['20261130111000_veyr_language_practice.sql', ['exercise_mode', 'assist_type', 'snack_posts_exercise_mode_check', 'snack_posts_assist_type_check']],
]

const edgeFunctions = [
  'veyr-embedding-worker',
  'veyr-library-mcp',
  'veyr-web-search-mcp',
  'veyr-library-parse',
  'openrouter-chat',
  'conversation-dispatch',
]

for (const [filename, markers] of migrations) {
  const path = `supabase/migrations/${filename}`
  assert.ok(existsSync(path), `Missing Batch02 migration: ${filename}`)
  const sql = readFileSync(path, 'utf8')
  for (const marker of markers) assert.match(sql, new RegExp(marker), `${filename} is missing ${marker}`)
}

for (const functionName of edgeFunctions) {
  assert.ok(existsSync(`supabase/functions/${functionName}/index.ts`), `Missing Edge function: ${functionName}`)
}

const config = readFileSync('supabase/config.toml', 'utf8')
for (const functionName of ['veyr-embedding-worker', 'veyr-library-mcp', 'veyr-web-search-mcp']) {
  assert.match(config, new RegExp(`\\[functions\\.${functionName.replace(/[.*+?^${}()|[\\]\\]/g, '\\$&')}\\]`), `config.toml does not register ${functionName}`)
}

const doc = readFileSync('docs/VEYR_BATCH02_FEATURES.md', 'utf8')
assert.match(doc, /Apply\/reconcile these in order before deploying Edge code/u)

console.log('✅ Batch02 static release gate passed')
console.log('Release order:')
console.log('1. npm run check && npm test && npm run build -- --base=/')
console.log('2. Reconcile/apply the approved Veyr migrations in timestamp order')
console.log('3. Deploy Edge functions / push main so Cloudflare receives the compatible frontend')
