import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const page = read('src/pages/SettingsPage.tsx')
const storage = read('src/storage/llmProviders.ts')

test('generation settings load saved model rows without opening model catalog', () => {
  assert.match(page, /!modelSectionExpanded && !functionModelSectionExpanded && !generationSectionExpanded/u)
  assert.match(page, /const needsEnabledModelSettings = modelSectionExpanded \|\| generationSectionExpanded/u)
  const load = page.slice(page.indexOf('// Generation settings must work'), page.indexOf('// Provider catalog is only needed'))
  assert.match(load, /fetchEnabledModelsForProvider\(modelSettingsUserId, activeModelProviderId\)/u)
  assert.match(load, /setEnabledModelRecords\(enabledRows\)/u)
  assert.doesNotMatch(load, /openrouter-models|Promise\.allSettled|catalogPromise/u)
  assert.match(page, /row\.providerId === activeProvider\?\.id && row\.userId === user\?\.id/u)
  const ui = page.slice(page.indexOf('<label>模型上下文窗口</label>'), page.indexOf('保存上下文上限', page.indexOf('<label>模型上下文窗口</label>')) + 10)
  assert.match(ui, /enabledModelLoadError/u)
  assert.match(ui, /contextSaveStatus/u)
})

function createStorage({rowCount=1, persisted}={}) {
  let savedRequest
  const events = []
  const row = { id:'id',userId:'u',providerId:'p',modelId:'m',reportedContextLength:null,contextLength:null,contextMode:'auto',knownMaxContextLength:null,customContextLength:null,metadata:{keep:'yes'} }
  const chain = {
    update(value){savedRequest=value;return this},
    eq(){return this},
    select(){return this},
    async single(){return rowCount===1 ? {data:{id:'id',...savedRequest,...persisted},error:null} : {data:null,error:new Error('no matching model row')}}
  }
  // Compile only the actual production storage functions against an in-memory
  // Supabase response stub. No network, credentials or model request.
  const helpers = storage.slice(storage.indexOf('const normalizeModelMetadata ='),storage.indexOf('const normalizeCapabilities ='))
  const handler = storage.slice(storage.indexOf('export const updateModelContextStrategy ='),storage.indexOf('export const disableModelForProvider ='))
  const notifier = storage.slice(storage.indexOf('export const notifyEnabledModelsChanged ='), storage.indexOf('export const setActiveProvider ='))
  const code = ts.transpileModule(helpers+'\n'+notifier.replace('export const','const')+'\n'+handler.replace('export const','const')+'\nreturn updateModelContextStrategy;', {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText
  const save = new Function('supabase','fetchEnabledModelsForProvider','window',code)({from:()=>chain},async()=>[row],{dispatchEvent:event=>events.push(event.type)})
  return {save,request:()=>savedRequest,events}
}
test('unknown provider context can persist Max, Custom and Auto, and existing metadata survives', async()=>{
  for(const [mode,value] of [['max',200000],['custom',128000],['auto',null]]){
    const {save,request,events}=createStorage()
    const saved=await save('u','p','m',{mode,value,reportedContextLength:null})
    assert.equal(saved.contextMode,mode)
    assert.equal(saved.contextLength,value)
    assert.equal(request().metadata.keep,'yes')
    assert.equal(request().metadata.reported_context_length,null)
    assert.deepEqual(events,['veyr-enabled-models-changed'])
  }
})
test('zero-row updates and mismatched persisted values do not report success', async()=>{
  const missing = createStorage({rowCount:0})
  await assert.rejects(missing.save('u','p','m',{mode:'max',value:200000}),/no matching model row/u)
  assert.deepEqual(missing.events,[])
  const mismatch = createStorage({persisted:{context_length:32000}})
  await assert.rejects(mismatch.save('u','p','m',{mode:'max',value:200000}),/保存结果与请求不一致/u)
  assert.deepEqual(mismatch.events,[])
})
