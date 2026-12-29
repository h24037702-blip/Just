import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { selectDirectChatTools, orderChatTools, requestsDice, requestsHomeMcp, requestsImageRecovery, isGenericExternalTool } from '../src/lib/chatToolPolicy.ts'
import { compactChatTools } from '../src/lib/compactChatTools.ts'
const names = [
  'web_search','search_wiki','read_wiki','library_search','library_read','library_toc','library_list','library_tags','library_find_in_file','library_neighbors',
  'academic_search','ao3_search','ao3_tag','ao3_read','search_chat_archive','read_chat_context','list_chat_sessions',
  'roll_dice','read_todos','add_todo','complete_todo','list_memos','add_memo','search_timeline','recent_timeline','stash_read','stash_add','add_wiki',
  'ext_home__read_house','ext_home__visit_neighbor','ext_scrapling__fetch','ext_veyr_gateway__gateway_search','ext_veyr_gateway__gateway_source',
  'ext_veyr_gateway__gateway_fetch','ext_veyr_gateway__gateway_resolve',
]
const tools = names.map(name => ({ type:'function', function:{name,parameters:{type:'object',properties:{}}} }))
const settings = {full:true,deep:false,daily:false,archive:false,library:false,searchSource:null,searchActive:false,freeGateIntent:false}
const select = (text, opts={}) => selectDirectChatTools(tools,text,{...settings,...opts})
const toolNames = xs => xs.map(t => t.function.name)
test('ordinary chat retains only five search core tools and one Home entrance', () => {
  const result = select('今天聊聊')
  assert.deepEqual(toolNames(result.searchTools), ['web_search','search_wiki','read_wiki','library_search','library_read'])
  assert.equal(result.homeRouter.function.name,'home_mcp')
  assert.equal(result.directHome.length,0)
  assert.equal(result.searchRouter,null)
  assert.deepEqual(result.dailyTools,[])
})
test('ordinary dice and daily notes are directly available with natural requests', () => {
  for (const cue of ['维尔骰','你骰','帮我骰一下','投骰','掷一个骰子','过个检定','1d20','2d6+3','做个幸运检定']) {
    assert.equal(requestsDice(cue),true,cue)
    assert.deepEqual(toolNames(select(cue).dailyTools),['roll_dice'],cue)
  }
  assert.deepEqual(toolNames(select('给我看一下待办').dailyTools),['read_todos','add_todo','complete_todo'])
  assert.equal(select('维尔骰',{daily:true}).dailyRouter,null)
  const ambiguous=select('处理一下',{daily:true})
  assert.equal(ambiguous.dailyRouter.function.name,'daily_tool_router')
  assert.ok(!ambiguous.dailyRouter.function.parameters.properties.groups.items.enum.includes('dice'))
  assert.ok(toolNames(select('帮我记进囤粮处').archiveTools).includes('stash_add'))
  assert.ok(toolNames(select('更新维尔的人物卡').archiveTools).includes('add_wiki'))
})
test('deep search expands only cold complementary sources; direct library and academic skip selectors', () => {
  const result=select('帮我深入研究一下',{deep:true})
  const choices=result.searchRouter.function.parameters.properties.sources.items.enum
  assert.deepEqual(choices,['library','chat_archive','academic','ao3','free_gate'])
  assert.ok(!result.coldTools.some(t=>['web_search','read_wiki','library_read','library_search'].includes(t.function.name)))
  const library=select('库读《一本书》',{deep:true,library:true})
  assert.equal(library.searchRouter,null)
  assert.ok(toolNames(library.searchTools).includes('library_toc'))
  assert.ok(toolNames(library.searchTools).includes('web_search'))
  const academic=select('查一下相关论文',{deep:true})
  assert.equal(academic.searchRouter,null)
  assert.deepEqual(toolNames(academic.specialSourceTools),['academic_search'])
})
test('Home direct input avoids double routing, and no generic external Home/Gateway entry remains', () => {
  for (const cue of ['维尔去你的小家看看','经营自己的小家','Home MCP','Plazmi','PZ社交']) {
    assert.ok(requestsHomeMcp(cue),cue)
    const result=select(cue)
    assert.equal(result.homeRouter,null)
    assert.deepEqual(toolNames(result.directHome),['ext_home__read_house','ext_home__visit_neighbor'])
  }
  assert.equal(requestsHomeMcp('咪咪现在回家'),false)
  assert.equal(isGenericExternalTool('ext_home__read_house'),false)
  assert.equal(isGenericExternalTool('ext_veyr_gateway__gateway_fetch'),false)
  assert.equal(isGenericExternalTool('ext_scrapling__fetch'),true)
  assert.equal(selectDirectChatTools([], '你好', settings).homeRouter,null)
})
test('image recovery is triggered by ordinary failure language',()=>{
  for(const cue of ['刚才图片没显示','恢复那张图','生图超时了','找回上一张图片']) assert.ok(requestsImageRecovery(cue),cue)
  assert.equal(requestsImageRecovery('画一张图'),false)
})
test('stable resident order survives direct and router additions without duplicates', () => {
  const base=orderChatTools(tools.filter(t=>['web_search','read_wiki','roll_dice','library_read'].includes(t.function.name)))
  const appended=orderChatTools([...base,tools.find(t=>t.function.name==='library_toc'),base[0]])
  assert.deepEqual(appended.slice(0,base.length),base)
  assert.equal(new Set(toolNames(appended)).size,appended.length)
  const app=readFileSync('src/App.tsx','utf8')
  assert.match(app,/const roundTools = compactChatTools\(mcpTools \?\? \[\]\)/)
  assert.doesNotMatch(app,/roundTools = pendingRoutedToolGroups\.length/)
  assert.match(app,/call\.name !== 'roll_dice'/)
  assert.match(app,/queueRoutedToolGroups\(HOME_MCP_TOOL_NAME/)
})
test('prose compression does not change required, bounds, UUID pattern or source types', () => {
  const input={type:'function',function:{name:'library_read',description:'long description',parameters:{
    type:'object',required:['file_id'],additionalProperties:false,properties:{
      file_id:{type:'string',format:'uuid',pattern:'original-pattern',description:'long file'},start_chunk:{type:'integer',minimum:0,description:'long start'},limit:{type:'integer',maximum:50,description:'long limit'}
    }
  }}}
  const out=compactChatTools([input])[0]
  const removeProse=o=>JSON.parse(JSON.stringify(o,(k,v)=>k==='description'?undefined:v))
  assert.deepEqual(removeProse(input),removeProse(out))
  assert.equal(input.function.description,'long description')
  assert.notEqual(out.function.description,input.function.description)
})
test('Wiki precise read and paginated search preserve ownership and latest-list compatibility', () => {
  const code=readFileSync('supabase/functions/hamster-knowledge-mcp/index.ts','utf8')
  const wiki=code.slice(code.indexOf("registerTool('search_wiki'"),code.indexOf("registerTool('list_wiki_tags'"))
  assert.match(wiki,/\.range\(offset, offset \+ pageSize - 1\)/)
  assert.match(wiki,/entry_ids: z\.array\(z\.string\(\)\.uuid\(\)\)/)
  assert.match(wiki,/\.eq\('user_id', USER_ID\)[\s\S]*?query\.in\('id', ids\)/)
  assert.match(wiki,/limit\(clampLimit\(limit, 20, 100\)\)/)
})
