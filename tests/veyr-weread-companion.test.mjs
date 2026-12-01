import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
const read=(p)=>readFileSync(new URL(`../${p}`,import.meta.url),'utf8')

test('WeRead companion stores lightweight state and exposes cleanup/merge controls',()=>{
  const sql=read('supabase/migrations/20261201015000_veyr_weread_companion_state.sql')
  const edge=read('supabase/functions/veyr-weread-mcp/index.ts')
  const page=read('src/pages/WalletPage.tsx')
  const home=read('src/pages/HomePage.tsx')
  assert.match(sql,/veyr_weread_companion_books/u)
  assert.match(sql,/veyr_merge_weread_companion_books/u)
  assert.match(sql,/on delete cascade/u)
  assert.match(edge,/companion_sync_shelf/u)
  assert.match(edge,/companion_delete/u)
  assert.match(edge,/companion_clear/u)
  assert.match(edge,/companion_merge/u)
  assert.match(edge,/weread_companion_mark/u)
  assert.match(page,/删除所选/u)
  assert.match(page,/合并两条/u)
  assert.match(page,/清空本地陪读记录/u)
  assert.match(page,/本地正文.*0/us)
  assert.match(home,/id: "wallet"[\s\S]*?label: "陪读"/u)
  assert.doesNotMatch(page,/WalletBalance|wallet_transactions|积分|金币/u)
})
