import type { McpToolDefinition } from './mcpTools'

export const DAILY_TOOL_NAMES = new Set([
  'roll_dice',
  'recent_timeline',
  'search_timeline',
  'add_timeline',
  'update_timeline',
  'read_todos',
  'add_todo',
  'complete_todo',
  'list_memos',
  'list_memo_tags',
  'add_memo',
  'update_memo',
  'delete_memo',
  'list_event_threads',
  'read_event_thread',
  'add_event_thread',
  'update_event_thread',
  'add_event_entry',
  'update_event_entry',
])

export const ARCHIVE_TOOL_NAMES = new Set([
  'list_wiki_tags',
  'add_wiki',
  'update_wiki',
  'list_archive_categories',
  'read_archives',
  'search_archives',
  'add_archive_category',
  'add_archive',
  'update_archive',
  'stash_list_folders',
  'stash_add_folder',
  'stash_read',
  'stash_add',
  'stash_update',
  'stash_comment',
])

export const DAILY_TOOL_GROUPS = {
  dice: new Set(['roll_dice']),
  timeline: new Set(['recent_timeline', 'search_timeline', 'add_timeline', 'update_timeline']),
  todo: new Set(['read_todos', 'add_todo', 'complete_todo']),
  memo: new Set(['list_memos', 'list_memo_tags', 'add_memo', 'update_memo', 'delete_memo']),
  event: new Set([
    'list_event_threads',
    'read_event_thread',
    'add_event_thread',
    'update_event_thread',
    'add_event_entry',
    'update_event_entry',
  ]),
} as const

export const ARCHIVE_TOOL_GROUPS = {
  wiki: new Set(['list_wiki_tags', 'add_wiki', 'update_wiki']),
  archive: new Set([
    'list_archive_categories',
    'read_archives',
    'search_archives',
    'add_archive_category',
    'add_archive',
    'update_archive',
  ]),
  stash: new Set([
    'stash_list_folders',
    'stash_add_folder',
    'stash_read',
    'stash_add',
    'stash_update',
    'stash_comment',
  ]),
} as const


export const DAILY_TOOL_ROUTER_NAME = 'daily_tool_router'
export const ARCHIVE_TOOL_ROUTER_NAME = 'archive_tool_router'

export type DailyToolGroup = keyof typeof DAILY_TOOL_GROUPS
export type ArchiveToolGroup = keyof typeof ARCHIVE_TOOL_GROUPS

const DAILY_TOOL_GROUP_KEYS: DailyToolGroup[] = ['dice', 'timeline', 'todo', 'memo', 'event']
const ARCHIVE_TOOL_GROUP_KEYS: ArchiveToolGroup[] = ['wiki', 'archive', 'stash']

const createToolGroupRouter = (
  name: string,
  description: string,
  groups: readonly string[],
  groupDescription: string,
): McpToolDefinition => ({
  type: 'function',
  function: {
    name,
    description,
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        groups: {
          type: 'array',
          minItems: 1,
          maxItems: groups.length,
          uniqueItems: true,
          items: { type: 'string', enum: [...groups] },
          description: groupDescription,
        },
        reason: {
          type: 'string',
          maxLength: 160,
          description: '为什么本轮需要这些工具组；简短说明即可。',
        },
      },
      required: ['groups'],
    },
  },
})

export const createDailyToolRouter = (groups: DailyToolGroup[] = DAILY_TOOL_GROUP_KEYS) => createToolGroupRouter(
  DAILY_TOOL_ROUTER_NAME,
  '开启本轮需要的日用工具组。可同时选择多个组；下一内部轮追加所选组的真实工具。dice=骰子；timeline=时间轴；todo=待办；memo=备忘录；event=事件线程。',
  groups,
  '需要展开的日用工具组，可一次选择多个。',
)

export const createArchiveToolRouter = (groups: ArchiveToolGroup[] = ARCHIVE_TOOL_GROUP_KEYS) => createToolGroupRouter(
  ARCHIVE_TOOL_ROUTER_NAME,
  '开启本轮需要的记档工具组。可同时选择多个组；下一内部轮追加所选组的真实工具。wiki=Wiki；archive=长期档案；stash=囤囤库。',
  groups,
  '需要展开的记档工具组，可一次选择多个。',
)

const parseToolGroupRouterArguments = <T extends string>(
  argumentsText: string,
  allowed: readonly T[],
): { groups: T[]; reason: string } => {
  try {
    const parsed = argumentsText.trim()
      ? JSON.parse(argumentsText) as { groups?: unknown; group?: unknown; reason?: unknown }
      : {}
    const raw = Array.isArray(parsed.groups)
      ? parsed.groups
      : typeof parsed.group === 'string'
        ? [parsed.group]
        : []
    const allowedSet = new Set<string>(allowed)
    const groups = [...new Set(raw)]
      .filter((value): value is T => typeof value === 'string' && allowedSet.has(value))
      .slice(0, allowed.length)
    return {
      groups,
      reason: typeof parsed.reason === 'string' ? parsed.reason.trim().slice(0, 160) : '',
    }
  } catch {
    return { groups: [], reason: '' }
  }
}

