import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  createArchiveToolRouter,
  createDailyToolRouter,
  parseArchiveToolRouterArguments,
  parseDailyToolRouterArguments,
  resolveIntentGatedToolNames,
  selectArchiveToolNamesForText,
  selectDailyToolNamesForText,
} from '../src/lib/chatToolSelection.ts'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const app = read('src/App.tsx')
const selection = read('src/lib/chatToolSelection.ts')
const chat = read('src/pages/ChatPage.tsx')
const inspector = read('src/storage/contextInspector.ts')
const diagnostics = read('src/lib/runtimeToolDiagnostics.ts')
const mainMcp = read('supabase/functions/hamster-mcp/index.ts')

const block = (name) => {
  const start = selection.indexOf(`const ${name} = new Set([`)
  assert.notEqual(start, -1, `missing ${name}`)
  const end = selection.indexOf('])', start)
  return selection.slice(start, end + 2)
}

test('daily and archive tool allowlists match the approved static groups', () => {
  const daily = block('DAILY_TOOL_NAMES')
  const archive = block('ARCHIVE_TOOL_NAMES')
  for (const name of [
    'roll_dice', 'recent_timeline', 'search_timeline', 'add_timeline', 'update_timeline',
    'read_todos', 'add_todo', 'complete_todo', 'list_memos', 'list_memo_tags',
    'add_memo', 'update_memo', 'delete_memo', 'list_event_threads', 'read_event_thread',
    'add_event_thread', 'update_event_thread', 'add_event_entry', 'update_event_entry',
  ]) assert.match(daily, new RegExp(`'${name}'`))
  for (const retired of [
    'list_trips', 'read_trip', 'add_trip', 'update_trip', 'write_trip_plan',
    'update_trip_stop', 'delete_trip_stop', 'add_travel_comment',
  ]) assert.doesNotMatch(daily, new RegExp(`'${retired}'`))
  for (const name of [
    'list_wiki_tags', 'add_wiki', 'update_wiki', 'list_archive_categories',
    'read_archives', 'search_archives', 'add_archive_category', 'add_archive',
    'update_archive', 'stash_list_folders', 'stash_add_folder', 'stash_read',
    'stash_add', 'stash_update', 'stash_comment',
  ]) assert.match(archive, new RegExp(`'${name}'`))
  for (const gated of ['read_health_steps', 'read_device_snapshot', 'cli_set_self_alarm']) {
    assert.doesNotMatch(daily, new RegExp(gated))
    assert.doesNotMatch(archive, new RegExp(gated))
  }
})

test('manual daily and archive groups narrow obvious turns without losing ambiguous fallback', () => {
  assert.deepEqual([...selectDailyToolNamesForText('把这个加到待办')].sort(), [
    'add_todo',
    'complete_todo',
    'read_todos',
  ])
  assert.deepEqual([...selectDailyToolNamesForText('掷一个 d20')], ['roll_dice'])
  assert.deepEqual([...selectArchiveToolNamesForText('把这个记进囤囤库')].sort(), [
    'stash_add',
    'stash_add_folder',
    'stash_comment',
    'stash_list_folders',
    'stash_read',
    'stash_update',
  ])
  assert.ok(selectDailyToolNamesForText('帮咪处理一下').size > 10)
  assert.ok(selectArchiveToolNamesForText('帮咪整理一下').size > 10)
})

test('daily and archive button routers have fixed compact schemas and support multiple groups', () => {
  const daily = createDailyToolRouter()
  const archive = createArchiveToolRouter()
  assert.equal(daily.function.name, 'daily_tool_router')
  assert.equal(archive.function.name, 'archive_tool_router')
  assert.deepEqual(
    parseDailyToolRouterArguments('{"groups":["timeline","memo","todo"]}').groups,
    ['timeline', 'memo', 'todo'],
  )
  assert.deepEqual(
    parseArchiveToolRouterArguments('{"groups":["wiki","stash"]}').groups,
    ['wiki', 'stash'],
  )
  assert.deepEqual(parseDailyToolRouterArguments('{"groups":["unknown"]}').groups, [])
  assert.match(JSON.stringify(daily.function.parameters), /dice/)
  assert.match(JSON.stringify(archive.function.parameters), /archive/)
})

