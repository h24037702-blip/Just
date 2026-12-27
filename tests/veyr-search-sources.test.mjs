import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import ts from 'typescript'
import { createLatestRequestGate } from '../src/lib/latestRequestGate.ts'
import { runIndependentRequests, withRequestDeadline } from '../src/lib/independentRequests.ts'

const read = (path) => fs.readFileSync(path, 'utf8')

test('Search source toggles keep the current three-source behavior by default and persist locally', () => {
  const page = read('src/pages/SearchPage.tsx')
  assert.match(page, /DEFAULT_SEARCH_SOURCES: SearchSources = \{ chat: true, library: true, web: true \}/u)
  assert.match(page, /veyr\.search\.sources\.v1/u)
  assert.match(page, /toggleSource\('chat'\)/u)
  assert.match(page, /toggleSource\('library'\)/u)
  assert.match(page, /toggleSource\('web'\)/u)
})

test('disabled sources skip their MCP call instead of issuing a hidden request', async () => {
  const page = read('src/pages/SearchPage.tsx')
  const helpers = page.slice(page.indexOf('const parseJson ='), page.indexOf('const SearchPage ='))
  const start = page.indexOf('  const runSearch = async')
  const end = page.indexOf('  const toggleSource', start)
  assert.ok(start >= 0 && end > start)
  // Execute the real submit handler with a fake authenticated client.
  const handler = page.slice(start, end).replace('import.meta.env.VITE_SUPABASE_ANON_KEY', "'test-public-key'")
  const code = ts.transpileModule(helpers + '\n' + handler + '\nreturn runSearch;', {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText
  for (const selected of [
    {chat:true,library:false,web:false},
    {chat:false,library:true,web:false},
    {chat:false,library:false,web:true},
    {chat:true,library:true,web:true},
  ]) {
    const calls = []
    const state = {}
    const names = {chat:'search_chat_archive',library:'library_search',web:'web_search'}
    const args = {
      query:'example', sources:selected, requestGate:{current:createLatestRequestGate()}, activeRequest:{current:null},
      supabase:{auth:{getSession:async()=>({data:{session:{access_token:'test-token'}},error:null})}},
      runIndependentRequests, withRequestDeadline,
      callMcpTool:async(_auth,name,_params,signal)=>{
        assert.ok(signal instanceof AbortSignal)
        calls.push(name)
        return {ok:true,text:name===names.chat?'["chat hit"]':'{"results":["other hit"]}'}
      },
    }
    for (const key of ['SubmittedQuery','SearchedSources','PendingSources','Result','Status']) {
      args['set'+key] = value => {state[key] = typeof value==='function'?value(state[key]):value}
    }
    const submit = new Function(...Object.keys(args),code)(...Object.values(args))
    await submit()
    assert.deepEqual(new Set(calls),new Set(Object.keys(selected).filter(key=>selected[key]).map(key=>names[key])))
    assert.equal(calls.length,Object.values(selected).filter(Boolean).length)
    assert.equal(state.Status,'ready')
    assert.deepEqual(state.PendingSources,[])
    for(const key of Object.keys(selected)) assert.equal(state.Result[key].length,selected[key]?1:0)
    assert.deepEqual(state.Result.errors,[])
  }
})