export const parseDailyToolRouterArguments = (argumentsText: string) =>
  parseToolGroupRouterArguments(argumentsText, DAILY_TOOL_GROUP_KEYS)

export const parseArchiveToolRouterArguments = (argumentsText: string) =>
  parseToolGroupRouterArguments(argumentsText, ARCHIVE_TOOL_GROUP_KEYS)

const selectToolGroups = <T extends string>(
  tools: McpToolDefinition[],
  groups: readonly T[],
  definitions: Record<T, ReadonlySet<string>>,
) => {
  const allowed = new Set(groups.flatMap((group) => [...definitions[group]]))
  return tools.filter((tool) => allowed.has(tool.function.name))
}

export const selectDailyToolGroups = (
  tools: McpToolDefinition[],
  groups: DailyToolGroup[],
) => selectToolGroups(tools, groups, DAILY_TOOL_GROUPS)

export const selectArchiveToolGroups = (
  tools: McpToolDefinition[],
  groups: ArchiveToolGroup[],
) => selectToolGroups(tools, groups, ARCHIVE_TOOL_GROUPS)

const unionMatchedGroups = <K extends string>(
  text: string,
  rules: ReadonlyArray<{ key: K; pattern: RegExp }>,
  groups: Record<K, ReadonlySet<string>>,
) => {
  const selected = new Set<string>()
  for (const rule of rules) {
    if (!rule.pattern.test(text)) continue
    for (const name of groups[rule.key]) selected.add(name)
  }
  return selected
}

export const selectDailyToolNamesForText = (text: string) => {
  const selected = unionMatchedGroups(
    text,
    [
      { key: 'dice', pattern: /(?:骰|掷|投|roll).{0,8}(?:骰|dice)|\bd\d+\b/iu },
      { key: 'timeline', pattern: /(?:时间轴|timeline|时间线|事件时间)/iu },
      { key: 'todo', pattern: /(?:待办|todo|任务清单|完成.{0,6}任务)/iu },
      { key: 'memo', pattern: /(?:备忘录|memo|便签|备忘)/iu },
      { key: 'event', pattern: /(?:事件线程|event\s*thread|事件记录|事件条目)/iu },
    ],
    DAILY_TOOL_GROUPS,
  )
  return selected.size > 0 ? selected : new Set(DAILY_TOOL_NAMES)
}

export const selectArchiveToolNamesForText = (text: string) => {
  const selected = unionMatchedGroups(
    text,
    [
      { key: 'wiki', pattern: /(?:Wiki|wiki|维基|人物卡|关系卡)/u },
      { key: 'archive', pattern: /(?:档案库|archive|归档|档案分类|长期档案)/iu },
      { key: 'stash', pattern: /(?:囤囤库|stash|收藏夹|资料囤积)/iu },
    ],
    ARCHIVE_TOOL_GROUPS,
  )
  return selected.size > 0 ? selected : new Set(ARCHIVE_TOOL_NAMES)
}

export const WEREAD_TOOL_NAMES = new Set([
  'weread_search',
  'weread_shelf',
  'weread_notebooks',
  'weread_book_notes',
  'weread_multi_book_notes',
  'weread_book_progress',
  'weread_reading_stats',
  'weread_companion_mark',
])

export const DIARY_TOOL_NAMES = new Set([
  'read_diary',
  'add_diary_entry',
  'add_diary_comment',
  'share_diary_entry',
  'set_diary_lock',
  'revise_own_diary',
])

export const LIBRARY_EDIT_TOOL_NAMES = new Set([
  'library_list',
  'library_find_in_file',
  'library_patch_file',
])

export const VEYR_SELF_READ_TOOL_NAME = 'read_veyr_self'

export const VEYR_SELF_TOOL_NAMES = new Set([
  VEYR_SELF_READ_TOOL_NAME,
  'read_veyr_self_profile',
  'update_veyr_self_profile',
  'list_intimacy_preferences',
  'upsert_intimacy_preference',
])

export const RSS_TOOL_NAMES = new Set([
  'rss_read',
  'podcast_transcript_read',
])

export const INTENT_GATED_TOOL_NAMES = new Set([
  'read_health_steps',
  'read_device_snapshot',
  'cli_set_self_alarm',
  ...WEREAD_TOOL_NAMES,
  ...DIARY_TOOL_NAMES,
  ...LIBRARY_EDIT_TOOL_NAMES,
  ...VEYR_SELF_TOOL_NAMES,
  ...RSS_TOOL_NAMES,
])

export type ChatIntentContextMessage = {
  content?: string
  toolNames?: string[]
}

const WEREAD_DIRECT_INTENT_RE =
  /(?:微信读书|WeRead|weread_|书架|读书笔记|阅读笔记|划线|阅读进度|阅读统计|阅读时长|读书时长|读了多久|读到哪(?:里|儿)?|最近读(?:了|过)|我的想法)/iu
