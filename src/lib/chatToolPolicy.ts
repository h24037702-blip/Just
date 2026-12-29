import type { McpToolDefinition } from './mcpTools'
import { FREE_GATEWAY_TOOL_NAMES } from './freeGateway.ts'
import { DAILY_TOOL_GROUPS, ARCHIVE_TOOL_GROUPS, createDailyToolRouter, createArchiveToolRouter, selectDailyToolGroups, selectArchiveToolGroups, type DailyToolGroup, type ArchiveToolGroup } from './chatToolSelection.ts'
import { createSearchRouterTool, selectSearchSourceTools, SEARCH_SOURCE_TOOL_NAMES, type SearchSource } from './searchRouting.ts'
import { inferSpecialSourceFromText } from './specialSourceRouting.ts'

export const RESIDENT_SEARCH_NAMES = new Set(['web_search', 'search_wiki', 'read_wiki', 'library_search', 'library_read'])
export const RESIDENT_CHAT_TOOL_NAMES = new Set([
  ...RESIDENT_SEARCH_NAMES, 'roll_dice', 'search_memory', 'read_skill',
  'consult_voss', 'leave_voss_question', 'read_veyr_self',
  'search_image_assets', 'present_asset', 'generate_image', 'home_mcp',
  FREE_GATEWAY_TOOL_NAMES.fetch, FREE_GATEWAY_TOOL_NAMES.resolve,
])
export const HOME_MCP_TOOL_NAME = 'home_mcp'
export const isHomeTool = (name: string) => name.startsWith('ext_home__')
export const isGenericExternalTool = (name: string) =>
  name.startsWith('ext_') && !isHomeTool(name) && !name.startsWith('ext_veyr_gateway__')
export const requestsHomeMcp = (text: string) =>
  /(?:\bhome\s*mcp\b|\bplazmi\b|\bpz\b.{0,12}(?:社交|小家|邻居|社区)|(?:你|维尔|自己的|回|去|进|逛|看|经营|布置|打理).{0,8}(?:小家|家园)|(?:小家|家园).{0,8}(?:邻居|社区|社交|看看|布置|回去))/iu.test(text)
export const createHomeMcpTool = (): McpToolDefinition => ({
  type: 'function',
  function: {
    name: HOME_MCP_TOOL_NAME,
    description: 'AI 经营自己的小家、布置家园及参与社区生活的平台。按自身需要打开本轮 Home 真实工具；入口本身不执行家园操作。',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
  },
})
export const requestsImageRecovery = (text: string) =>
  /(?:(?:恢复|找回|补回|没出|未出|丢了|失败|超时|没显示|没保存|没收到|没入库).{0,20}(?:图|图片|画|生图)|(?:图|图片|画|生图).{0,20}(?:恢复|找回|补回|没出|未出|丢了|失败|超时|没显示|没保存|没收到|没入库)|recover[_\s]+(?:recent[_\s]+)?image|image.{0,10}(?:failed|timeout|missing))/iu.test(text)
export const requestsDice = (text: string) =>
  /(?:骰|掷骰|投骰|过(?:个|一下)?检定|(?:做|来|进行|投|掷|扔).{0,5}检定|\b(?:\d+)?d\d+\b|\broll\s+(?:a\s+)?(?:dice|die|check|\d+d\d+))/iu.test(text)
const action = /(?:查|找|看|读|翻|打开|列|显示|记录|记下|写|添加|新增|创建|更新|修改|编辑|删除|完成|保存|整理|统计|还有|怎么样|多少|哪些|什么|帮我|给我|一下|了吗|吗|呢)/u
export const directDailyGroups = (text: string): DailyToolGroup[] => {
  const groups: DailyToolGroup[] = []
  if (requestsDice(text)) groups.push('dice')
  if (action.test(text)) {
    if (/(?:时间轴|时间线|timeline|事件时间)/iu.test(text)) groups.push('timeline')
    if (/(?:待办|todo|任务清单|完成.{0,6}任务)/iu.test(text)) groups.push('todo')
    if (/(?:备忘录|memo|便签|备忘)/iu.test(text)) groups.push('memo')
    if (/(?:事件线程|event\s*thread|事件记录|事件条目)/iu.test(text)) groups.push('event')
  }
  return groups
}
export const directArchiveGroups = (text: string): ArchiveToolGroup[] => {
  const groups: ArchiveToolGroup[] = []
  if (/(?:写|新增|添加|创建|修改|编辑|更新|整理|标签|分类).{0,16}(?:wiki|维基|人物卡|关系卡)|(?:wiki|维基|人物卡|关系卡).{0,16}(?:写|新增|添加|创建|修改|编辑|更新|整理|标签|分类)/iu.test(text)) groups.push('wiki')
  if (action.test(text)) {
    if (/(?:档案库|\barchive\b|归档|档案分类|长期档案|记忆档案)/iu.test(text)) groups.push('archive')
    if (/(?:囤囤库|囤粮处|\bstash\b|收藏夹|资料囤积)/iu.test(text)) groups.push('stash')
  }
  return groups
}
export const remainingDailyGroups = (groups: DailyToolGroup[], full: boolean): DailyToolGroup[] =>
  (Object.keys(DAILY_TOOL_GROUPS) as DailyToolGroup[]).filter(g => !groups.includes(g) && !(full && g === 'dice'))