test('special tools use narrow message intent gates', () => {
  assert.match(selection, /const resolveIntentGatedToolNames/u)
  assert.match(selection, /healthIntent/u)
  assert.match(selection, /deviceIntent/u)
  assert.match(selection, /cliAlarmIntent/u)
  assert.match(selection, /rssIntent/u)
  assert.match(app, /intentGatedToolNames = resolveIntentGatedToolNames\(content, \{[\s\S]*?recentMessages: recentIntentMessages/u)
  assert.match(app, /selectToolsByNames\(eligibleTools, intentGatedToolNames\)/u)

  const selected = (text) => [...resolveIntentGatedToolNames(text)]
  assert.deepEqual(selected('帮我查一下今天的步数'), ['read_health_steps'])
  assert.deepEqual(selected('HealthKit 里今天有多少步？'), ['read_health_steps'])
  assert.deepEqual(selected('我的设备电量还有多少？'), ['read_device_snapshot'])
  assert.deepEqual(selected('帮我安排 CLI 下一次唤醒'), ['cli_set_self_alarm'])
  assert.deepEqual(selected('读一下这个 RSS 订阅源'), ['rss_read', 'podcast_transcript_read'])
  assert.deepEqual(selected('这个播客有 transcript 吗'), ['rss_read', 'podcast_transcript_read'])
  assert.deepEqual(selected('今天步数真高，天气也很好。'), [])
  assert.deepEqual(selected('CLI 调度机制很有意思。'), [])
  assert.deepEqual(selected('到家以后记得写备忘录。'), [])
  assert.deepEqual(selected('今天听了点音乐。'), [])
})

test('chat controls reset both one-turn group toggles after send', () => {
  assert.match(chat, /label: '上下文'/u)
  assert.match(chat, /label: '检索'/u)
  assert.match(chat, /label: '记录'/u)
  assert.match(chat, /label: '提示'/u)
  assert.match(chat, /label: '来源精选'/u)
  assert.match(chat, /label: '外接'/u)
  assert.match(chat, /label: '日用'/u)
  assert.match(chat, /label: '记档'/u)
  assert.match(chat, /label: '界限'/u)
  assert.match(chat, /specialSourceEnabled: specialSourceToggle/u)
  assert.match(chat, /externalMcpEnabled: externalMcpToggle/u)
  assert.match(chat, /boundaryLayerEnabled: boundaryLayerToggle/u)
  assert.match(chat, /dailyToolsEnabled: dailyToolsToggle/u)
  assert.match(chat, /archiveToolsEnabled: archiveToolsToggle/u)
  assert.match(chat, /setSpecialSourceToggle\(false\)/u)
  assert.match(chat, /setExternalMcpToggle\(false\)/u)
  assert.match(chat, /setBoundaryLayerToggle\(true\)/u)
  assert.match(chat, /setDailyToolsToggle\(false\)/u)
  assert.match(chat, /setArchiveToolsToggle\(false\)/u)
  assert.doesNotMatch(chat, /toolsEnabled\?: boolean/u)
})

test('Context Inspector and runtime diagnostics expose exact group selections', () => {
  for (const field of [
    'dailyEnabled', 'archiveEnabled', 'searchEnabled', 'specialSourceEnabled', 'externalMcpEnabled', 'searchMode', 'searchReason', 'dailyToolNames',
    'archiveToolNames', 'searchToolNames', 'specialSourceToolNames', 'intentGatedToolNames',
    'archiveRecallToolNames', 'alwaysOnToolNames', 'finalToolNames',
  ]) assert.match(inspector, new RegExp(field))
  assert.match(chat, /意图门控：/u)
  assert.match(chat, /最终发送：/u)
  assert.match(diagnostics, /dailyToggle: boolean/u)
  assert.match(diagnostics, /archiveToggle: boolean/u)
  assert.doesNotMatch(diagnostics, /toolsToggle: boolean/u)
})

test('Timeline model-facing text describes dated traces rather than a second long-term memory', () => {
  assert.match(mainMcp, /Timeline 只表示按日期保存的事件记录/u)
  assert.doesNotMatch(mainMcp, /全端共享的长期记忆/u)
  assert.doesNotMatch(mainMcp, /默认 claude/u)
})
