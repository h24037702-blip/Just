import type { McpToolDefinition } from './mcpTools'
import { FREE_GATEWAY_TOOL_NAMES } from './freeGateway.ts'

const draft: Record<string, [string, Record<string, string>]> = {
 search_memory:['自动注入的长期 Memory 不足时主动检索。已知相关 group_id 优先组内查；仅问题明显跨组或组未知时全库查。优先返回当前工具上下文未读的相关记忆，最关键证据仍可重复。',{query:'具体信息：人物/事项及关键关系',group_id:'已知组 ID；仅查该组',limit:'通常3～5条足够'}],
 read_skill:['读取当前会话可选 Skill 完整正文；必用正文已加载。每个用户回合最多自主读取3个可选 Skill。',{name:'当前 Skill 目录中的名称；运行时校验白名单'}],
 consult_voss:['需要 Voss 意见时查已有 Advice。',{query:'真正拿不准的问题，短而具体的检索词/句',limit:'默认3条'}],
 leave_voss_question:['向 Voss 留简短问题及必要背景，由咪咪之后手动转交。',{question:'具体问题',context_note:'拿不准的原因；仅必要背景',session_id:'客户端自动填当前会话 ID，勿猜',message_id:'客户端填相关消息 ID（可选）'}],
 read_veyr_self:['Veyr 可主动只读自身分组资料，无需用户触发。一次返回所选多组或全部；仅 Veyr/shared，与咪咪个人偏好分离。',{groups:'多选；all=全部；省略=identity+daily',limit_per_group:'每组上限，默认24'}],
 search_image_assets:['搜索图像库中曾上传或生成的图片，返回图像 ID。',{query:'匹配文件名/生图 prompt；省略=最近图片',source:'图片来源，默认all',limit:'默认12条'}],
 present_asset:['将图像库已有图片回贴当前回答，ID取自搜索结果或当前上下文。',{asset_id:'现有图片 asset ID'}],
 recover_recent_image_jobs:['从支持任务列表的生图 Provider 补回已成功但因客户端/轮询超时未入库的近期图片；仅查旧任务，不重新下单。',{session_id:'归入当前聊天；客户端自动填，勿猜',model_id:'仅补此 Provider 模型；默认当前生图模型',limit:'最近任务数，默认20',since_minutes:'最近分钟数，默认180'}],
 generate_image:['调用生图模型生成/编辑图片，可引用图像库已有图或上一张。',{prompt:'根据当前上下文写给生图模型的完整提示词',aspect_ratio:'如1:1、16:9、9:16；省略=用户设置',reference_asset_ids:'聊天已有图 asset ID，按参考优先级排序',character_refs:'明确人物名/alias/machine key；服务端也从 prompt 自动识别人物卡',use_last_image:'用户说上一张/刚才那张且无显式引用时=true；仅沿当前分支 parent 链找最近图片',session_id:'客户端自动填当前会话 ID，勿猜'}],
 web_search:['搜索公开互联网，返回去重的 S1/S2…来源、标题、URL、摘要、域名及可用发布时间；一次聚合多条结果，附明确停运信号。普通问题优先一次调用。',{query:'搜索查询',count:'返回数默认取设置值',freshness:'时间范围',search_lang:'搜索语言代码；Brave/DuckDuckGo可用，其他适配器可能忽略'}],
 search_wiki:['关键词搜索 Wiki；人物卡同时匹配标题、正文、标签、aliases、machine keys。',{query:'关键词',limit:'默认10，最多50'}],
 read_wiki:['按 entry_ids 精确读取 Wiki 条目及人物卡字段；省略 ID 读取最近更新条目。',{entry_ids:'search_wiki 返回的条目 ID；可批量读取',limit:'无 entry_ids 时默认20，最多100'}],
 library_search:['搜索资料库正文，可附命中前后的连续上下文。',{query:'问题或关键词',file_id:'限定一个 Library file UUID',limit:'默认8，最多30',neighbors:'每个命中前后chunk数，默认1；0不扩展',semantic:'尝试向量检索，默认true',tags:'标签范围；多标签默认全匹配',tag_match:'默认all',source_type:'来源类型，如 original_chat / user_setting / memory_summary / skill_prompt / engineering / book / roleplay'}],
 library_read:['读资料库单个文件的一段连续正文。编辑时默认先定位局部，勿为修改而连翻整份文件。',{file_id:'Library file UUID',start_chunk:'起始 chunk_index，默认0',limit:'chunk数，默认12，最多50'}],
 roll_dice:['掷骰，支持 NdM、kh/kl、正负修正；返回每颗骰、保留/丢弃结果及总值。',{expression:'骰式，如1d20、2d20kh1+5',repeat:'重复次数，默认1',label:'检定/伤害/随机表简述'}],
 read_recent_tool_history:['按需读当前分支第4～6个较早工具回合；最近三轮已直接提供。',{}],
 [FREE_GATEWAY_TOOL_NAMES.fetch]:['Lightweight public page reader. Strip page chrome/tracking; return cleaned original text or query-matched original passages. No LLM summary. Use dedicated Bilibili/Xiaohongshu readers for those sites.',{}],
 [FREE_GATEWAY_TOOL_NAMES.resolve]:['Expand public URLs, strip common tracking parameters, follow redirects, return canonical URL when present. Use dedicated Bilibili/Xiaohongshu readers for those sites.',{}],
};

// Only audited model-facing prose. Keep every validation keyword and the
// server's original definitions intact, including UUID patterns and bounds.
export const compactChatTool = (tool: McpToolDefinition): McpToolDefinition => {
  const replacement = draft[tool.function.name]
  if (!replacement) return tool
  const [description, descriptions] = replacement
  const properties = tool.function.parameters.properties as Record<string, unknown> | undefined
  if (Object.keys(descriptions).some(key => !properties?.[key] || typeof properties[key] !== 'object' || Array.isArray(properties[key]))) return tool
  const nextProperties = { ...properties }
  for (const [key, value] of Object.entries(descriptions)) {
    nextProperties[key] = { ...(properties![key] as Record<string, unknown>), description: value }
  }
  return { ...tool, function: { ...tool.function, description, parameters: {
    ...tool.function.parameters, ...(properties ? { properties: nextProperties } : {}),
  } } }
}
export const compactChatTools = (tools: McpToolDefinition[]) => tools.map(compactChatTool)
