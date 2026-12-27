import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { collectPagedRows, readAllPages } from '../src/lib/pagedRows.ts'
import { createLatestRequestGate } from '../src/lib/latestRequestGate.ts'
import { runIndependentRequests, withRequestDeadline } from '../src/lib/independentRequests.ts'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const makeRows = count => Array.from({length: count}, (_, i) => ({id: String(i).padStart(8,'0'), value:i}))
const source = (rows, serverCap, knownCount = true) => {
  const calls = []
  const fetch = async (from, to, includeCount) => {
    calls.push([from,to,includeCount])
    return {data:rows.slice(from,Math.min(to+1,from+serverCap)), error:null, count:includeCount&&knownCount?rows.length:null}
  }
  return {calls,fetch}
}

test('large collections paginate beyond 1000 using actual returned count and stable identity', async () => {
  const rows=makeRows(1453)
  const {calls,fetch}=source(rows,137)
  const output=await readAllPages(fetch,{key:r=>r.id,pageSize:500})
  assert.deepEqual(output,rows)
  assert.equal(calls[1][0],137)
  assert.equal(calls.filter(call=>call[2]).length,1)
  assert.ok(calls.every(([from,to])=>to-from<500))
})

test('small collections take one request; unknown server cap never silently truncates', async()=>{
  const small=source(makeRows(7),1000)
  assert.equal((await readAllPages(small.fetch,{key:r=>r.id})).length,7)
  assert.equal(small.calls.length,1)
  const unknown=source(makeRows(213),37,false)
  assert.equal((await readAllPages(unknown.fetch,{key:r=>r.id})).length,213)
})

test('pagination refuses missing and repeated pages rather than returning a misleading partial list',async()=>{
  await assert.rejects(readAllPages(async(from)=>({data:from?[]:makeRows(2),error:null,count:from?null:3}),{key:r=>r.id}),/预期记录数量/)
  await assert.rejects(readAllPages(async(from)=>({data:makeRows(2),error:null,count:from?null:4}),{key:r=>r.id}),/重复/)
  const error=new Error('network interrupted')
  await assert.rejects(readAllPages(async(from)=>from?{data:null,error}:{data:makeRows(2),error:null,count:3},{key:r=>r.id}),error)
})

test('export guard distinguishes exactly full limit and truly incomplete export',async()=>{
  for(const n of [10000,10001]){
    const {fetch}=source(makeRows(n),500)
    const result=await collectPagedRows(fetch,{key:r=>r.id,maxRows:10000})
    assert.equal(result.rows.length,10000)
    assert.equal(result.reachedCap,n>10000)
  }
})

test('late provider results and obsolete search results cannot overwrite newer requests',async()=>{
  const gate=createLatestRequestGate()
  const first=gate.begin()
  const second=gate.begin()
  assert.equal(first(),false)
  assert.equal(second(),true)
  gate.invalidate()
  assert.equal(second(),false)
})

test('search publishes fast results while slow source is pending, and handles failures independently',async()=>{
  let finishWeb
  const pending=new Promise(resolve=>{finishWeb=resolve})
  const events=[]
  const task=runIndependentRequests(['chat','library','web'],async key=>{
    if(key==='chat')return ['found']
    if(key==='library')throw new Error('library offline')
    return pending
  },(key,result)=>events.push([key,result.status,result.status==='fulfilled'?result.value:result.reason.message]))
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(events,[['chat','fulfilled',['found']],['library','rejected','library offline']])
  finishWeb(['web result'])
  await task
  assert.deepEqual(events.at(-1),['web','fulfilled',['web result']])
})

test('hung requests have bounded completion and cancellation',async()=>{
  const never=new Promise(()=>{})
  await assert.rejects(withRequestDeadline(never,5),/请求超时/)
  const abort=new AbortController()
  const result=withRequestDeadline(never,10000,abort.signal)
  abort.abort(new Error('new search'))
  await assert.rejects(result,/new search/)
})