export const remainingArchiveGroups = (groups: ArchiveToolGroup[]): ArchiveToolGroup[] =>
  (Object.keys(ARCHIVE_TOOL_GROUPS) as ArchiveToolGroup[]).filter(g => !groups.includes(g))
export const orderChatTools = (tools: McpToolDefinition[]) =>
  [...new Map(tools.map(tool => [tool.function.name, tool])).values()].sort((a,b) =>
    Number(RESIDENT_CHAT_TOOL_NAMES.has(b.function.name)) - Number(RESIDENT_CHAT_TOOL_NAMES.has(a.function.name))
    || a.function.name.localeCompare(b.function.name))


export const selectDirectChatTools = (tools: McpToolDefinition[], text: string, options: {
  full: boolean; deep: boolean; daily: boolean; archive: boolean; library: boolean;
  searchSource: SearchSource | null; searchActive: boolean; freeGateIntent: boolean;
}) => {
  const dailyGroups = directDailyGroups(text)
  const archiveGroups = directArchiveGroups(text)
  const dailyTools = selectDailyToolGroups(tools, dailyGroups)
  const archiveTools = selectArchiveToolGroups(tools, archiveGroups)
  // A manual group toggle remains a fallback when natural-language routing is uncertain.
  const dailyRemaining = remainingDailyGroups(dailyGroups, options.full).filter(g => selectDailyToolGroups(tools, [g]).length)
  const archiveRemaining = remainingArchiveGroups(archiveGroups).filter(g => selectArchiveToolGroups(tools, [g]).length)
  const dailyRouter = options.daily && !dailyTools.length && dailyRemaining.length ? createDailyToolRouter(dailyRemaining) : null
  const archiveRouter = options.archive && !archiveTools.length && archiveRemaining.length ? createArchiveToolRouter(archiveRemaining) : null
  const searchTools: McpToolDefinition[] = []
  if (options.full || options.searchActive || options.deep || options.library || options.freeGateIntent) {
    searchTools.push(...tools.filter(t => RESIDENT_SEARCH_NAMES.has(t.function.name)))
  }
  if (options.library || options.searchSource === 'library') searchTools.push(...selectSearchSourceTools(tools, 'library'))
  if (options.searchSource === 'chat_archive') searchTools.push(...selectSearchSourceTools(tools, 'chat_archive'))
  const special = inferSpecialSourceFromText(text)
  const specialSourceTools = special && !options.freeGateIntent && (options.deep || /(?:查|搜|找|检索|读|看|链接|引用|推荐|给我|有没有|有哪些|出处|证据|\bdoi\b|\barxiv\b|\bpubmed\b)/iu.test(text))
    ? selectSearchSourceTools(tools, special) : []
  const directNames = new Set([...searchTools, ...specialSourceTools].map(t => t.function.name))
  const coldTools = tools.filter(t => !RESIDENT_SEARCH_NAMES.has(t.function.name) && !directNames.has(t.function.name))
  const deepSources = (['library','chat_archive','academic','ao3','free_gate'] as SearchSource[])
    .filter(source => coldTools.some(t => SEARCH_SOURCE_TOOL_NAMES[source].has(t.function.name)))
  const searchRouter = options.deep && !options.library && !specialSourceTools.length && !options.freeGateIntent && deepSources.length
    ? createSearchRouterTool(deepSources) : null
  const homeTools = tools.filter(t => isHomeTool(t.function.name))
  const directHome = requestsHomeMcp(text) ? homeTools : []
  const homeRouter = options.full && homeTools.length && !directHome.length ? createHomeMcpTool() : null
  return {
    dailyTools, archiveTools, dailyRouter, archiveRouter, searchTools, specialSourceTools,
    searchRouter, coldTools, homeTools, directHome, homeRouter,
  }
}
