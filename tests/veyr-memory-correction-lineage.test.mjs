import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Memory correction lineage is additive and keeps superseded rows historical but inactive', () => {
  const sql = read('supabase/migrations/20261216100000_veyr_memory_correction_lineage.sql')

  assert.match(sql, /add column if not exists valid_from timestamptz/u)
  assert.match(sql, /add column if not exists valid_until timestamptz/u)
  assert.match(sql, /add column if not exists superseded_by uuid/u)
  assert.match(sql, /set valid_from = coalesce\(valid_from, created_at, now\(\)\)/u)
  assert.match(sql, /memory_entries_superseded_by_fkey/u)
  assert.match(sql, /references public\.memory_entries\(id\)/u)
  assert.match(sql, /memory_entries_not_self_superseded/u)
  assert.match(sql, /memory_entries_valid_window/u)

  for (const fn of [
    'veyr_memory_search_text',
    'veyr_memory_search_hybrid',
    'veyr_memory_recent_group_context',
    'veyr_memory_best_effort_text',
    'veyr_memory_search_group_hybrid',
    'veyr_memory_list_unassigned',
  ]) {
    const start = sql.indexOf(`create or replace function public.${fn}(`)
    assert.ok(start >= 0, `${fn} must be refreshed by the lineage migration`)
    const end = sql.indexOf('$function$;', start)
    const block = sql.slice(start, end)
    assert.match(block, /m\.valid_until is null/u, `${fn} must ignore superseded rows`)
  }
})

test('Memory Extract records lineage only for explicit user corrections and never scans the whole vault', () => {
  const edge = read('supabase/functions/memory-extract/index.ts')

  assert.match(edge, /"replacements":\[\{"old":"旧事实","new":"当前有效事实","source_message_id":"消息ID"\}\]/u)
  assert.match(edge, /"replacements" is reserved for an explicit user correction\/replacement/u)
  assert.match(edge, /source_message_id MUST be the id of the USER message/u)
  assert.match(edge, /EXPLICIT_CORRECTION_CUE/u)
  assert.match(edge, /validateExplicitReplacements/u)
  assert.match(edge, /REPLACEMENT_MATCH_THRESHOLD = 0\.72/u)
  assert.match(edge, /REPLACEMENT_MATCH_MARGIN = 0\.08/u)
  assert.match(edge, /findReplacementTarget/u)
  assert.match(edge, /explicitReplacements\.length === 0[\s\S]*?shouldUseModelMerge/u)
  assert.match(edge, /limit\(EXISTING_RECENT_LIMIT\)/u)
  assert.match(edge, /EXISTING_RECENT_LIMIT = 200/u)
  assert.match(edge, /Pending replacements may record lineage/u)
  assert.match(edge, /superseded_by: row\.id/u)
  assert.doesNotMatch(edge, /valid_until: supersededAt/u)
  assert.match(edge, /replacements_linked: replacementsLinked/u)
  const sync = read('src/storage/supabaseSync.ts')
  assert.match(sync, /finalizeConfirmedMemorySupersessionBestEffort/u)
  assert.match(sync, /\.eq\('superseded_by', replacementId\)/u)
  assert.match(sync, /valid_until: now/u)
  assert.match(sync, /await finalizeConfirmedMemorySupersessionBestEffort\(entry\.id\)/u)
  assert.doesNotMatch(edge, /select\('\*'\)[\s\S]*?memory_entries/u)
})

test('lineage rollout is fail-soft when Edge deploys before the additive migration', () => {
  const extract = read('supabase/functions/memory-extract/index.ts')
  const chat = read('supabase/functions/openrouter-chat/index.ts')

  assert.match(extract, /isMissingLineageColumnError/u)
  assert.match(extract, /select\('id,content,valid_until'\)/u)
  assert.match(extract, /select\('id,content'\)/u)
  assert.match(chat, /isMissingMemoryLineageColumnError/u)
  assert.match(chat, /select\('content,valid_until'\)/u)
  assert.match(chat, /select\('content'\)/u)
})

test('ordinary Chat recent fallback also excludes superseded Memory rows', () => {
  const chat = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(chat, /\.is\('valid_until', null\)/u)
  assert.match(chat, /select\('id,content,source,status,created_at,updated_at,valid_until'\)/u)
})


test('correction source ids reuse the write-independence extraction context instead of a second prompt path', () => {
  const edge = read('supabase/functions/memory-extract/index.ts')
  const context = read('supabase/functions/memory-extract/context-independence.ts')

  assert.match(edge, /buildMemoryExtractionConversation/u)
  assert.match(edge, /userPrompt: extractionContext\.userPrompt/u)
  assert.match(context, /id\?: string/u)
  assert.match(context, /\[message_id=\$\{message\.id\.trim\(\)\}\]/u)
  assert.match(edge, /source_message_id MUST be the id of the USER message/u)
})
