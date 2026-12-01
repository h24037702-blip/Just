import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read=(p)=>readFileSync(new URL(`../${p}`,import.meta.url),'utf8')

test('legacy wallet retirement is explicit, dependency-safe, and leaves WeRead companion alone',()=>{
  const sql=read('supabase/migrations/20261201016000_veyr_retire_legacy_wallet.sql')
  assert.match(sql,/drop function if exists public\.wallet_app_mutate\(uuid, jsonb\)/u)
  assert.match(sql,/drop function if exists public\.complete_quest/u)
  assert.match(sql,/drop view if exists public\.wallet_balance/u)
  assert.match(sql,/drop table if exists public\.wallet_transactions/u)
  assert.match(sql,/drop table if exists public\.quests/u)
  assert.match(sql,/drop table if exists wallet_private\.requests/u)
  assert.match(sql,/drop schema if exists wallet_private/u)
  const executableSql=sql.replace(/--[^\\n]*/gu,'')
  assert.doesNotMatch(executableSql,/cascade/iu)
  assert.doesNotMatch(sql,/veyr_weread_companion/u)
})