// Exercise the production image-loader effect with controlled async I/O, rather
// than just checking that the editor appears in the JSX.
test('opening Generation alone loads existing image settings; a failed read cannot unlock saving',async()=>{
  const page=read('src/pages/SettingsPage.tsx')
  assert.match(page,/const needsImageSettings = functionModelSectionExpanded \|\| generationSectionExpanded/)
  const start=page.indexOf('  useEffect(() => {\n    if (!needsImageSettings || !imageSettingsUserId)')
  const end=page.indexOf('  // The compact image editor',start)
  assert.ok(start>=0&&end>start)
  const effect=page.slice(start,end)
  const fixture={enabled:true,providerId:'p',modelId:'m',protocol:'task',protocolOptions:{a:1},defaultAspectRatio:'3:2',allowAutoTool:false,maxReferenceImages:2}
  for(const fail of [false,true]){
    const state={}
    const setters=['ImageSettingsLoaded','ImageSettingsOwner','ImageEnabled','ImageProviderId','ImageModelId','ImageProtocol','ImageProtocolOptionsText','ImageAspectRatio','ImageAllowAutoTool','ImageMaxReferences','ImageSettingsStatus','ImageSettingsError']
    const args={useEffect:fn=>fn(),needsImageSettings:true,imageSettingsUserId:'u',imageSettingsRetry:0,fetchImageGenerationSettings:async(id,opts)=>{assert.equal(id,'u');assert.equal(opts.force,true);if(fail)throw new Error('network');return fixture},console:{warn(){}}}
    for(const name of setters)args['set'+name]=value=>{state[name]=value}
    new Function(...Object.keys(args),effect)(...Object.values(args))
    assert.equal(state.ImageSettingsLoaded,false)
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(state.ImageSettingsLoaded,!fail)
    if(!fail){assert.equal(state.ImageModelId,'m');assert.equal(state.ImageProtocol,'task');assert.equal(state.ImageSettingsOwner,'u')}
    else assert.equal(state.ImageSettingsStatus,'error')
  }
  assert.match(page,/if \(!user \|\| !imageSettingsReady \|\| imageSettingsStatus === 'saving'\) return/)
  assert.equal((page.match(/onClick=\{\(\) => void handleSaveImageSettings\(\)\} disabled=\{!imageSettingsReady \|\| imageSettingsStatus === 'saving'\}/g)||[]).length,2)
})

test('verified provider and default-model mutations publish existing invalidation event, failures do not',async()=>{
  const src=read('src/storage/llmProviders.ts')
  const a=src.indexOf('export const setActiveProvider =')
  const b=src.indexOf('export const setProviderRelayShieldMode',a)
  const active=src.slice(a,b).replace('export const','const').replace('(userId: string, providerId: string)','(userId, providerId)')
  const c=src.indexOf('export const setDefaultModelForProvider =')
  const def=src.slice(c).replace('export const','const').replace('(userId: string, providerId: string, modelId: string)','(userId, providerId, modelId)')
  for(const good of [true,false]){
    let events=0
    const client={rpc:async()=>({error:null})}
    const notify=()=>events++
    const setActive=new Function('supabase','fetchLlmProviders','notifyEnabledModelsChanged',active+'\nreturn setActiveProvider')(client,async()=>[{id:'p',active:good}],notify)
    const setDefault=new Function('supabase','fetchEnabledModelsForProvider','notifyEnabledModelsChanged',def+'\nreturn setDefaultModelForProvider')(client,async()=>[{modelId:'m',isDefault:good}],notify)
    if(good){await setActive('u','p');await setDefault('u','p','m');assert.equal(events,2)}
    else{await assert.rejects(setActive('u','p'));await assert.rejects(setDefault('u','p','m'));assert.equal(events,0)}
  }
})

test('all selected collection readers use stable bounded pagination, chat startup stays lazy',()=>{
  const sync=read('src/storage/supabaseSync.ts')
  const group=read('src/storage/memoryGroups.ts')
  const library=read('src/storage/libraryFiles.ts')
  const exp=read('src/pages/ExportPage.tsx')
  for(const name of ['fetchRemoteSessions','fetchRemoteMessages','fetchRpMessages','fetchRpSessions','listMemories','fetchAllMemoryEntries','listStashFolders','listStashItems','listStashComments']){
    const start=sync.indexOf('export const '+name+' =')
    const end=sync.indexOf('\nexport const ',start+1)
    assert.match(sync.slice(start,end<0?undefined:end),/readAllPages/)
  }
  assert.match(group,/order\('memory_id'[\s\S]*?\.range\(from, to\)/)
  assert.match(library,/readAllPages<LibraryFileRow>/)
  assert.match(library,/readAllPages<ParseJobRow>/)
  assert.match(library,/readAllPages<FileVectorStatusRow>/)
  assert.equal((exp.match(/readAllPages</g)||[]).length,9)
  assert.match(exp,/complete: false/)
  assert.doesNotMatch(read('src/App.tsx'),/fetchRemoteMessages\(user\.id\)\s*[,)]/)
  assert.match(sync,/created_at\.lt\.\$\{options\.beforeCreatedAt\},and\(created_at\.eq\.\$\{options\.beforeCreatedAt\},id\.lt\.\$\{options\.beforeId\}\)/)
})
