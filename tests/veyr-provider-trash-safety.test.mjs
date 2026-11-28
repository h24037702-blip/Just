import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Provider deletion defaults to recoverable trash instead of hard delete', () => {
  const sql = read('supabase/migrations/20261129010000_veyr_provider_trash_safety.sql')
  const storage = read('src/storage/llmProviders.ts')
  assert.match(sql, /create table if not exists public\.veyr_provider_trash/u)
  assert.match(sql, /create or replace function public\.veyr_trash_provider/u)
  assert.match(sql, /create or replace function public\.veyr_restore_provider/u)
  assert.match(sql, /create or replace function public\.veyr_purge_provider_trash/u)
  assert.match(sql, /perform public\.veyr_trash_provider\(p_provider_id\)/u)
  assert.match(storage, /rpc\('veyr_trash_provider'/u)
  assert.doesNotMatch(storage, /rpc\('veyr_delete_provider'/u)
})

test('Provider trash snapshots key runtime dependencies before removal', () => {
  const sql = read('supabase/migrations/20261129010000_veyr_provider_trash_safety.sql')
  for (const field of [
    'provider_snapshot',
    'enabled_models_snapshot',
    'role_settings_snapshot',
    'image_settings_snapshot',
    'embedding_profiles_snapshot',
    'chat_asset_ids',
  ]) assert.match(sql, new RegExp(field, 'u'))
  assert.match(sql, /select jsonb_agg\(to_jsonb\(m\)/u)
  assert.match(sql, /select jsonb_agg\(to_jsonb\(r\)/u)
})

test('stop-using Provider keeps Provider and key while detaching live roles', () => {
  const sql = read('supabase/migrations/20261129010000_veyr_provider_trash_safety.sql')
  const fnStart = sql.indexOf('create or replace function public.veyr_detach_provider_usage')
  const fnEnd = sql.indexOf('create or replace function public.veyr_trash_provider', fnStart)
  const detach = sql.slice(fnStart, fnEnd)
  assert.match(detach, /update public\.veyr_model_role_settings/u)
  assert.match(detach, /update public\.veyr_image_settings/u)
  assert.match(detach, /update public\.veyr_embedding_profiles/u)
  assert.doesNotMatch(detach, /delete from public\.llm_providers/u)
  assert.doesNotMatch(detach, /api_key\s*=\s*null/u)
})

test('direct authenticated llm provider delete is removed from normal table access', () => {
  const sql = read('supabase/migrations/20261129010000_veyr_provider_trash_safety.sql')
  assert.match(sql, /drop policy if exists llm_providers_delete_own/u)
  assert.match(sql, /revoke delete on table public\.llm_providers from authenticated/u)
})

test('Settings distinguishes stop-use trash restore and permanent purge', () => {
  const page = read('src/pages/SettingsPage.tsx')
  assert.match(page, />\s*停止使用\s*</u)
  assert.match(page, />\s*移到回收站\s*</u)
  assert.match(page, /Provider 回收站/u)
  assert.match(page, />\s*恢复\s*</u)
  assert.match(page, />\s*永久清除\s*</u)
  assert.match(page, /fetchProviderDependencyReport/u)
  assert.match(page, /stopUsingProvider/u)
  assert.match(page, /restoreProviderFromTrash/u)
  assert.match(page, /purgeProviderTrash/u)
})

test('permanent purge is isolated to the trash snapshot and not a second live Provider delete', () => {
  const sql = read('supabase/migrations/20261129010000_veyr_provider_trash_safety.sql')
  const fnStart = sql.indexOf('create or replace function public.veyr_purge_provider_trash')
  const fnEnd = sql.indexOf('-- Legacy callers', fnStart)
  const purge = sql.slice(fnStart, fnEnd)
  assert.match(purge, /delete from public\.veyr_provider_trash/u)
  assert.doesNotMatch(purge, /delete from public\.llm_providers/u)
})