const WEREAD_CONTEXT_RE = /(?:微信读书|WeRead|weread_)/iu

export const resolveIntentGatedToolNames = (
  text: string,
  context?: { recentMessages?: ChatIntentContextMessage[] },
) => {
  const normalized = text.trim()
  const selected = new Set<string>()
  const healthIntent =
    /(?:查|看|读|显示|告诉|确认|统计|同步).{0,12}(?:步数|走了多少步|HealthKit)/iu.test(normalized)
    || /(?:步数|走了多少步|HealthKit).{0,12}(?:多少|几步|数据|记录|情况|状态|吗|呢|如何|怎么样)/iu.test(normalized)
    || /(?:我)?(?:今天|昨日|昨天|本周|最近)?.{0,6}走了多少步/u.test(normalized)
  const deviceIntent =
    /(?:查|看|读|显示|告诉|确认|同步).{0,12}(?:位置|电量|充电|天气|设备状态|设备快照|到家|离家)/u.test(normalized)
    || /(?:位置|电量|充电|天气|设备状态|设备快照|到家|离家).{0,12}(?:多少|哪里|哪儿|怎样|如何|怎么样|状态|记录|数据|情况|了吗|吗|呢)/u.test(normalized)
    || /我(?:现在|目前)?在(?:哪里|哪儿)/u.test(normalized)
  const cliAlarmIntent =
    /(?:请|帮我?|让|安排|设置|计划|预约).{0,18}(?:CLI|命令行)?.{0,12}(?:自主行动|下一次唤醒|唤醒|调度|闹钟)/iu.test(normalized)
    || /(?:CLI|命令行).{0,18}(?:自主行动|下一次唤醒|唤醒|调度|闹钟).{0,10}(?:安排|设置|执行|开始|一下|吧|吗|呢|怎么)/iu.test(normalized)
    || /cli_set_self_alarm/iu.test(normalized)
  const wereadIntent =
    WEREAD_DIRECT_INTENT_RE.test(normalized)
    || (context?.recentMessages ?? []).slice(-4).some((message) =>
      WEREAD_CONTEXT_RE.test(message.content ?? '')
      || (message.toolNames ?? []).some((name) => WEREAD_TOOL_NAMES.has(name)),
    )
  const diaryIntent =
    /(?:日记本|写日记|日记|秘密日记|private.{0,6}日记|给.{0,12}日记.{0,8}留言|翻开.{0,8}日记|日记.{0,8}暗号)/iu.test(normalized)
  const libraryEditIntent =
    /(?:(?:改|修改|编辑|替换|增补|删(?:掉|除)?|更新|patch).{0,16}(?:资料库|文件|文档|JSON|CSV|Markdown|MD|世界书|配置)|(?:资料库|文件|文档|JSON|CSV|Markdown|MD|世界书|配置).{0,16}(?:改|修改|编辑|替换|增补|删(?:掉|除)?|更新|patch))/iu.test(normalized)
  const veyrSelfIntent =
    /(?:维尔自己|你的身体|你的形象|你喜欢|你偏好|维尔喜欢|维尔偏好|记(?:一下|住).{0,12}(?:偏好|喜欢|身体|形象)|kink|性癖|情色|色情|做爱|性爱|口交|阴茎|龟头|包皮|睾丸|精液|射精|棒棒|肉棒|喝奶)/iu.test(normalized)
    || (context?.recentMessages ?? []).slice(-4).some((message) =>
      (message.toolNames ?? []).some((name) => VEYR_SELF_TOOL_NAMES.has(name)),
    )
  const rssIntent =
    /(?:\bRSS\b|\bAtom\b|feed(?:\.xml)?|订阅源|播客|podcast|transcript|文字稿)/iu.test(normalized)
    || /https:\/\/[^\s]+\/(?:feed|rss|atom)(?:[/.?]|$)/iu.test(normalized)
    || (context?.recentMessages ?? []).slice(-4).some((message) =>
      (message.toolNames ?? []).some((name) => RSS_TOOL_NAMES.has(name)),
    )
  if (healthIntent) selected.add('read_health_steps')
  if (deviceIntent) selected.add('read_device_snapshot')
  if (cliAlarmIntent) selected.add('cli_set_self_alarm')
  if (wereadIntent) {
    for (const name of WEREAD_TOOL_NAMES) selected.add(name)
  }
  if (diaryIntent) {
    for (const name of DIARY_TOOL_NAMES) selected.add(name)
  }
  if (libraryEditIntent) {
    for (const name of LIBRARY_EDIT_TOOL_NAMES) selected.add(name)
  }
  if (veyrSelfIntent) {
    for (const name of VEYR_SELF_TOOL_NAMES) selected.add(name)
  }
  if (rssIntent) {
    for (const name of RSS_TOOL_NAMES) selected.add(name)
  }
  return new Set([...selected].filter((name) => INTENT_GATED_TOOL_NAMES.has(name)))
}
