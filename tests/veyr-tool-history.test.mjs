import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { emptyToolHistory, recordToolHistoryCall, normalizeToolHistory, eligibleToolHistoryReply, selectToolHistoryRounds, formatToolHistory, readOlderToolHistory, attachToolHistoryReplyNotes } from '../supabase/functions/_shared/tool-history-core.ts'
import { ToolHistoryLedger, HISTORY_TTL, MAX_THREADS } from '../cloudflare/library-worker/tool-history-ledger.js'
const uid = n => '11111111-1111-4111-8111-'+String(n).padStart(12,'0')
const size = value => new TextEncoder().encode(JSON.stringify(value)).length
const one = (n,createdAt=n) => ({messageId:uid(n),generationId:uid(n),createdAt,calls:[{name:'web_search',status:'success',args:{query:'query-'+n}}],omitted:0})
test('tool ledger retains exact safe queries, sources, empty and failed outcomes without copying full tool data',()=>{
  let draft=recordToolHistoryCall(emptyToolHistory(),'web_search','{"query":"a b 精确","api_key":"private"}',true,JSON.stringify({provider:'Exa',results:[{title:'A',url:'https://example.com/a?token=secret',snippet:'evidence'}],raw:'z'.repeat(10000)}))
  draft=recordToolHistoryCall(draft,'library_search',{query:'missing'},true,'{"items":[]}')
  draft=recordToolHistoryCall(draft,'web_search',{query:'failure'},false,'error')
  assert.equal(draft.calls[0].args.query,'a b 精确')
  assert.equal(draft.calls[1].status,'empty')
  assert.equal(draft.calls[2].status,'failure')
  const text=JSON.stringify(draft)
  assert.match(text,/Exa|example\.com/)
  assert.doesNotMatch(text,/private|token=secret|zzzzzzzz/)
  assert.deepEqual(recordToolHistoryCall(draft,'read_recent_tool_history',{},true,text),draft)
  for(let n=0;n<100;n++)draft=recordToolHistoryCall(draft,'web_search',{query:'q'.repeat(2000)},true,'{}')
  assert.ok(size(draft)<=2048)
  assert.ok(draft.omitted>0)
  assert.ok(size(normalizeToolHistory(draft))<=2048)
})
test('only normal visible completed replies meet the eighty-character gate',()=>{
  assert.equal(eligibleToolHistoryReply('字'.repeat(79),'stop'),false)
  assert.equal(eligibleToolHistoryReply('字'.repeat(80),'stop'),true)
  for(const reason of ['length','tool_calls','content_filter',''])assert.equal(eligibleToolHistoryReply('字'.repeat(100),reason),false)
  assert.equal(eligibleToolHistoryReply('字'.repeat(100),'stop',true),false)
})
test('branch filtering precedes the three automatic and three optional slots',()=>{
  const rows=Array.from({length:6},(_,i)=>one(i+1))
  const {recent,older}=selectToolHistoryRounds(rows,rows.map(row=>row.messageId))
  assert.deepEqual(recent.map(row=>row.createdAt),[6,5,4])
  assert.deepEqual(older.map(row=>row.createdAt),[3,2,1])
  assert.doesNotMatch(formatToolHistory(recent),/query-3|query-2|query-1/)
  assert.match(readOlderToolHistory(older,{round:5}),/query-2/)
  assert.doesNotMatch(readOlderToolHistory(older,{round:5}),/query-3|query-1/)
  const other=selectToolHistoryRounds(rows,[uid(1),uid(4),uid(5)])
  assert.deepEqual(other.recent.map(row=>row.createdAt),[5,4,1])
  assert.equal(other.older.length,0)
})
test('explicit visible conclusions are attributed excerpts within the byte budget',()=>{
  const draft=attachToolHistoryReplyNotes(emptyToolHistory(),'无关正文\n结论：找到一处资料。\n下一步：检查其他来源。')
  assert.equal(draft.replyNotes.length,2)
  assert.match(JSON.stringify(draft),/检查其他来源/)
})
function makeLedger(){
  const db=new DatabaseSync(':memory:')
  const storage={sql:{exec(sql,...params){const stmt=db.prepare(sql);if(/^\s*SELECT/i.test(sql))return {toArray:()=>stmt.all(...params)};stmt.run(...params);return {toArray:()=>[]}}},transactionSync(fn){db.exec('BEGIN');try{const value=fn();db.exec('COMMIT');return value}catch(err){db.exec('ROLLBACK');throw err}}}
  const ledger=new ToolHistoryLedger({storage})
  const call=async body=>{const r=await ledger.fetch(new Request('https://internal/',{method:'POST',body:JSON.stringify(body)}));assert.equal(r.status,200);return await r.json()}
  return {db,call}
}
test('SQLite physically overwrites old turns, isolates threads and handles duplicate completion',async()=>{
  const {db,call}=makeLedger()
  try{
    const a=uid(100),b=uid(101)
    for(let i=1;i<=7;i++)await call({action:'append',sessionId:a,round:one(i)})
    await call({action:'append',sessionId:b,round:one(8)})
    await call({action:'append',sessionId:a,round:one(7)})
    assert.deepEqual((await call({action:'read',sessionId:a})).rounds.map(r=>r.createdAt),[7,6,5,4,3,2])
    assert.equal((await call({action:'read',sessionId:b})).rounds.length,1)
    assert.doesNotMatch(db.prepare('SELECT rounds FROM threads WHERE session=?').get(a).rounds,/query-1"/)
    const used=db.prepare('SELECT used FROM threads WHERE session=?').get(a).used
    await call({action:'read',sessionId:a})
    assert.equal(db.prepare('SELECT used FROM threads WHERE session=?').get(a).used,used)
    db.prepare('UPDATE threads SET used=? WHERE session=?').run(Date.now()-HISTORY_TTL-1000,a)
    assert.equal((await call({action:'read',sessionId:a})).rounds.length,0)
    assert.equal(db.prepare('SELECT count(*) as n FROM threads WHERE session=?').get(a).n,0)
    await call({action:'delete',sessionId:b})
    assert.equal(db.prepare('SELECT count(*) as n FROM threads').get().n,0)
  }finally{db.close()}
})
test('SQLite LRU hard cap is a storage bound, not a view filter',async()=>{
  const {db,call}=makeLedger()
  try{
    for(let i=0;i<MAX_THREADS;i++)db.prepare('INSERT INTO threads(session,used,rounds) VALUES(?,?,?)').run(uid(2000+i),Date.now()-10000+i,'[]')
    await call({action:'append',sessionId:uid(9000),round:one(1)})
    assert.equal(db.prepare('SELECT count(*) as n FROM threads').get().n,MAX_THREADS)
    assert.equal(db.prepare('SELECT count(*) as n FROM threads WHERE session=?').get(uid(2000)).n,0)
    assert.equal((await call({action:'read',sessionId:uid(9000)})).rounds.length,1)
  }finally{db.close()}
})
test('foreground, worker and API commit only after canonical completion, dynamic note is in the existing turn context',()=>{
  const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
  const app=read('src/App.tsx'),worker=read('scripts/veyr-chat-worker/worker.py'),api=read('supabase/functions/conversation-dispatch/api-conversation-runner.ts')
  assert.match(app,/turnContextMessages\.push\(\{ role: 'user', content: recentToolNote \}\)/)
  assert.match(app,/await saveToolHistory\(toolHistoryAuth, sessionId, assistantMessage\.id/)
  assert.match(worker,/saved_message_id = self\.finalize/)
  assert.match(worker,/finish_reason\.lower\(\) in/)
  assert.match(api,/await options\.persist\(content, 'completed', meta\(\)\)[\s\S]*?commitOwnedToolHistory/)
  assert.match(read('supabase/functions/_shared/tool-history-server.ts'),/\.eq\('user_id',owner\)\.eq\('session_id',sessionId\)\.eq\('id',messageId\)/)
  assert.match(read('cloudflare/library-worker/worker.js'),/requireMachineAuth\(request, env\)[\s\S]*?idFromName\(owner\)/)
})

test('non-search internal operations stay out of cross-turn cache, dynamic retrieval stays available',()=>{
  let draft=emptyToolHistory()
  for (const name of ['read_veyr_self','read_veyr_self_profile','consult_voss','add_todo','record_wiki_relationship_vote','roll_dice','home_mcp','ext_home__visit_neighbor']) draft=recordToolHistoryCall(draft,name,{},true,'{}')
  assert.equal(draft.calls.length,0)
  for (const name of ['web_search','ext_bilibili__search','ext_scrapling__read','search_archives']) draft=recordToolHistoryCall(draft,name,{query:'x'},true,'{}')
  assert.equal(draft.calls.length,4)
  assert.equal(normalizeToolHistory({calls:[{name:'read_veyr_self_profile',status:'success'},{name:'web_search',status:'success'}],omitted:0}).calls.length,1)
})
