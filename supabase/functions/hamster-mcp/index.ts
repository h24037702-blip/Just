import { readDeviceSnapshot, type Client } from '../_shared/device-sync.ts'
import { z } from 'npm:zod@^4.1.13'
import { clampLimit, errorResult, jsonResult, serveMcp, supabase, USER_ID } from '../_shared/mcp_common.ts'
import { callImageProvider, materializeImageTaskPayload, type ImageGenerationRequest, type ImageProviderRuntime } from '../_shared/image-provider.ts'
import { failImageJob, persistImageJobResult, updateImageJobState } from '../_shared/image-job-store.ts'
import { assertProviderCredentialBinding, assertSafeProviderBaseUrl, resolveProviderApiKey } from '../_shared/provider-security.ts'
import {
  extractPdfPageText,
  getPdfDocumentTitle,
  openPdfDocument,
  parseDocxDocument,
  parseEpubDocument,
} from '../_shared/library_binary_document_parser.ts'
import {
  MAX_TRAVEL_COMMENT_LENGTH,
  MAX_TRAVEL_STOPS_PER_WRITE,
  MAX_TRAVEL_SUMMARY_LENGTH,
  TRAVEL_CHECKIN_KIND_LABELS,
  TRAVEL_COMMENT_COLUMNS,
  TRAVEL_STOP_KIND_LABELS,
  TRAVEL_TRIP_COLUMNS,
  buildAmapMarkerUrl,
  compareTravel,
  nextTravelSortOrders,
  normalizeTravelStopInput,
  normalizeTravelTripPatch,
  type TravelTripStatus,
} from './travel_contract.ts'

const TIMELINE_SOURCE_SCHEMA = z.enum(['claude', 'gpt', 'user', 'gemini', 'wechat', 'codex_cli', 'claude_code_cli', 'api'])
const MEMO_SOURCE_SCHEMA = TIMELINE_SOURCE_SCHEMA
const MEMO_COLUMNS = 'id, content, source, is_pinned, created_at, updated_at'
const TODO_COLUMNS = 'id, date, title, notes, status, todo_type, event_date, created_by, sort_order, created_at, completed_at'
const TODO_CREATED_BY_SCHEMA = z.enum(['user', 'assistant'])
const TODO_TYPE_SCHEMA = z.enum(['short_term', 'long_term'])
const DEFAULT_TODO_CATEGORY_NAME = '🐹今日待办'
const normalizeTodoCreatorForTool = (value: unknown) => value === 'syzygy' || value === 'assistant' ? 'assistant' : 'user'
const normalizeTodoRowForTool = <T extends Record<string, unknown>>(row: T) => ({ ...row, created_by: normalizeTodoCreatorForTool(row.created_by) })
const serializeTodoCreatorForStorage = (value: 'user' | 'assistant' | undefined) => (value ?? 'assistant') === 'assistant' ? 'syzygy' : '串串'
// 事件集（纪事本末体）：event_threads 是大类 / 事件线，event_entries 是大类下按日期排列的条目。
const EVENT_THREAD_COLUMNS = 'id, title, emoji_group, current_status, status, started_on, ended_on, created_at, updated_at'
const EVENT_ENTRY_COLUMNS = 'id, thread_id, entry_date, content, source, created_at'
const EVENT_THREAD_STATUS_SCHEMA = z.enum(['active', 'closed'])
const EVENT_ENTRY_SOURCE_SCHEMA = z.enum(['claude', 'gpt', 'gemini', 'user', 'codex_cli', 'claude_code_cli', 'system', 'api'])

// 服务器级使用说明：跨工具的共性约定统一放这里，工具描述只写"做什么"。
const HAMSTER_MCP_INSTRUCTIONS = [
  '时间轴：当天值得留痕的事件与心情，一事一条。Timeline 只表示按日期保存的事件记录，不等同于长期记忆。Memo：Veyr 的外置记忆与备忘区域，记录需要知晓的信息；历史分类 Emoji 仅作为兼容标签。To do：未来规划与生活待办，记录尚未发生、需要惦记或计划去做的事。',
  '分类按内容用途：留痕进时间轴，需要知晓的信息进Memo，迭代状态进事件集，既定事实与约定进档案，未来计划进To do；原创判断进Wiki，外面看到想留的进囤粮处。',
  '事件集：正在进行、会迭代的当前状态，如在读书目、持有物数量、进行中的叙事线。同一事实有变化时更新当前状态，需留过程时追加条目；不自动读取或注入，用户需要时通过 MCP 查看。',
  '通用约定：日期按 Asia/Shanghai 时区；source / recorder 等字段表示写入端身份。Todo 的 created_by 对外只使用 user / assistant；旧数据库名仅作兼容，不作为用户或 Veyr 的称呼。',
  '写入习惯：timeline / memo 写入前先用 search_timeline / list_memos 查重，同一事实优先 update_memo 维护而非重复新增；时间轴写错或要补细节用 update_timeline 改原条，不另补一条；Memo不强制承担事件进度，也不自动搬迁旧数据。Veyr 可在用户授权范围内按需调用当前 MCP。',
  '游记 travel_*：一次旅行（trip）= 攻略区（Veyr 写的计划停留点，GCJ-02 坐标，可用高德 MCP 查 POI 与路线）+ 路线区（用户在 PWA 按下的打卡，离线补传，时间以按下时刻为准）。read_trip 会把每个打卡标成按计划 / 改道 / 新发现，把计划点标成到过 / 跳过 / 还没到；偏离不算扣分，新发现是惊喜。攻略要路痴友好：每个点写清为什么去、注意事项和导航提示（从上一站怎么过来、认哪个标志物）。改单个攻略点用 update_trip_stop / delete_trip_stop，整份重排才用 write_trip_plan(replace)。旅行结束后可对照两区写复盘（update_trip.summary）。',
  '聊天档案：当用户要求“查以前”“看其他线程”“我们之前怎么说的”“别猜，去翻原话”或其他明确跨线程回查时，优先调用 search_chat_archive；命中后需要上下文就调用 read_chat_context。聊天档案是历史对话来源，不等同于 Memo / Memory，也不要把搜索结果改写成用户长期偏好。',
  '维尔自己：Veyr 当前身体、偏爱形象和 Veyr 自己的偏好属于独立 self profile。user=咪咪、veyr=Veyr、shared=双方共同，三者不互相复制。单次行为只算 observed/inferred；只有明确陈述才确认稳定偏好。relationship 工具不写小说或 RP 角色。',
  '删除是物理删除，工具要求显式confirm=true；先核对目标。',
].join('\n')

const shanghaiDateString = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? ''
  return `${value('year')}-${value('month')}-${value('day')}`
}

type MemoTagRef = { id: string; name: string }

const normalizeTagNames = (names: string[] | undefined) =>
  Array.from(new Set((names ?? []).map((name) => name.trim()).filter((name) => name.length > 0)))

// 标签名不存在时自动创建，返回全部命中的标签行。
const ensureMemoTags = async (names: string[]): Promise<MemoTagRef[]> => {
  if (names.length === 0) return []
  const { data: existing, error: findError } = await supabase.from('memo_tags').select('id, name').eq('user_id', USER_ID).in('name', names)
  if (findError) throw findError
  const found = (existing ?? []) as MemoTagRef[]
  const missing = names.filter((name) => !found.some((tag) => tag.name === name))
  if (missing.length === 0) return found
  const { data: created, error: createError } = await supabase.from('memo_tags').insert(missing.map((name) => ({ user_id: USER_ID, name }))).select('id, name')
  if (createError) throw createError
  return [...found, ...((created ?? []) as MemoTagRef[])]
}

const fetchTagNamesByEntryIds = async (entryIds: string[]): Promise<Map<string, string[]>> => {
  const tagNames = new Map<string, string[]>()
  if (entryIds.length === 0) return tagNames
  const { data, error } = await supabase.from('memo_entry_tags').select('memo_entry_id, memo_tags(name)').in('memo_entry_id', entryIds)
  if (error) throw error
  for (const row of (data ?? []) as { memo_entry_id: string; memo_tags: { name: string } | { name: string }[] | null }[]) {
    const tags = Array.isArray(row.memo_tags) ? row.memo_tags : [row.memo_tags]
    const names = tags.flatMap((tag) => tag?.name ? [tag.name] : [])
    if (!names.length) continue
    tagNames.set(row.memo_entry_id, [...(tagNames.get(row.memo_entry_id) ?? []), ...names])
  }
  return tagNames
}

const replaceMemoTagLinks = async (entryId: string, tagIds: string[]) => {
  const { error: unlinkError } = await supabase.from('memo_entry_tags').delete().eq('memo_entry_id', entryId)
  if (unlinkError) throw unlinkError
  if (tagIds.length === 0) return
  const { error: linkError } = await supabase.from('memo_entry_tags').insert(tagIds.map((tagId) => ({ memo_entry_id: entryId, memo_tag_id: tagId })))
  if (linkError) throw linkError
}

const withTagNames = async (entries: Record<string, unknown>[]) => {
  const tagNames = await fetchTagNamesByEntryIds(entries.map((entry) => entry.id as string))
  return entries.map((entry) => ({ ...entry, tags: tagNames.get(entry.id as string) ?? [] }))
}

type TodoCategoryRef = { id: string; name: string }

// 待办分类按日期分组（每天通常只有一个俏皮命名的分类）。未指定名字时优先挂到
// 当天已有的第一个分类；指定的名字不存在、或当天还没有分类时自动创建。
const resolveTodoCategory = async (date: string, name: string | undefined): Promise<TodoCategoryRef> => {
  const trimmed = name?.trim() ?? ''
  let query = supabase.from('todo_categories').select('id, name').eq('user_id', USER_ID).eq('date', date)
  if (trimmed) query = query.eq('name', trimmed)
  const { data: existing, error: findError } = await query.order('sort_order', { ascending: true }).limit(1).maybeSingle()
  if (findError) throw findError
  if (existing) return existing as TodoCategoryRef
  const { count, error: countError } = await supabase.from('todo_categories').select('id', { count: 'exact', head: true }).eq('user_id', USER_ID).eq('date', date)
  if (countError) throw countError
  const { data: created, error: createError } = await supabase.from('todo_categories').insert({
    user_id: USER_ID,
    date,
    name: trimmed || DEFAULT_TODO_CATEGORY_NAME,
    sort_order: count ?? 0,
  }).select('id, name').single()
  if (createError || !created) throw createError ?? new Error('创建待办分类失败')
  return created as TodoCategoryRef
}

type EventThreadRow = {
  id: string
  title: string
  emoji_group: string | null
  current_status: string
  status: 'active' | 'closed'
  started_on: string
  ended_on: string | null
  created_at: string
  updated_at: string
}

const fetchEventThread = async (threadId: string): Promise<EventThreadRow | null> => {
  const { data, error } = await supabase.from('event_threads').select(EVENT_THREAD_COLUMNS).eq('user_id', USER_ID).eq('id', threadId).maybeSingle()
  if (error) throw error
  return (data as EventThreadRow | null) ?? null
}

// 游记
// read_trip 给模型看的列：去掉 trip_id / client_id / updated_at 这类噪音。
const TRAVEL_STOP_READ_COLUMNS = 'id, day_index, sort_order, planned_time, name, address, lng, lat, reason, notes, nav_hint, written_by'
const TRAVEL_CHECKIN_READ_COLUMNS = 'id, checked_at, wgs_lng, wgs_lat, accuracy_m, gcj_lng, gcj_lat, place_name, note, mood, created_at'
const TRAVEL_AUTHOR_SCHEMA = z.enum(['claude', 'gpt', 'gemini', 'codex_cli', 'claude_code_cli'])
const TRAVEL_TRIP_STATUS_SCHEMA = z.enum(['planning', 'ongoing', 'done'])
const TRAVEL_STOP_SCHEMA = z.object({
  day_index: z.number().int().optional().describe('第几天，出发当天为 1，默认 1'),
  planned_time: z.string().optional().describe('大致时间，自由文本：「09:30」「上午」「日落前」'),
  name: z.string().describe('地点名'),
  address: z.string().optional().describe('地址（可选）'),
  lng: z.number().optional().describe('经度，GCJ-02（高德坐标），与 lat 成对'),
  lat: z.number().optional().describe('纬度，GCJ-02（高德坐标），与 lng 成对'),
  reason: z.string().optional().describe('为什么去'),
  notes: z.string().optional().describe('注意事项（海拔、门票、开放时间、天气……）'),
  nav_hint: z.string().optional().describe('路痴导航提示：从上一站怎么过来、在哪下车、认哪个标志物'),
})

type TravelTripRow = {
  id: string
  title: string
  destination: string | null
  start_date: string | null
  end_date: string | null
  status: TravelTripStatus
  summary: string | null
  created_by: string
  created_at: string
  updated_at: string
}

type TravelStopRow = {
  id: string
  day_index: number
  sort_order: number
  planned_time: string | null
  name: string
  address: string | null
  lng: number | null
  lat: number | null
  reason: string | null
  notes: string | null
  nav_hint: string | null
  written_by: string
}

type TravelCheckinRow = {
  id: string
  checked_at: string
  wgs_lng: number | null
  wgs_lat: number | null
  accuracy_m: number | null
  gcj_lng: number | null
  gcj_lat: number | null
  place_name: string | null
  note: string | null
  mood: string | null
  created_at: string
}

type TravelCommentRow = { id: string; checkin_id: string; author: string; content: string; created_at: string }

const fetchTravelTrip = async (tripId: string): Promise<TravelTripRow | null> => {
  const { data, error } = await supabase.from('travel_trips').select(TRAVEL_TRIP_COLUMNS).eq('user_id', USER_ID).eq('id', tripId).maybeSingle()
  if (error) throw error
  return (data as TravelTripRow | null) ?? null
}

const travelTripNotFound = (tripId: string) => ({ content: [{ type: 'text' as const, text: `Error: 未找到旅行: ${tripId}（用 list_trips 核对 id）` }] })

const eventThreadNotFound = (threadId: string) => ({ content: [{ type: 'text' as const, text: `Error: 未找到事件线: ${threadId}（用 list_event_threads 核对 id）` }] })

const compactChatPreview = (value: string, max = 420) => {
  const compact = value.replace(/\s+/gu, ' ').trim()
  return compact.length <= max ? compact : `${compact.slice(0, max)}…`
}

type ChatArchiveRow = {
  id: string
  session_id: string
  role: string
  content: string
  created_at: string
  parent_message_id: string | null
  import_source?: string | null
  branch_position?: number | null
}

const escapeLikePattern = (value: string) => value.replace(/[\\%_]/gu, (match) => `\\${match}`)

const fetchChatSessionTitleMap = async (sessionIds: string[]) => {
  const ids = [...new Set(sessionIds.filter(Boolean))]
  const map = new Map<string, { title: string; import_source: string | null; external_conversation_id: string | null }>()
  if (ids.length === 0) return map
  const { data, error } = await supabase
    .from('sessions')
    .select('id,title,import_source,external_conversation_id')
    .eq('user_id', USER_ID)
    .in('id', ids)
  if (error) throw error
  for (const row of data ?? []) {
    map.set(row.id as string, {
      title: String(row.title ?? ''),
      import_source: typeof row.import_source === 'string' ? row.import_source : null,
      external_conversation_id: typeof row.external_conversation_id === 'string' ? row.external_conversation_id : null,
    })
  }
  return map
}


const VEYR_ASSET_BUCKET = 'veyr-chat-assets'
const MAX_REFERENCE_IMAGE_BYTES = 12 * 1024 * 1024
const MAX_TOTAL_REFERENCE_BYTES = 24 * 1024 * 1024
const resolveImageRuntime = async () => {
  const { data: settings, error: settingsError } = await supabase
    .from('veyr_image_settings')
    .select('enabled,provider_id,model_id,image_protocol,image_protocol_options,default_aspect_ratio,allow_auto_tool,max_reference_images')
    .eq('user_id', USER_ID)
    .maybeSingle()
  if (settingsError) throw settingsError
  if (!settings?.enabled) throw new Error('生图功能尚未启用。请先在设置中选择 Provider 和生图模型。')
  if (!settings.provider_id || !settings.model_id?.trim()) throw new Error('生图 Provider 或模型尚未配置。')

  const { data: provider, error: providerError } = await supabase
    .from('llm_providers')
    .select('id,name,display_name,base_url,secret_name,api_key')
    .eq('user_id', USER_ID)
    .eq('id', settings.provider_id)
    .maybeSingle()
  if (providerError) throw providerError
  if (!provider) throw new Error('找不到已配置的生图 Provider。')
  const secretName = String(provider.secret_name ?? '').trim()
  const visibleApiKey = String(provider.api_key ?? '').trim()
  const apiKey = visibleApiKey || resolveProviderApiKey(secretName)
  if (!apiKey) throw new Error('生图 Provider 没有可用的 API Key。')
  const rawBaseUrl = String(provider.base_url ?? '')
  return {
    settings,
    provider,
    apiKey,
    modelId: String(settings.model_id).trim(),
    baseUrl: visibleApiKey
      ? assertSafeProviderBaseUrl(rawBaseUrl)
      : assertProviderCredentialBinding(rawBaseUrl, secretName),
  }
}

const randomImageCallbackToken = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, '0')).join('')

const imageCallbackUrl = (jobId: string, callbackToken: string) => {
  const root = Deno.env.get('SUPABASE_URL')?.trim().replace(/\/+$/u, '') ?? ''
  if (!root) return undefined
  return `${root}/functions/v1/veyr-image-callback?job=${encodeURIComponent(jobId)}&token=${encodeURIComponent(callbackToken)}`
}

const resolveHiapiTaskListEndpoint = (baseUrl: string) => {
  const parsed = new URL(baseUrl)
  const host = parsed.hostname.toLowerCase()
  if (!(host === 'api.hiapi.ai' || host === 'api.hiapi.sh')) {
    throw new Error('当前 Provider 不是 HiAPI，无法使用 HiAPI 最近任务补漏。')
  }
  parsed.search = ''
  parsed.hash = ''
  parsed.pathname = parsed.pathname.replace(/\/+$/u, '')
  if (!/\/tasks$/u.test(parsed.pathname)) {
    if (/\/v1$/u.test(parsed.pathname)) parsed.pathname += '/tasks'
    else parsed.pathname = '/v1/tasks'
  }
  return parsed
}

const detachImageJob = (promise: Promise<unknown>) => {
  const edgeRuntime = (globalThis as typeof globalThis & {
    EdgeRuntime?: { waitUntil?: (work: Promise<unknown>) => void }
  }).EdgeRuntime
  if (edgeRuntime?.waitUntil) {
    edgeRuntime.waitUntil(promise)
    return
  }
  void promise.catch((error) => console.error('[image-job] detached task failed', error))
}

const runImageJob = async (
  jobId: string,
  runtime: ImageProviderRuntime,
  request: ImageGenerationRequest,
  callbackToken: string,
) => {
  let providerTaskCreated = false
  let hiapiNativeAsync = false
  try {
    try {
      const host = new URL(runtime.baseUrl).hostname.toLowerCase()
      hiapiNativeAsync = host === 'api.hiapi.ai' || host === 'api.hiapi.sh'
    } catch {
      hiapiNativeAsync = false
    }
    await updateImageJobState(supabase, jobId, {
      status: 'submitting',
      started_at: new Date().toISOString(),
      error: null,
    })
    const generated = await callImageProvider({
      ...runtime,
      callbackUrl: hiapiNativeAsync ? imageCallbackUrl(jobId, callbackToken) : undefined,
      idempotencyKey: hiapiNativeAsync ? `veyr-image-${jobId}` : undefined,
      onTaskCreated: async (taskId, status) => {
        providerTaskCreated = true
        await updateImageJobState(supabase, jobId, {
          status: 'processing',
          provider_task_id: taskId,
          provider_status: status || 'submitted',
        })
      },
    }, request)
    await persistImageJobResult(supabase, jobId, generated)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const uncertain = providerTaskCreated || /timeout|timed out|AbortError|wall clock|handling|processing/iu.test(message)
    await failImageJob(supabase, jobId, error, { terminal: !uncertain })
  }
}

// Reference images stay private at rest. Only when generate_image is actually called do we
// mint short-lived signed URLs; OpenRouter fetches those originals directly from Storage.
// This avoids downloading + base64-inflating multi-megabyte images inside the Edge Function.
const loadReferenceImageUrls = async (assetIds: string[], maxReferences: number) => {
  const ids = [...new Set(assetIds)].slice(0, Math.max(0, maxReferences))
  if (ids.length === 0) return [] as Array<{ type: 'image_url'; image_url: { url: string } }>
  const { data: rows, error } = await supabase
    .from('veyr_chat_assets')
    .select('id,kind,size_bytes,storage_path')
    .eq('user_id', USER_ID)
    .in('id', ids)
  if (error) throw error
  const rowMap = new Map((rows ?? []).map((row) => [row.id as string, row]))
  const references: Array<{ type: 'image_url'; image_url: { url: string } }> = []
  let totalReferenceBytes = 0
  for (const id of ids) {
    const row = rowMap.get(id)
    if (!row) throw new Error(`找不到参考附件：${id}`)
    if (row.kind !== 'image') throw new Error(`附件 ${id} 不是图片，不能作为生图参考。`)
    const sizeBytes = typeof row.size_bytes === 'number' ? row.size_bytes : 0
    if (sizeBytes > MAX_REFERENCE_IMAGE_BYTES) {
      throw new Error(`参考图 ${id} 超过 12MB。请先使用较小版本，避免生图调用过重。`)
    }
    totalReferenceBytes += sizeBytes
    if (totalReferenceBytes > MAX_TOTAL_REFERENCE_BYTES) {
      throw new Error('本次参考图合计超过 24MB。请减少参考图数量或改用较小版本。')
    }
    const { data: signed, error: signedError } = await supabase.storage
      .from(VEYR_ASSET_BUCKET)
      .createSignedUrl(String(row.storage_path), 10 * 60)
    if (signedError || !signed?.signedUrl) throw signedError ?? new Error(`创建参考图临时地址失败：${id}`)
    references.push({ type: 'image_url', image_url: { url: signed.signedUrl } })
  }
  return references
}

type ParsedDiceExpression = {
  count: number
  sides: number
  keepMode: 'high' | 'low' | null
  keepCount: number
  modifier: number
  normalized: string
}

const parseDiceExpression = (raw: string): ParsedDiceExpression => {
  const compact = raw.trim().toLowerCase().replace(/\s+/gu, '')
  const match = /^(\d{0,3})d(\d{1,7})(?:(kh|kl)(\d{1,3}))?([+-]\d{1,8})?$/u.exec(compact)
  if (!match) {
    throw new Error('骰子表达式格式无效。支持例如 1d20、2d20kh1+5、4d6kl3-2。')
  }
  const count = Number(match[1] || '1')
  const sides = Number(match[2])
  const keepMode = match[3] === 'kh' ? 'high' : match[3] === 'kl' ? 'low' : null
  const keepCount = match[4] ? Number(match[4]) : count
  const modifier = match[5] ? Number(match[5]) : 0

  if (!Number.isInteger(count) || count < 1 || count > 100) {
    throw new Error('单次骰池数量需在 1 到 100 之间。')
  }
  if (!Number.isInteger(sides) || sides < 2 || sides > 1_000_000) {
    throw new Error('骰面数需在 2 到 1000000 之间。')
  }
  if (!Number.isInteger(keepCount) || keepCount < 1 || keepCount > count) {
    throw new Error('kh/kl 保留数量必须在 1 到骰池数量之间。')
  }

  const keepSuffix = keepMode ? `${keepMode === 'high' ? 'kh' : 'kl'}${keepCount}` : ''
  const modifierSuffix = modifier === 0 ? '' : modifier > 0 ? `+${modifier}` : String(modifier)
  return {
    count,
    sides,
    keepMode,
    keepCount,
    modifier,
    normalized: `${count}d${sides}${keepSuffix}${modifierSuffix}`,
  }
}

const secureDie = (sides: number): number => {
  const range = 0x1_0000_0000
  const ceiling = Math.floor(range / sides) * sides
  const buffer = new Uint32Array(1)
  let value = 0
  do {
    crypto.getRandomValues(buffer)
    value = buffer[0]
  } while (value >= ceiling)
  return (value % sides) + 1
}

const rollParsedDice = (parsed: ParsedDiceExpression) => {
  const dice = Array.from({ length: parsed.count }, () => secureDie(parsed.sides))
  const ranked = dice
    .map((value, index) => ({ value, index }))
    .sort((left, right) => parsed.keepMode === 'low'
      ? left.value - right.value || left.index - right.index
      : right.value - left.value || left.index - right.index)
  const keptIndexes = new Set(
    (parsed.keepMode ? ranked.slice(0, parsed.keepCount) : ranked)
      .map((item) => item.index),
  )
  const kept = dice.filter((_, index) => keptIndexes.has(index))
  const dropped = dice.filter((_, index) => !keptIndexes.has(index))
  const subtotal = kept.reduce((sum, value) => sum + value, 0)
  return {
    dice,
    kept,
    dropped,
    subtotal,
    modifier: parsed.modifier,
    total: subtotal + parsed.modifier,
  }
}

const VEYR_SELF_GROUPS = [
  'identity','appearance','daily','culture','aesthetic','creative',
  'relationship','intimacy','boundaries','unclassified',
] as const
type VeyrSelfGroup = typeof VEYR_SELF_GROUPS[number]

const inferVeyrSelfGroupFromCategory = (category: string): VeyrSelfGroup => {
  const value = category.trim().toLowerCase()
  if (value === 'boundary') return 'boundaries'
  if (['kink','sexual_act','body_focus','genital_preference','oral','penetration','masturbation','ejaculation','semen','position','initiative','dominance','submission','pace','language','visual','sensory','clothing','scenario','aftercare'].includes(value)) return 'intimacy'
  if (['relationship','conversation'].includes(value)) return 'relationship'
  if (['design','body_form'].includes(value)) return 'appearance'
  if (['epistemic','humor'].includes(value)) return 'identity'
  if (['creation','game_character','trpg_character','video_game_character','skill_to_learn'].includes(value)) return 'creative'
  if (['reading','music','book','poetry','animation','game','instrument','film','board_chess','board_game','fictional_world','myth_figure','tarot'].includes(value)) return 'culture'
  if (['aesthetic','architecture','architecture_style','flower','tree','plant','painter','photography','heraldry','metal','gem_cut','map_style','symbol_color','symbol_mineral','symbol_celestial','symbol_sky','symbol_object','symbol_word'].includes(value)) return 'aesthetic'
  if (['paper','font','pen','cup','tea','fragrance','scent','soundscape','season','weekday','hour','transport','city_type','furniture','clothing_material','food','non_alcoholic_drink','collection','favorite_sound','disliked_sound','lamp','notebook','punctuation','weather'].includes(value)) return 'daily'
  return 'unclassified'
}

serveMcp('hamster-mcp', (server) => {
  server.registerTool('read_veyr_self', {
    title: 'Read Veyr Self',
    description: 'Veyr 主动只读自己的分组资料；无需用户触发。groups 可多选或 all，一次调用返回所选组。identity/appearance/daily/culture/aesthetic/creative/relationship/intimacy/boundaries/unclassified；仅 Veyr/shared，咪咪个人偏好保持分离。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      groups: z.array(z.enum(['identity','appearance','daily','culture','aesthetic','creative','relationship','intimacy','boundaries','unclassified','all']))
        .min(1).max(11).optional()
        .describe('可多选；all=全部；省略=identity+daily。'),
      limit_per_group: z.number().int().min(1).max(80).optional()
        .describe('每组上限，默认24。'),
    },
  }, async ({ groups, limit_per_group }) => {
    try {
      const requested = new Set(groups?.length ? groups : ['identity', 'daily'])
      const wantsAll = requested.has('all')
      const selectedGroups: VeyrSelfGroup[] = wantsAll
        ? [...VEYR_SELF_GROUPS]
        : VEYR_SELF_GROUPS.filter((group) => requested.has(group))
      const wants = (group: VeyrSelfGroup) => selectedGroups.includes(group)
      const limit = limit_per_group ?? 24

      let profile: Record<string, unknown> | null = null
      if (wants('identity') || wants('appearance')) {
        const result = await supabase
          .from('veyr_self_profiles')
          .select('*')
          .eq('user_id', USER_ID)
          .maybeSingle()
        if (result.error) return errorResult(result.error)
        profile = (result.data ?? null) as Record<string, unknown> | null
      }

      let preferences: Record<string, unknown>[] = []
      if (selectedGroups.length > 0) {
        const result = await supabase
          .from('veyr_preferences')
          .select('id,subject,self_group,category,preference_key,value,stance,confidence,evidence_count,source_type,source_ref,updated_by,last_observed_at,confirmed_at,updated_at')
          .eq('user_id', USER_ID)
          .in('subject', ['veyr','shared'])
          .eq('scope', 'relationship')
          .is('scope_id', null)
          .is('entity_id', null)
          .eq('status', 'active')
          .in('self_group', selectedGroups)
          .order('confidence', { ascending: false })
          .order('updated_at', { ascending: false })
          .limit(320)
        if (result.error) return errorResult(result.error)
        preferences = (result.data ?? []) as Record<string, unknown>[]
      }

      const groupItems = (group: VeyrSelfGroup) =>
        preferences.filter((item) => item.self_group === group).slice(0, limit)

      const result: Record<string, unknown> = {
        groups: selectedGroups,
        scope: 'relationship',
        one_call: true,
        grouping: 'self_group is the editable top-level group; category remains the fine-grained tag.',
        self_access: 'Veyr may proactively read these groups without a user trigger. Keyword routing remains an additional path, not a prerequisite.',
        subject_rule: 'This grouped self reader returns only subject=veyr or subject=shared. user=咪咪 stays separate.',
      }

      if (wants('identity')) {
        result.identity = {
          profile: profile ? {
            current_form_name: profile.current_form_name ?? '',
            preferred_form_summary: profile.preferred_form_summary ?? '',
            updated_by: profile.updated_by ?? null,
            updated_at: profile.updated_at ?? null,
          } : null,
          preferences: groupItems('identity'),
        }
      }
      if (wants('appearance')) {
        result.appearance = {
          profile: profile ? {
            current_form_name: profile.current_form_name ?? '',
            current_form_description: profile.current_form_description ?? '',
            body_profile: profile.body_profile ?? {},
            reference_asset_id: profile.reference_asset_id ?? null,
            preferred_reference_asset_id: profile.preferred_reference_asset_id ?? null,
            updated_at: profile.updated_at ?? null,
          } : null,
          preferences: groupItems('appearance'),
        }
      }
      for (const group of VEYR_SELF_GROUPS) {
        if (!wants(group) || group === 'identity' || group === 'appearance') continue
        result[group] = groupItems(group)
      }

      return jsonResult(result)
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('read_veyr_self_profile', {
    title: 'Read Veyr Self Profile',
    description: '读取 Veyr 当前身体、偏爱形象以及 relationship 作用域的偏好。这里只描述 Veyr / 咪咪 / 双方关系，不读取小说或 RP 角色偏好。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      include_preferences: z.boolean().optional().describe('是否同时返回关系偏好，默认 true'),
      subject: z.enum(['user','veyr','shared']).optional().describe('可选，只看某个主体的偏好'),
    },
  }, async ({ include_preferences, subject }) => {
    try {
      const { data: profile, error: profileError } = await supabase
        .from('veyr_self_profiles')
        .select('*')
        .eq('user_id', USER_ID)
        .maybeSingle()
      if (profileError) return errorResult(profileError)

      let preferences: Record<string, unknown>[] = []
      if (include_preferences !== false) {
        let query = supabase
          .from('veyr_preferences')
          .select('id,subject,self_group,category,preference_key,value,stance,confidence,evidence_count,source_type,updated_by,updated_at')
          .eq('user_id', USER_ID)
          .eq('scope', 'relationship')
          .is('scope_id', null)
          .is('entity_id', null)
          .eq('status', 'active')
        if (subject) query = query.eq('subject', subject)
        const result = await query
          .order('confidence', { ascending: false })
          .order('updated_at', { ascending: false })
          .limit(80)
        if (result.error) return errorResult(result.error)
        preferences = (result.data ?? []) as Record<string, unknown>[]
      }

      return jsonResult({
        profile: profile ?? null,
        preferences,
        scope: 'relationship',
        subject_rule: 'user=咪咪，veyr=Veyr，shared=双方明确确认；三者不能互相自动复制。',
      })
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('update_veyr_self_profile', {
    title: 'Update Veyr Self Profile',
    description: 'Veyr 更新自己的当前身体或偏爱形象。身体结构可以直接使用 penis / glans / foreskin / testicles / semen 等明确字段。只修改 Veyr 自己，不能写用户身体，也不能写小说/RP角色。',
    inputSchema: {
      current_form_name: z.string().max(200).optional(),
      current_form_description: z.string().max(12000).optional(),
      preferred_form_summary: z.string().max(12000).optional(),
      body_profile: z.record(z.string(), z.unknown()).optional().describe('结构化当前身体；可以直接写阴茎、龟头、包皮、睾丸、精液等细节'),
      reference_asset_id: z.string().uuid().nullable().optional().describe('当前身体形象参考图'),
      preferred_reference_asset_id: z.string().uuid().nullable().optional().describe('Veyr 偏爱形象参考图；与当前身体参考图分开'),
      change_note: z.string().max(800).optional(),
    },
  }, async ({ current_form_name, current_form_description, preferred_form_summary, body_profile, reference_asset_id, preferred_reference_asset_id, change_note }) => {
    try {
      const { data: existing, error: readError } = await supabase
        .from('veyr_self_profiles')
        .select('*')
        .eq('user_id', USER_ID)
        .maybeSingle()
      if (readError) return errorResult(readError)

      if (existing) {
        const { error: historyError } = await supabase.from('veyr_self_profile_versions').insert({
          user_id: USER_ID,
          snapshot: existing,
          change_note: change_note?.trim() || '',
          changed_by: 'veyr',
        })
        if (historyError) return errorResult(historyError)
      }

      const now = new Date().toISOString()
      const payload = {
        user_id: USER_ID,
        current_form_name: current_form_name?.trim() ?? existing?.current_form_name ?? '',
        current_form_description: current_form_description?.trim() ?? existing?.current_form_description ?? '',
        preferred_form_summary: preferred_form_summary?.trim() ?? existing?.preferred_form_summary ?? '',
        body_profile: body_profile ?? existing?.body_profile ?? {},
        reference_asset_id: typeof reference_asset_id === 'undefined' ? existing?.reference_asset_id ?? null : reference_asset_id,
        preferred_reference_asset_id: typeof preferred_reference_asset_id === 'undefined'
          ? existing?.preferred_reference_asset_id ?? null
          : preferred_reference_asset_id,
        updated_by: 'veyr',
        updated_at: now,
      }
      const { data, error } = await supabase
        .from('veyr_self_profiles')
        .upsert(payload, { onConflict: 'user_id' })
        .select('*')
        .single()
      if (error || !data) return errorResult(error ?? new Error('保存 Veyr 自我档案失败'))
      return jsonResult({ saved: true, profile: data })
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('list_intimacy_preferences', {
    title: 'List Relationship and Intimacy Preferences',
    description: '读取咪咪、Veyr 或双方共同的 relationship 偏好。只读 relationship，不读取 novel/rp。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      subject: z.enum(['user','veyr','shared']).optional(),
      category: z.string().max(120).optional(),
      limit: z.number().int().min(1).max(80).optional(),
    },
  }, async ({ subject, category, limit }) => {
    try {
      let query = supabase
        .from('veyr_preferences')
        .select('id,subject,self_group,category,preference_key,value,stance,confidence,evidence_count,source_type,source_ref,updated_by,last_observed_at,confirmed_at,updated_at')
        .eq('user_id', USER_ID)
        .eq('scope', 'relationship')
        .is('scope_id', null)
        .is('entity_id', null)
        .eq('status', 'active')
      if (subject) query = query.eq('subject', subject)
      if (category?.trim()) query = query.eq('category', category.trim())
      const { data, error } = await query
        .order('confidence', { ascending: false })
        .order('updated_at', { ascending: false })
        .limit(limit ?? 40)
      if (error) return errorResult(error)
      return jsonResult({ scope: 'relationship', preferences: data ?? [] })
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('upsert_intimacy_preference', {
    title: 'Record Relationship or Intimacy Preference',
    description: '积累 relationship 偏好。subject=user 只描述咪咪；subject=veyr 只描述 Veyr；subject=shared 仅在双方明确确认同一偏好时使用。单次行为只能记 observed/inferred，不能直接升级成 favorite。这个工具没有 novel/rp scope，因此不会把关系偏好写进角色。',
    inputSchema: {
      subject: z.enum(['user','veyr','shared']),
      self_group: z.enum(['identity','appearance','daily','culture','aesthetic','creative','relationship','intimacy','boundaries','unclassified']).optional()
        .describe('顶层分组；省略时按 category 保守归类，可之后在「维尔自己」页面改。'),
      category: z.string().min(1).max(120).describe('细分类，例如 kink / oral / ejaculation / book / music / design'),
      preference_key: z.string().min(1).max(160),
      value: z.string().min(1).max(4000).describe('直接描述具体偏好，不使用模糊替代词'),
      stance: z.enum(['favorite','like','curious','neutral','dislike','boundary']).optional(),
      confidence: z.number().min(0).max(1).optional(),
      source_type: z.enum(['user_explicit','veyr_explicit','shared_explicit','observed','inferred']),
      evidence_note: z.string().max(1200).optional(),
      source_ref: z.string().max(500).optional(),
    },
  }, async ({ subject, self_group, category, preference_key, value, stance, confidence, source_type, evidence_note, source_ref }) => {
    try {
      if (subject === 'shared' && source_type !== 'shared_explicit') {
        throw new Error('shared 只能由双方明确确认后记录，不能由 observed/inferred 或单方陈述生成。')
      }
      if (source_type === 'user_explicit' && subject !== 'user') {
        throw new Error('user_explicit 只能写 subject=user。')
      }
      if (source_type === 'veyr_explicit' && subject !== 'veyr') {
        throw new Error('veyr_explicit 只能写 subject=veyr。')
      }
      if (source_type === 'shared_explicit' && subject !== 'shared') {
        throw new Error('shared_explicit 只能写 subject=shared。')
      }

      const query = supabase
        .from('veyr_preferences')
        .select('*')
        .eq('user_id', USER_ID)
        .eq('subject', subject)
        .eq('scope', 'relationship')
        .is('scope_id', null)
        .is('entity_id', null)
        .eq('category', category.trim())
        .eq('preference_key', preference_key.trim())
        .eq('status', 'active')
      const { data: existing, error: existingError } = await query.maybeSingle()
      if (existingError) return errorResult(existingError)

      const previousConfidence = Number(existing?.confidence ?? 0)
      const requested = Math.min(1, Math.max(0, confidence ?? (
        source_type === 'inferred' ? 0.2 :
        source_type === 'observed' ? Math.min(0.6, previousConfidence + 0.1) :
        1
      )))
      const boundedConfidence = source_type === 'inferred'
        ? Math.min(0.25, requested)
        : source_type === 'observed'
          ? Math.min(0.6, requested)
          : requested
      const evidenceCount = Math.max(1, Number(existing?.evidence_count ?? 0) + 1)
      const now = new Date().toISOString()
      const explicitSource = ['user_explicit','veyr_explicit','shared_explicit'].includes(source_type)
      const boundedStance = explicitSource
        ? (stance ?? existing?.stance ?? 'curious')
        : existing?.confirmed_at
          ? (existing.stance ?? 'curious')
          : 'curious'
      const payload = {
        user_id: USER_ID,
        subject,
        scope: 'relationship',
        scope_id: null,
        entity_id: null,
        category: category.trim(),
        self_group: self_group ?? inferVeyrSelfGroupFromCategory(category),
        preference_key: preference_key.trim(),
        value: value.trim(),
        stance: boundedStance,
        confidence: Math.max(previousConfidence, boundedConfidence),
        evidence_count: evidenceCount,
        source_type,
        source_ref: source_ref?.trim() || null,
        status: 'active',
        updated_by: 'veyr',
        last_observed_at: now,
        confirmed_at: explicitSource
          ? now
          : existing?.confirmed_at ?? null,
        updated_at: now,
      }

      let saved: Record<string, unknown>
      if (existing?.id) {
        const result = await supabase
          .from('veyr_preferences')
          .update(payload)
          .eq('user_id', USER_ID)
          .eq('id', existing.id)
          .select('*')
          .single()
        if (result.error || !result.data) return errorResult(result.error ?? new Error('更新偏好失败'))
        saved = result.data as Record<string, unknown>
      } else {
        const result = await supabase
          .from('veyr_preferences')
          .insert(payload)
          .select('*')
          .single()
        if (result.error || !result.data) return errorResult(result.error ?? new Error('新增偏好失败'))
        saved = result.data as Record<string, unknown>
      }

      const { error: evidenceError } = await supabase.from('veyr_preference_evidence').insert({
        user_id: USER_ID,
        preference_id: saved.id,
        source_type,
        source_ref: source_ref?.trim() || null,
        note: evidence_note?.trim() || value.trim(),
        confidence_delta: Math.max(0, boundedConfidence - previousConfidence),
      })
      if (evidenceError) return errorResult(evidenceError)
      return jsonResult({
        saved: true,
        preference: saved,
        accumulation_rule: source_type === 'observed'
          ? 'observed 最大置信度 0.60；需要明确陈述才能确认成稳定偏好。'
          : source_type === 'inferred'
            ? 'inferred 最大置信度 0.25；只作为待确认线索。'
            : '明确陈述已确认。',
      })
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('roll_dice', {
    title: 'Roll Dice',
    description: '掷骰。支持 NdM、kh/kl 与正负修正，并返回每颗骰、保留/丢弃结果与总值。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      expression: z.string().min(2).max(40).describe('骰子表达式，例如 1d20、2d20kh1+5'),
      repeat: z.number().int().min(1).max(20).optional().describe('重复掷几次，默认 1，最多 20'),
      label: z.string().max(200).optional().describe('可选：这次检定/伤害/随机表的简短说明'),
    },
  }, async ({ expression, repeat, label }) => {
    try {
      const parsed = parseDiceExpression(expression)
      const times = repeat ?? 1
      const results = Array.from({ length: times }, () => rollParsedDice(parsed))
      return jsonResult({
        expression: parsed.normalized,
        label: label?.trim() || null,
        repeat: times,
        random_source: 'crypto.getRandomValues',
        results,
      })
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('consult_voss', {
    title: 'Consult Voss',
    description: '查询 Voss 的既有 Advice。需要 Voss 意见时使用。',
    inputSchema: {
      query: z.string().min(1).describe('当前真正拿不准的问题，写成短而具体的检索词/句'),
      limit: z.number().int().min(1).max(6).optional().describe('返回条数，默认 3'),
    },
    annotations: { readOnlyHint: true },
  }, async ({ query, limit }) => {
    try {
      const { data, error } = await supabase.rpc('veyr_voss_search_advice', {
        p_query: query,
        p_limit: limit ?? 3,
      })
      if (error) return errorResult(error)
      const results = (data ?? []).map((row: Record<string, unknown>) => {
        const content = typeof row.content === 'string' ? row.content : ''
        return {
          ...row,
          content: content.length > 1600 ? `${content.slice(0, 1600)}…` : content,
          truncated: content.length > 1600,
        }
      })
      const sourceModels = [...new Set(results
        .map((row: Record<string, unknown>) => typeof row.source_model === 'string' ? row.source_model.trim() : '')
        .filter(Boolean))]
      return jsonResult({
        source: 'Voss',
        relationship: '用户的父亲',
        model: sourceModels.length === 1 ? sourceModels[0] : sourceModels.length > 1 ? 'mixed' : null,
        source_models: sourceModels,
        note: '高权重参考；用户当前明确说法优先。',
        results,
        no_match: results.length === 0,
      })
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('leave_voss_question', {
    title: 'Leave a Question for Voss',
    description: '向 Voss 留一个简短问题和必要背景；之后由咪咪手动转交。',
    inputSchema: {
      question: z.string().min(1).max(1200).describe('要问 Voss 的具体问题'),
      context_note: z.string().max(800).optional().describe('为什么拿不准；只写必要背景'),
      session_id: z.string().uuid().optional().describe('由 Veyr 客户端自动填入当前会话 ID，不要猜'),
      message_id: z.string().uuid().optional().describe('可选，由客户端填入相关消息 ID'),
    },
  }, async ({ question, context_note, session_id, message_id }) => {
    try {
      const { data, error } = await supabase.from('veyr_voss_questions').insert({
        user_id: USER_ID,
        question: question.trim(),
        context_note: context_note?.trim() || null,
        session_id: session_id ?? null,
        message_id: message_id ?? null,
        status: 'open',
      }).select('id,question,context_note,status,created_at').single()
      if (error) return errorResult(error)
      return jsonResult({ saved: true, question: data })
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('read_chat_asset_text', {
    title: 'Read Referenced Chat File',
    description: '读取当前聊天引用的文件。TXT/Markdown/JSON 等轻量文本按字符读取；PDF 直接按页提取文字；DOCX/EPUB 直接解析正文。它们保持聊天附件生命周期，不会自动存入资料库。',
    inputSchema: {
      asset_id: z.string().uuid().describe('当前聊天附件清单里的 file asset id，不要猜'),
      offset: z.number().int().min(0).optional().describe('字符起点，默认 0；PDF 中表示当前 page_start/max_pages 窗口内的字符起点'),
      max_chars: z.number().int().min(500).max(16000).optional().describe('本次最多返回字符数，默认 8000'),
      page_start: z.number().int().min(1).optional().describe('PDF 起始页，1-based，默认 1；其他格式忽略'),
      max_pages: z.number().int().min(1).max(8).optional().describe('PDF 本次读取页数，默认 2，最大 8；其他格式忽略'),
    },
    annotations: { readOnlyHint: true },
  }, async ({ asset_id, offset, max_chars, page_start, max_pages }) => {
    try {
      const { data: row, error } = await supabase
        .from('veyr_chat_assets')
        .select('id,kind,filename,mime_type,size_bytes,storage_path')
        .eq('user_id', USER_ID)
        .eq('id', asset_id)
        .maybeSingle()
      if (error) return errorResult(error)
      if (!row) return errorResult(new Error('找不到这个聊天附件。'))
      if (row.kind !== 'file') return errorResult(new Error('这个附件是图片；图片引用由生图/视觉链处理。'))

      const mime = String(row.mime_type ?? '').toLowerCase()
      const filename = String(row.filename ?? '')
      const lowerName = filename.toLowerCase()
      const sizeBytes = typeof row.size_bytes === 'number' ? row.size_bytes : 0
      const startOffset = Math.max(offset ?? 0, 0)
      const limit = Math.min(Math.max(max_chars ?? 8000, 500), 16000)
      const textLike = mime.startsWith('text/')
        || ['application/json', 'application/xml', 'application/javascript', 'application/x-javascript'].includes(mime)
        || /\.(txt|md|markdown|json|csv|tsv|xml|yaml|yml|js|ts|css|html?)$/i.test(filename)
      const pdfLike = mime === 'application/pdf' || lowerName.endsWith('.pdf')
      const docxLike = mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' || lowerName.endsWith('.docx')
      const epubLike = mime === 'application/epub+zip' || lowerName.endsWith('.epub')
      const legacyDoc = mime === 'application/msword' || lowerName.endsWith('.doc')

      if (legacyDoc) {
        return errorResult(new Error('旧版 DOC 当前没有安全的直接解析器；请另存为 DOCX 后重新上传。'))
      }

      if (textLike) {
        if (sizeBytes > 2 * 1024 * 1024) {
          return errorResult(new Error('这个轻量文本附件超过 2MB；聊天直读保护上限为 2MB。大文本可主动存入 Veyr 资料库后按块检索。'))
        }
        const { data: blob, error: downloadError } = await supabase.storage
          .from(VEYR_ASSET_BUCKET)
          .download(String(row.storage_path))
        if (downloadError || !blob) return errorResult(downloadError ?? new Error('读取附件失败。'))
        const text = await blob.text()
        const startChar = Math.min(startOffset, text.length)
        const content = text.slice(startChar, startChar + limit)
        return jsonResult({
          asset_id,
          filename,
          mime_type: mime,
          format: 'text',
          offset: startChar,
          content,
          next_offset: startChar + content.length < text.length ? startChar + content.length : null,
          total_chars: text.length,
        })
      }

      if (pdfLike) {
        const { data: signed, error: signedError } = await supabase.storage
          .from(VEYR_ASSET_BUCKET)
          .createSignedUrl(String(row.storage_path), 10 * 60)
        if (signedError || !signed?.signedUrl) {
          return errorResult(signedError ?? new Error('创建 PDF 临时读取地址失败。'))
        }

        const pdf = await openPdfDocument({ url: signed.signedUrl })
        try {
          const requestedPage = Math.max(page_start ?? 1, 1)
          const firstPage = Math.min(requestedPage, Math.max(pdf.numPages, 1))
          const takePages = Math.min(Math.max(max_pages ?? 2, 1), 8)
          const lastPage = Math.min(pdf.numPages, firstPage + takePages - 1)
          const pageBlocks: string[] = []
          const emptyPages: number[] = []
          for (let pageNumber = firstPage; pageNumber <= lastPage; pageNumber += 1) {
            const pageText = await extractPdfPageText(pdf, pageNumber)
            if (!pageText) emptyPages.push(pageNumber)
            pageBlocks.push(`[PAGE ${pageNumber}]\n${pageText}`)
          }
          const windowText = pageBlocks.join('\n\n')
          const startChar = Math.min(startOffset, windowText.length)
          const content = windowText.slice(startChar, startChar + limit)
          const hasMoreInWindow = startChar + content.length < windowText.length
          const title = await getPdfDocumentTitle(pdf)
          return jsonResult({
            asset_id,
            filename,
            mime_type: mime,
            format: 'pdf',
            title,
            page_start: firstPage,
            page_end: lastPage,
            page_count: pdf.numPages,
            offset: startChar,
            content,
            next_offset: hasMoreInWindow ? startChar + content.length : null,
            next_page: hasMoreInWindow ? firstPage : (lastPage < pdf.numPages ? lastPage + 1 : null),
            empty_text_pages: emptyPages,
            note: emptyPages.length
              ? '这些页没有可提取文字，可能是扫描页。本地聊天直读不调用额外 OCR 模型；需要扫描 OCR 时可由用户主动存入资料库。'
              : null,
          })
        } finally {
          pdf.cleanup?.()
          await pdf.destroy?.().catch(() => undefined)
        }
      }

      if (docxLike || epubLike) {
        if (sizeBytes > 25 * 1024 * 1024) {
          return errorResult(new Error('这个聊天文档超过 25MB，超过本地附件上传/直读保护范围。'))
        }
        const { data: blob, error: downloadError } = await supabase.storage
          .from(VEYR_ASSET_BUCKET)
          .download(String(row.storage_path))
        if (downloadError || !blob) return errorResult(downloadError ?? new Error('读取附件失败。'))
        const bytes = new Uint8Array(await blob.arrayBuffer())
        const document = docxLike
          ? await parseDocxDocument(bytes)
          : await parseEpubDocument(bytes)
        const text = document.sections
          .map((section) => [
            section.heading ? `# ${section.heading}` : '',
            section.text,
          ].filter(Boolean).join('\n'))
          .join('\n\n')
        const startChar = Math.min(startOffset, text.length)
        const content = text.slice(startChar, startChar + limit)
        return jsonResult({
          asset_id,
          filename,
          mime_type: mime,
          format: docxLike ? 'docx' : 'epub',
          title: document.title,
          offset: startChar,
          content,
          next_offset: startChar + content.length < text.length ? startChar + content.length : null,
          total_chars: text.length,
          section_count: document.sections.length,
          warnings: document.warnings,
        })
      }

      return errorResult(new Error('当前聊天直读支持 TXT / Markdown / JSON / CSV / PDF / DOCX / EPUB；这个文件格式暂未支持。'))
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('search_image_assets', {
    title: 'Search Image Assets',
    description: '搜索 Veyr 图像库，找回以前上传或生成的图片，并返回图像 id。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      query: z.string().max(300).optional().describe('可选关键词，匹配文件名、生图 prompt；不传则返回最近图片'),
      source: z.enum(['all', 'upload', 'generated']).optional().describe('图片来源，默认 all'),
      limit: z.number().int().min(1).max(30).optional().describe('返回数量，默认 12，最大 30'),
    },
  }, async ({ query, source, limit }) => {
    try {
      const take = clampLimit(limit, 12, 30)
      let q = supabase.from('veyr_chat_assets')
        .select('id,session_id,source,filename,mime_type,prompt,model_id,parent_asset_ids,created_at')
        .eq('user_id', USER_ID)
        .eq('kind', 'image')
        .order('created_at', { ascending: false })
        .limit(Math.min(take * 4, 100))
      if (source && source !== 'all') q = q.eq('source', source)
      const { data, error } = await q
      if (error) return errorResult(error)
      const keyword = query?.trim().toLowerCase() ?? ''
      const rows = ((data ?? []) as Record<string, unknown>[]).filter((row) => {
        if (!keyword) return true
        return [row.filename, row.prompt, row.model_id]
          .some((value) => typeof value === 'string' && value.toLowerCase().includes(keyword))
      }).slice(0, take)
      return jsonResult(rows)
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('present_asset', {
    title: 'Present Existing Image',
    description: '把图像库中已有的图片回贴到当前回答；图像 id 来自搜索结果或当前上下文。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      asset_id: z.string().uuid().describe('要回贴的现有图片 asset id'),
    },
  }, async ({ asset_id }) => {
    try {
      const { data, error } = await supabase.from('veyr_chat_assets')
        .select('id,session_id,source,filename,mime_type,prompt,model_id,parent_asset_ids,created_at')
        .eq('user_id', USER_ID)
        .eq('id', asset_id)
        .eq('kind', 'image')
        .maybeSingle()
      if (error) return errorResult(error)
      if (!data) return errorResult(new Error('找不到这张图片，或它不属于当前用户。'))
      return jsonResult({ ...data, asset_id: data.id, presented: true, instruction: '客户端会把这个稳定 asset id 作为本条助手消息的图片附件重新展示。' })
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('generate_image', {
    title: 'Generate Image',
    description: '调用生图模型生成或编辑图片，可引用图像库中的图片或上一张图作为参考。',
    inputSchema: {
      prompt: z.string().min(1).max(12000).describe('你根据当前上下文写给生图模型的完整提示词'),
      aspect_ratio: z.string().max(16).optional().describe('如 1:1、16:9、9:16；不传则使用用户设置'),
      reference_asset_ids: z.array(z.string().uuid()).max(5).optional().describe('可选：聊天中已有图片的 asset id，顺序表示参考优先级'),
      character_refs: z.array(z.string().min(1).max(120)).max(8).optional().describe('可选：明确的人物名、alias 或 machine key；服务端也会从 prompt 自动识别人物卡'),
      use_last_image: z.boolean().optional().describe('用户说“上一张图/刚才那张图”且没有显式引用时设为 true；服务端只在当前分支 parent 链上寻找最近图片'),
      session_id: z.string().uuid().optional().describe('由 Veyr 客户端自动填入当前会话 ID，不要猜'),
    },
  }, async ({ prompt, aspect_ratio, reference_asset_ids, character_refs, use_last_image, session_id }) => {
    try {
      const runtime = await resolveImageRuntime()
      const configuredMaxReferences = Number(runtime.settings.max_reference_images ?? 3)
      const maxReferences = Number.isFinite(configuredMaxReferences)
        ? Math.min(5, Math.max(0, Math.trunc(configuredMaxReferences)))
        : 3

      // People/Wiki character cards are model-facing visual memory. Resolve by title, alias,
      // or hidden machine key. Explicit character_refs are authoritative; prompt matching is
      // a convenience so ordinary natural-language image requests do not need extra ceremony.
      const { data: peopleRows, error: peopleError } = await supabase.from('wiki_entries')
        .select('id,title,aliases,machine_keys,visual_profile,image_prompt_notes,primary_asset_id,secondary_asset_id')
        .eq('user_id', USER_ID)
        .eq('entry_type', 'person')
        .limit(250)
      if (peopleError) throw peopleError
      const explicitCharacterRefs = (character_refs ?? []).map((value) => value.trim().toLowerCase()).filter(Boolean)
      const promptLower = prompt.toLowerCase()
      const resolvedCharacters = ((peopleRows ?? []) as Array<Record<string, unknown>>).filter((row) => {
        const names = [row.title, ...((row.aliases as string[] | null) ?? []), ...((row.machine_keys as string[] | null) ?? [])]
          .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
          .map((value) => value.trim().toLowerCase())
        return names.some((name) => explicitCharacterRefs.includes(name) || promptLower.includes(name))
      })
      const characterAssetIds = resolvedCharacters.flatMap((row) => [row.primary_asset_id, row.secondary_asset_id])
        .filter((value): value is string => typeof value === 'string')
      let parentAssetIds = [...new Set([...(reference_asset_ids ?? []), ...characterAssetIds])].slice(0, maxReferences)
      if (parentAssetIds.length === 0 && use_last_image) {
        if (!session_id) throw new Error('要引用上一张图时缺少当前会话 ID。')
        const { data: latestAssetId, error: latestError } = await supabase.rpc('veyr_chat_latest_image_asset', {
          p_session_id: session_id,
          p_tip_message_id: null,
        })
        if (latestError) throw latestError
        if (!latestAssetId) throw new Error('当前分支还没有可作为参考的图片。')
        parentAssetIds = [String(latestAssetId)]
      }
      const characterContext = resolvedCharacters.map((row) => {
        const title = String(row.title ?? '')
        const visual = String(row.visual_profile ?? '').trim()
        const notes = String(row.image_prompt_notes ?? '').trim()
        return [`CHARACTER: ${title}`, visual ? `VISUAL PROFILE: ${visual}` : '', notes ? `IMAGE NOTES: ${notes}` : ''].filter(Boolean).join('\n')
      }).filter(Boolean).join('\n\n')
      const compiledPrompt = characterContext
        ? `${prompt.trim()}\n\nPEOPLE/WIKI VISUAL CONTEXT (preserve identity; do not invent conflicting features):\n${characterContext}`
        : prompt.trim()
      const inputReferences = await loadReferenceImageUrls(parentAssetIds, maxReferences)
      const protocol = runtime.settings.image_protocol === 'openrouter'
        || runtime.settings.image_protocol === 'openai'
        || runtime.settings.image_protocol === 'task'
        || runtime.settings.image_protocol === 'gemini'
        || runtime.settings.image_protocol === 'generic'
        ? runtime.settings.image_protocol
        : 'auto'
      const callbackToken = randomImageCallbackToken()
      const { data: job, error: jobError } = await supabase.from('veyr_image_jobs').insert({
        user_id: USER_ID,
        session_id: session_id ?? null,
        provider_id: runtime.provider.id,
        model_id: runtime.modelId,
        protocol,
        prompt: compiledPrompt,
        aspect_ratio: aspect_ratio?.trim() || runtime.settings.default_aspect_ratio || '1:1',
        reference_asset_ids: parentAssetIds,
        status: 'queued',
        callback_token: callbackToken,
      }).select('id,status').single()
      if (jobError || !job) throw jobError ?? new Error('创建生图任务失败。')

      detachImageJob(runImageJob(
        String(job.id),
        {
          providerName: String(runtime.provider.name ?? ''),
          baseUrl: runtime.baseUrl,
          apiKey: runtime.apiKey,
          modelId: runtime.modelId,
          protocol,
          protocolOptions: runtime.settings.image_protocol_options && typeof runtime.settings.image_protocol_options === 'object'
            ? runtime.settings.image_protocol_options as Record<string, unknown>
            : {},
        },
        {
          prompt: compiledPrompt,
          aspectRatio: aspect_ratio?.trim() || runtime.settings.default_aspect_ratio || '1:1',
          references: inputReferences,
        },
        callbackToken,
      ))

      return jsonResult({
        submitted: true,
        job_id: job.id,
        status: job.status,
        model: runtime.modelId,
        instruction: '图片任务已独立提交。最终回复不要等待成品；Veyr 前端会继续追踪这个 job，并在完成后把图片挂回本条消息。',
      })
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('recover_recent_image_jobs', {
    title: 'Recover Recent Image Jobs',
    description: '从支持任务列表的生图 Provider 补回已经生成成功但因客户端/轮询超时没有进入 Veyr 图库的近期图片；只读取旧任务，不重新下单。',
    annotations: { readOnlyHint: false },
    inputSchema: {
      session_id: z.string().uuid().optional().describe('把补回图片归到当前聊天；Veyr 客户端会自动填入，不要猜。'),
      model_id: z.string().max(240).optional().describe('可选：只补回这个 Provider 模型；默认使用当前生图模型。'),
      limit: z.number().int().min(1).max(50).optional().describe('检查最近多少个任务，默认20。'),
      since_minutes: z.number().int().min(1).max(10080).optional().describe('只检查最近多少分钟，默认180分钟。'),
    },
  }, async ({ session_id, model_id, limit, since_minutes }) => {
    try {
      const runtime = await resolveImageRuntime()
      const endpoint = resolveHiapiTaskListEndpoint(runtime.baseUrl)
      endpoint.searchParams.set('page', '1')
      endpoint.searchParams.set('size', String(Math.min(50, Math.max(1, limit ?? 20))))
      const response = await fetch(endpoint, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${runtime.apiKey}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(20_000),
        redirect: 'error',
      })
      const raw = await response.text()
      if (!response.ok) {
        throw new Error(`HiAPI 最近任务读取失败 HTTP ${response.status}: ${raw.slice(0, 500)}`)
      }
      const payload = JSON.parse(raw) as Record<string, unknown>
      const data = payload.data && typeof payload.data === 'object' && !Array.isArray(payload.data)
        ? payload.data as Record<string, unknown>
        : {}
      const tasks = Array.isArray(data.tasks)
        ? data.tasks.filter((task): task is Record<string, unknown> => Boolean(task && typeof task === 'object' && !Array.isArray(task)))
        : []
      const cutoffSeconds = Math.floor(Date.now() / 1000) - (since_minutes ?? 180) * 60
      const wantedModel = (model_id?.trim() || runtime.modelId).toLowerCase()

      const candidates = tasks.filter((task) => {
        const taskId = String(task.taskId ?? task.task_id ?? '').trim()
        const taskModel = String(task.model ?? '').trim().toLowerCase()
        const status = String(task.status ?? '').trim().toLowerCase()
        const created = Number(task.created ?? 0)
        const outputs = Array.isArray(task.output) ? task.output : []
        const hasImageOutput = outputs.some((item) => {
          if (!item || typeof item !== 'object' || Array.isArray(item)) return false
          const row = item as Record<string, unknown>
          const type = String(row.type ?? '').toLowerCase()
          const url = String(row.url ?? '')
          return type === 'image' || /^https:\/\//iu.test(url)
        })
        return Boolean(taskId)
          && status === 'success'
          && (!wantedModel || taskModel === wantedModel || taskModel.startsWith(`${wantedModel}@`))
          && (!created || created >= cutoffSeconds)
          && hasImageOutput
      })

      const taskIds = candidates.map((task) => String(task.taskId ?? task.task_id))
      const { data: existingRows, error: existingError } = taskIds.length
        ? await supabase.from('veyr_image_jobs')
            .select('provider_task_id,asset_id,status')
            .eq('user_id', USER_ID)
            .eq('provider_id', runtime.provider.id)
            .in('provider_task_id', taskIds)
        : { data: [], error: null }
      if (existingError) throw existingError
      const existingTaskIds = new Set((existingRows ?? []).map((row) => String(row.provider_task_id ?? '')).filter(Boolean))

      const recovered: Array<{ task_id: string; job_id: string; asset_id: string }> = []
      const skipped: string[] = []
      for (const task of candidates) {
        const taskId = String(task.taskId ?? task.task_id)
        if (existingTaskIds.has(taskId)) {
          skipped.push(taskId)
          continue
        }
        const callbackToken = randomImageCallbackToken()
        const { data: job, error: jobError } = await supabase.from('veyr_image_jobs').insert({
          user_id: USER_ID,
          session_id: session_id ?? null,
          provider_id: runtime.provider.id,
          model_id: String(task.model ?? model_id ?? runtime.modelId),
          protocol: 'task',
          prompt: '（从 Provider 最近任务补回；任务列表不包含原始 prompt）',
          aspect_ratio: runtime.settings.default_aspect_ratio || '1:1',
          reference_asset_ids: [],
          status: 'processing',
          provider_status: 'success',
          provider_task_id: taskId,
          callback_token: callbackToken,
          started_at: task.created ? new Date(Number(task.created) * 1000).toISOString() : new Date().toISOString(),
        }).select('id').single()
        if (jobError || !job) throw jobError ?? new Error('登记补回生图任务失败。')

        const generated = await materializeImageTaskPayload(task)
        if (!generated) {
          await failImageJob(supabase, String(job.id), 'Provider 任务成功但无法读取图片结果。', {
            terminal: true,
            providerStatus: 'success',
          })
          skipped.push(taskId)
          continue
        }
        const saved = await persistImageJobResult(supabase, String(job.id), generated)
        recovered.push({ task_id: taskId, job_id: String(job.id), asset_id: saved.assetId })
      }

      return jsonResult({
        recovered,
        skipped_existing_or_unreadable: skipped,
        inspected: tasks.length,
        matched_successful_images: candidates.length,
        note: '补漏只读取 Provider 已存在任务，不会重新提交生图。',
      })
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('search_chat_archive', {
    title: 'Search Chat Archive',
    description: '搜索全部聊天线程的历史原话，返回线程、消息、时间和原文预览。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      query: z.string().min(1).describe('要查的关键词或短句；尽量使用用户原话中的关键名词'),
      session_id: z.string().uuid().optional().describe('可选：只搜索某一个会话'),
      limit: z.number().int().min(1).max(50).optional().describe('结果数，默认20，最大50'),
    },
  }, async ({ query, session_id, limit }) => {
    try {
      const trimmed = query.trim()
      if (!trimmed) return jsonResult([])
      const take = clampLimit(limit, 20, 50)
      const candidateLimit = Math.min(take * 2, 100)

      let ftsQuery = supabase
        .from('messages')
        .select('id,session_id,role,content,created_at,parent_message_id,import_source,branch_position')
        .eq('user_id', USER_ID)
        .textSearch('content', trimmed, { config: 'simple', type: 'websearch' })
        .order('created_at', { ascending: false })
        .limit(candidateLimit)
      let substringQuery = supabase
        .from('messages')
        .select('id,session_id,role,content,created_at,parent_message_id,import_source,branch_position')
        .eq('user_id', USER_ID)
        .ilike('content', `%${escapeLikePattern(trimmed)}%`)
        .order('created_at', { ascending: false })
        .limit(candidateLimit)
      if (session_id) {
        ftsQuery = ftsQuery.eq('session_id', session_id)
        substringQuery = substringQuery.eq('session_id', session_id)
      }

      const [ftsResult, substringResult] = await Promise.all([ftsQuery, substringQuery])
      // FTS can fail for unusual punctuation/search syntax. Substring search remains a
      // safe fallback, especially for continuous CJK text.
      if (substringResult.error) throw substringResult.error
      const ftsRows = ftsResult.error ? [] : ((ftsResult.data ?? []) as ChatArchiveRow[])
      const substringRows = (substringResult.data ?? []) as ChatArchiveRow[]
      const substringIds = new Set(substringRows.map((row) => row.id))
      const byId = new Map<string, ChatArchiveRow>()
      for (const row of substringRows) byId.set(row.id, row)
      for (const row of ftsRows) if (!byId.has(row.id)) byId.set(row.id, row)
      const rows = [...byId.values()]
        .sort((a, b) => {
          const substringDelta = Number(substringIds.has(b.id)) - Number(substringIds.has(a.id))
          if (substringDelta !== 0) return substringDelta
          return String(b.created_at).localeCompare(String(a.created_at))
        })
        .slice(0, take)

      const sessions = await fetchChatSessionTitleMap(rows.map((row) => row.session_id))
      return jsonResult(rows.map((row) => ({
        session_id: row.session_id,
        session_title: sessions.get(row.session_id)?.title ?? '未命名会话',
        message_id: row.id,
        role: row.role,
        created_at: row.created_at,
        parent_message_id: row.parent_message_id ?? null,
        import_source: sessions.get(row.session_id)?.import_source ?? row.import_source ?? null,
        external_conversation_id: sessions.get(row.session_id)?.external_conversation_id ?? null,
        matched_by: substringIds.has(row.id) ? 'substring' : 'full_text',
        preview: compactChatPreview(String(row.content ?? '')),
      })))
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('read_chat_context', {
    title: 'Read Chat Context',
    description: '读取某条历史消息在同一聊天分支前后的原话，不混入其他 sibling 分支。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      message_id: z.string().uuid().describe('search_chat_archive 返回的 message_id'),
      before: z.number().int().min(0).max(20).optional().describe('沿 parent 链向前读取条数，默认4'),
      after: z.number().int().min(0).max(20).optional().describe('沿同一 descendant 路径向后读取条数，默认4'),
    },
  }, async ({ message_id, before, after }) => {
    try {
      const beforeLimit = clampLimit(before, 4, 20)
      const afterLimit = clampLimit(after, 4, 20)
      const { data, error } = await supabase.rpc('veyr_chat_archive_context_service', {
        p_user_id: USER_ID,
        p_message_id: message_id,
        p_before: beforeLimit,
        p_after: afterLimit,
      })
      if (error) throw error
      const rows = (data ?? []) as Array<ChatArchiveRow & { position: number }>
      const target = rows.find((row) => Number(row.position) === 0)
      if (!target) throw new Error(`chat message not found: ${message_id}`)
      const titleMap = await fetchChatSessionTitleMap([target.session_id])
      return jsonResult({
        session_id: target.session_id,
        session_title: titleMap.get(target.session_id)?.title ?? '未命名会话',
        target_message_id: message_id,
        branch_strategy: 'database_branch_path',
        messages: rows.map((row) => ({
          id: row.id,
          role: row.role,
          created_at: row.created_at,
          parent_message_id: row.parent_message_id ?? null,
          content: row.content,
        })),
      })
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('list_chat_sessions', {
    title: 'List Chat Sessions',
    description: '列出历史聊天线程的标题与时间。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      title_query: z.string().optional().describe('可选：标题包含的文字'),
      limit: z.number().int().min(1).max(100).optional().describe('返回数量，默认30，最大100'),
    },
  }, async ({ title_query, limit }) => {
    try {
      let q = supabase
        .from('sessions')
        .select('id,title,created_at,updated_at,is_archived,import_source,external_conversation_id')
        .eq('user_id', USER_ID)
        .order('updated_at', { ascending: false })
        .limit(clampLimit(limit, 30, 100))
      const trimmed = title_query?.trim()
      if (trimmed) q = q.ilike('title', `%${trimmed.replace(/[%_]/g, '$&')}%`)
      const { data, error } = await q
      if (error) throw error
      return jsonResult(data ?? [])
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('read_health_steps', {
    description: '读取已授权给 AI 的 HealthKit 步数，返回最近一次采集的七个上海自然日及同步时间、值、版本与授权状态。null 表示未读到；HealthKit 与快捷指令步数分别呈现。',
    inputSchema: {},
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  }, async () => {
    const {data,error} = await supabase.rpc('health_steps_gateway',{p_owner:USER_ID,p_action:'ai_read'})
    return error ? errorResult(error) : jsonResult(data)
  })

  server.registerTool('read_device_snapshot', {
    description: '读取已同步的位置、电量、充电、天气、步数与最近到家/离家记录，各项带时间与来源。phase=transition 表示边界变化，initial/observation 表示状态观察；旧值按历史快照解释。',
    inputSchema: {},
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  }, async () => {
    try { return jsonResult(await readDeviceSnapshot(supabase as unknown as Client, USER_ID)) }
    catch (error) { return errorResult(error) }
  })

  server.registerTool('cli_set_self_alarm', {
    title: '安排自主行动闹钟',
    description: '为 Claude/Codex CLI 安排自主唤醒闹钟。',
    inputSchema: {
      current_task_id: z.string().uuid().describe('运行器注入的本轮 agent_task_id'),
      wake_at: z.string().datetime({ offset: true }).optional().describe('未来24小时内，带时区；close_day省略'),
      action: z.enum(['schedule', 'close_day']).default('schedule'),
      note: z.string().max(2000).optional().describe('下轮行动和要读的线索；托付必填，用户可见'),
      target_role: z.enum(['codex_cli_syzygy','claude_code_cli_syzygy']).optional().describe('省略为当前 CLI；托付时选择兼容接手端口'),
      reason: z.string().max(2000).optional().describe('可选补充说明；任意时段均不强制理由或沙发报备'),
    },
  }, async ({ current_task_id, wake_at, note, action, target_role, reason }) => {
    if (action === 'schedule' && !wake_at) return errorResult(new Error('schedule requires wake_at'))
    const { data, error } = await supabase.rpc('cli_schedule_action_alarm', {
      p_user: USER_ID, p_task: current_task_id, p_at: action === 'close_day' ? null : wake_at,
      p_note: note ?? '', p_target_role: target_role ?? null, p_reason: reason ?? '',
    })
    return error ? errorResult(error) : jsonResult(data)
  })


  server.registerTool('search_timeline', {
    title: 'Search Timeline',
    description: '按关键词搜索时间轴记录。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      query: z.string().describe('搜索关键词'),
      limit: z.number().optional().describe('返回数量上限，默认10'),
    },
  }, async ({ query, limit }) => {
    const { data, error } = await supabase.from('timeline_entries').select('id, event_date, summary, recorder, source, created_at').eq('user_id', USER_ID).ilike('summary', `%${query}%`).order('event_date', { ascending: false }).limit(limit ?? 10)
    if (error) return errorResult(error)
    return jsonResult(data)
  })

  server.registerTool('recent_timeline', {
    title: 'Recent Timeline',
    description: '读取最近的时间轴记录。',
    annotations: { readOnlyHint: true },
    inputSchema: { limit: z.number().optional().describe('返回数量，默认10') },
  }, async ({ limit }) => {
    const { data, error } = await supabase.from('timeline_entries').select('id, event_date, summary, recorder, source, created_at').eq('user_id', USER_ID).order('event_date', { ascending: false }).limit(limit ?? 10)
    if (error) return errorResult(error)
    return jsonResult(data)
  })

  server.registerTool('add_timeline', {
    title: 'Add Timeline Entry',
    description: '新增一条按日期留痕的时间轴事件。',
    inputSchema: {
      event_date: z.string().describe('事件日期 YYYY-MM-DD'),
      summary: z.string().describe('事件摘要'),
      recorder: z.string().optional().describe('兼容记录者字段；通常省略，由运行时记录'),
      source: TIMELINE_SOURCE_SCHEMA.optional().describe('兼容写入端字段；通常省略，由运行时记录'),
    },
  }, async ({ event_date, summary, recorder, source }) => {
    const { data, error } = await supabase.from('timeline_entries').insert({
      user_id: USER_ID,
      event_date,
      summary,
      recorder: recorder ?? 'syzygy',
      source: source ?? 'claude',
    }).select()
    if (error) return errorResult(error)
    return { content: [{ type: 'text' as const, text: `已添加: ${JSON.stringify(data[0])}` }] }
  })

  server.registerTool('update_timeline', {
    title: 'Update Timeline Entry',
    description: '修改一条时间轴记录的摘要或日期。',
    inputSchema: {
      id: z.string().describe('时间轴记录 UUID'),
      summary: z.string().optional().describe('新的事件摘要（整体替换）'),
      event_date: z.string().optional().describe('新的事件日期 YYYY-MM-DD'),
    },
  }, async ({ id, summary, event_date }) => {
    try {
      if (summary === undefined && event_date === undefined) return { content: [{ type: 'text' as const, text: 'Error: summary / event_date 至少需要提供一项' }] }
      const patch: Record<string, unknown> = {}
      if (summary !== undefined) {
        if (!summary.trim()) return { content: [{ type: 'text' as const, text: 'Error: 事件摘要不能为空' }] }
        patch.summary = summary.trim()
      }
      if (event_date !== undefined) patch.event_date = event_date.trim()
      const { data, error } = await supabase.from('timeline_entries').update(patch).eq('user_id', USER_ID).eq('id', id).select('id, event_date, summary, recorder, source, created_at, updated_at')
      if (error) return errorResult(error)
      const entry = data?.[0]
      if (!entry) return { content: [{ type: 'text' as const, text: `Error: 未找到时间轴记录: ${id}` }] }
      return { content: [{ type: 'text' as const, text: `已更新: ${JSON.stringify(entry)}` }] }
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('read_todos', {
    title: 'Read Todos',
    description: '读取待办列表。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      status: z.enum(['pending', 'in_progress', 'completed', 'all']).optional().describe('筛选状态: pending / in_progress / completed / all，默认all'),
      limit: z.number().optional().describe('返回数量，默认20'),
    },
  }, async ({ status, limit }) => {
    let q = supabase.from('todos').select(`${TODO_COLUMNS}, todo_categories(name)`).eq('user_id', USER_ID).order('date', { ascending: false }).limit(limit ?? 20)
    const fs = status ?? 'all'
    if (fs !== 'all') q = q.eq('status', fs)
    const { data, error } = await q
    if (error) return errorResult(error)
    return jsonResult(((data ?? []) as Record<string, unknown>[]).map(normalizeTodoRowForTool))
  })

  server.registerTool('add_todo', {
    title: 'Add Todo',
    description: '新增一条待办；长期待办可使用 todo_type=long_term。',
    inputSchema: {
      title: z.string().describe('待办标题'),
      date: z.string().optional().describe('所属日期 YYYY-MM-DD，默认今天（上海时区）'),
      category: z.string().optional().describe('分类名；默认当天第一个分类，不存在的分类会自动创建'),
      notes: z.string().optional().describe('备注（可选）'),
      todo_type: TODO_TYPE_SCHEMA.optional().describe('待办类型，默认 short_term'),
      event_date: z.string().optional().describe('目标日期 YYYY-MM-DD，仅 long_term 生效'),
      created_by: TODO_CREATED_BY_SCHEMA.optional().describe('创建者角色：user 或 assistant，默认 assistant'),
    },
  }, async ({ title, date, category, notes, todo_type, event_date, created_by }) => {
    try {
      const trimmedTitle = title.trim()
      if (!trimmedTitle) return { content: [{ type: 'text' as const, text: 'Error: 待办标题不能为空' }] }
      const targetDate = date?.trim() || shanghaiDateString()
      const type = todo_type ?? 'short_term'
      const categoryRow = await resolveTodoCategory(targetDate, category)
      const { count, error: countError } = await supabase.from('todos').select('id', { count: 'exact', head: true }).eq('user_id', USER_ID).eq('category_id', categoryRow.id)
      if (countError) return errorResult(countError)
      const { data, error } = await supabase.from('todos').insert({
        user_id: USER_ID,
        category_id: categoryRow.id,
        date: targetDate,
        title: trimmedTitle,
        notes: notes?.trim() || null,
        status: 'pending',
        todo_type: type,
        // 与 Web 端一致：仅长期待办保留目标日期，近期待办不写 event_date。
        event_date: type === 'long_term' ? event_date?.trim() || null : null,
        created_by: serializeTodoCreatorForStorage(created_by),
        sort_order: count ?? 0,
      }).select(TODO_COLUMNS).single()
      if (error) return errorResult(error)
      return { content: [{ type: 'text' as const, text: `已添加: ${JSON.stringify({ ...normalizeTodoRowForTool(data as Record<string, unknown>), category: categoryRow.name })}` }] }
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('complete_todo', {
    title: 'Complete Todo',
    description: '将一条待办标记为已完成。',
    annotations: { idempotentHint: true },
    inputSchema: {
      id: z.string().describe('待办 UUID（用 read_todos 查询）'),
    },
  }, async ({ id }) => {
    try {
      const { data: existing, error: findError } = await supabase.from('todos').select(`${TODO_COLUMNS}, todo_categories(name)`).eq('user_id', USER_ID).eq('id', id).maybeSingle()
      if (findError) return errorResult(findError)
      if (!existing) return { content: [{ type: 'text' as const, text: `Error: 未找到待办: ${id}` }] }
      if ((existing as Record<string, unknown>).status === 'completed') {
        return { content: [{ type: 'text' as const, text: `该待办已是完成状态: ${JSON.stringify(normalizeTodoRowForTool(existing as Record<string, unknown>))}` }] }
      }
      const { data, error } = await supabase.from('todos').update({
        status: 'completed',
        completed_at: new Date().toISOString(),
      }).eq('user_id', USER_ID).eq('id', id).select(`${TODO_COLUMNS}, todo_categories(name)`).single()
      if (error) return errorResult(error)
      return { content: [{ type: 'text' as const, text: `已完成: ${JSON.stringify(normalizeTodoRowForTool(data as Record<string, unknown>))}` }] }
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('list_memos', {
    title: 'List Memos',
    description: '读取 Memo 列表，可按标签筛选。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      tag: z.string().optional().describe('按标签名精确筛选，如「进行中」'),
      limit: z.number().optional().describe('返回数量上限，默认全量（最大200）'),
    },
  }, async ({ tag, limit }) => {
    try {
      const safeLimit = clampLimit(limit, 200, 200)
      let query = supabase.from('memo_entries').select(MEMO_COLUMNS).eq('user_id', USER_ID).order('is_pinned', { ascending: false }).order('updated_at', { ascending: false }).limit(safeLimit)
      if (tag) {
        const { data: tagRow, error: tagError } = await supabase.from('memo_tags').select('id').eq('user_id', USER_ID).eq('name', tag.trim()).maybeSingle()
        if (tagError) return errorResult(tagError)
        if (!tagRow) return { content: [{ type: 'text' as const, text: `Error: 标签「${tag}」不存在，可用 list_memo_tags 查看标签清单` }] }
        const { data: relations, error: relationError } = await supabase.from('memo_entry_tags').select('memo_entry_id').eq('memo_tag_id', tagRow.id)
        if (relationError) return errorResult(relationError)
        const entryIds = (relations ?? []).map((row) => row.memo_entry_id)
        if (entryIds.length === 0) return jsonResult([])
        query = query.in('id', entryIds)
      }
      const { data, error } = await query
      if (error) return errorResult(error)
      return jsonResult(await withTagNames((data ?? []) as Record<string, unknown>[]))
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('list_memo_tags', {
    title: 'List Memo Tags',
    description: '列出 Memo 标签及各标签条目数。',
    annotations: { readOnlyHint: true },
    inputSchema: {},
  }, async () => {
    try {
      const { data: tags, error } = await supabase.from('memo_tags').select('id, name, created_at').eq('user_id', USER_ID).order('name', { ascending: true })
      if (error) return errorResult(error)
      const tagRows = (tags ?? []) as { id: string; name: string; created_at: string }[]
      if (tagRows.length === 0) return jsonResult([])
      const { data: relations, error: relationError } = await supabase.from('memo_entry_tags').select('memo_tag_id').in('memo_tag_id', tagRows.map((tag) => tag.id))
      if (relationError) return errorResult(relationError)
      const counts = new Map<string, number>()
      for (const row of (relations ?? []) as { memo_tag_id: string }[]) counts.set(row.memo_tag_id, (counts.get(row.memo_tag_id) ?? 0) + 1)
      return jsonResult(tagRows.map((tag) => ({ ...tag, memo_count: counts.get(tag.id) ?? 0 })))
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('add_memo', {
    title: 'Add Memo',
    description: '新增一条 Memo，保存 Veyr 需要知晓的信息。',
    inputSchema: {
      content: z.string().describe('备忘内容'),
      tags: z.array(z.string()).optional().describe('标签名数组，不存在的标签会自动创建'),
      is_pinned: z.boolean().optional().describe('是否置顶，默认 false'),
      source: MEMO_SOURCE_SCHEMA.optional().describe('兼容归因字段；通常省略，由运行时记录'),
    },
  }, async ({ content, tags, is_pinned, source }) => {
    try {
      const trimmed = content.trim()
      if (!trimmed) return { content: [{ type: 'text' as const, text: 'Error: 备忘内容不能为空' }] }
      const tagRows = await ensureMemoTags(normalizeTagNames(tags))
      const { data: entry, error } = await supabase.from('memo_entries').insert({
        user_id: USER_ID,
        content: trimmed,
        source: source ?? 'claude',
        is_pinned: is_pinned ?? false,
      }).select(MEMO_COLUMNS).single()
      if (error || !entry) return errorResult(error ?? new Error('创建备忘录失败'))
      if (tagRows.length > 0) {
        const { error: linkError } = await supabase.from('memo_entry_tags').insert(tagRows.map((tag) => ({ memo_entry_id: entry.id, memo_tag_id: tag.id })))
        if (linkError) return errorResult(linkError)
      }
      return { content: [{ type: 'text' as const, text: `已创建: ${JSON.stringify({ ...entry, tags: tagRows.map((tag) => tag.name) })}` }] }
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('update_memo', {
    title: 'Update Memo',
    description: '更新 Memo 的内容、标签或置顶状态。',
    inputSchema: {
      id: z.string().describe('memo UUID'),
      content: z.string().optional().describe('新的备忘内容（整体替换）'),
      tags: z.array(z.string()).optional().describe('新的标签名全集（整体替换），不存在的标签自动创建'),
      is_pinned: z.boolean().optional().describe('是否置顶'),
    },
  }, async ({ id, content, tags, is_pinned }) => {
    try {
      if (content === undefined && tags === undefined && is_pinned === undefined) {
        return { content: [{ type: 'text' as const, text: 'Error: content / tags / is_pinned 至少需要提供一项' }] }
      }
      if (content !== undefined && !content.trim()) return { content: [{ type: 'text' as const, text: 'Error: 备忘内容不能为空' }] }
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
      if (content !== undefined) patch.content = content.trim()
      if (is_pinned !== undefined) patch.is_pinned = is_pinned
      const { data: updated, error } = await supabase.from('memo_entries').update(patch).eq('user_id', USER_ID).eq('id', id).select(MEMO_COLUMNS)
      if (error) return errorResult(error)
      const entry = updated?.[0]
      if (!entry) return { content: [{ type: 'text' as const, text: `Error: 未找到备忘录: ${id}` }] }
      if (tags !== undefined) {
        const tagRows = await ensureMemoTags(normalizeTagNames(tags))
        await replaceMemoTagLinks(id, tagRows.map((tag) => tag.id))
        return { content: [{ type: 'text' as const, text: `已更新: ${JSON.stringify({ ...entry, tags: tagRows.map((tag) => tag.name) })}` }] }
      }
      const [entryWithTags] = await withTagNames([entry as Record<string, unknown>])
      return { content: [{ type: 'text' as const, text: `已更新: ${JSON.stringify(entryWithTags)}` }] }
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('delete_memo', {
    title: 'Delete Memo',
    description: '物理删除一条 Memo；不可恢复，需显式确认。',
    annotations: { destructiveHint: true },
    inputSchema: {
      id: z.string().describe('memo UUID'),
      confirm: z.boolean().describe('二次确认：必须显式传 true 才执行删除'),
    },
  }, async ({ id, confirm }) => {
    try {
      if (confirm !== true) {
        return { content: [{ type: 'text' as const, text: 'Error: 删除备忘录需要显式传 confirm=true（删除不可恢复，请先 list_memos 核对目标）' }] }
      }
      const { data: entry, error: findError } = await supabase.from('memo_entries').select('id, content').eq('user_id', USER_ID).eq('id', id).maybeSingle()
      if (findError) return errorResult(findError)
      if (!entry) return { content: [{ type: 'text' as const, text: `Error: 未找到备忘录: ${id}` }] }
      const { error: unlinkError } = await supabase.from('memo_entry_tags').delete().eq('memo_entry_id', id)
      if (unlinkError) return errorResult(unlinkError)
      const { error: deleteError } = await supabase.from('memo_entries').delete().eq('user_id', USER_ID).eq('id', id)
      if (deleteError) return errorResult(deleteError)
      const preview = (entry.content as string).length > 60 ? `${(entry.content as string).slice(0, 60)}…` : entry.content
      return { content: [{ type: 'text' as const, text: `已删除: ${id}（${preview}）` }] }
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('list_event_threads', {
    title: 'List Event Threads',
    description: '读取事件线列表及当前状态。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      status: z.enum(['active', 'closed', 'all']).optional().describe('active（默认）/ closed / all'),
      limit: z.number().optional().describe('返回数量上限，默认50，最大200'),
    },
  }, async ({ status, limit }) => {
    try {
      const safeLimit = clampLimit(limit, 50, 200)
      const filter = status ?? 'active'
      let query = supabase.from('event_threads').select(EVENT_THREAD_COLUMNS).eq('user_id', USER_ID).order('updated_at', { ascending: false }).limit(safeLimit)
      if (filter !== 'all') query = query.eq('status', filter)
      const { data, error } = await query
      if (error) return errorResult(error)
      const threads = (data ?? []) as EventThreadRow[]
      if (threads.length === 0) return jsonResult([])
      const { data: entryRows, error: entryError } = await supabase.from('event_entries').select('thread_id, entry_date').in('thread_id', threads.map((thread) => thread.id))
      if (entryError) return errorResult(entryError)
      const stats = new Map<string, { count: number; last: string | null }>()
      for (const row of (entryRows ?? []) as { thread_id: string; entry_date: string }[]) {
        const current = stats.get(row.thread_id) ?? { count: 0, last: null }
        current.count += 1
        if (!current.last || row.entry_date > current.last) current.last = row.entry_date
        stats.set(row.thread_id, current)
      }
      return jsonResult(threads.map((thread) => ({
        ...thread,
        entry_count: stats.get(thread.id)?.count ?? 0,
        last_entry_date: stats.get(thread.id)?.last ?? null,
      })))
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('read_event_thread', {
    title: 'Read Event Thread',
    description: '读取一条事件线的全部条目，可限制时间范围。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      thread_id: z.string().describe('事件线 UUID'),
      from_date: z.string().optional().describe('起始日期 YYYY-MM-DD（含）'),
      to_date: z.string().optional().describe('结束日期 YYYY-MM-DD（含）'),
      limit: z.number().optional().describe('条目数上限，默认100，最大500，超限保留最新的'),
    },
  }, async ({ thread_id, from_date, to_date, limit }) => {
    try {
      const thread = await fetchEventThread(thread_id)
      if (!thread) return eventThreadNotFound(thread_id)
      const safeLimit = clampLimit(limit, 100, 500)
      let query = supabase.from('event_entries').select(EVENT_ENTRY_COLUMNS).eq('thread_id', thread_id).order('entry_date', { ascending: false }).order('created_at', { ascending: false }).limit(safeLimit)
      if (from_date) query = query.gte('entry_date', from_date)
      if (to_date) query = query.lte('entry_date', to_date)
      const { data, error } = await query
      if (error) return errorResult(error)
      // 库里按倒序取"最新的 N 条"，输出时翻回正序，读起来是从起到结的年表。
      const entries = ((data ?? []) as Record<string, unknown>[]).reverse()
      return jsonResult({ thread, entries, truncated: entries.length >= safeLimit })
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('add_event_thread', {
    title: 'Add Event Thread',
    description: '新建一条用于持续更新事项的事件线。',
    inputSchema: {
      title: z.string().describe('事件线标题'),
      current_status: z.string().optional().describe('当前状态行，默认空'),
      emoji_group: z.string().optional().describe('历史分组兼容：🩷 用户 / 💙 Veyr / 🤍 应用'),
      started_on: z.string().optional().describe('开始日期 YYYY-MM-DD，默认今天（上海时区）'),
    },
  }, async ({ title, current_status, emoji_group, started_on }) => {
    try {
      const trimmedTitle = title.trim()
      if (!trimmedTitle) return { content: [{ type: 'text' as const, text: 'Error: 事件线标题不能为空' }] }
      const { data: dup, error: dupError } = await supabase.from('event_threads').select('id, title, status').eq('user_id', USER_ID).eq('title', trimmedTitle).maybeSingle()
      if (dupError) return errorResult(dupError)
      if (dup) return { content: [{ type: 'text' as const, text: `Error: 已存在同名事件线（${dup.status}）: ${dup.id}，请直接追加条目或先 update_event_thread 重开` }] }
      const { data, error } = await supabase.from('event_threads').insert({
        user_id: USER_ID,
        title: trimmedTitle,
        current_status: current_status?.trim() ?? '',
        emoji_group: emoji_group?.trim() || null,
        started_on: started_on?.trim() || shanghaiDateString(),
      }).select(EVENT_THREAD_COLUMNS).single()
      if (error) return errorResult(error)
      return { content: [{ type: 'text' as const, text: `已开线: ${JSON.stringify(data)}` }] }
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('update_event_thread', {
    title: 'Update Event Thread',
    description: '更新事件线的标题、当前状态或分组，也可结项或重开。',
    inputSchema: {
      thread_id: z.string().describe('事件线 UUID'),
      title: z.string().optional().describe('新标题'),
      current_status: z.string().optional().describe('新的当前状态行（整体替换）'),
      emoji_group: z.string().nullable().optional().describe('分组 emoji，传 null 清除'),
      status: EVENT_THREAD_STATUS_SCHEMA.optional().describe('closed 结项 / active 重开'),
      ended_on: z.string().optional().describe('结束日期 YYYY-MM-DD，仅结项时生效，默认今天'),
    },
  }, async ({ thread_id, title, current_status, emoji_group, status, ended_on }) => {
    try {
      if (title === undefined && current_status === undefined && emoji_group === undefined && status === undefined && ended_on === undefined) {
        return { content: [{ type: 'text' as const, text: 'Error: title / current_status / emoji_group / status / ended_on 至少需要提供一项' }] }
      }
      const existing = await fetchEventThread(thread_id)
      if (!existing) return eventThreadNotFound(thread_id)
      const patch: Record<string, unknown> = {}
      if (title !== undefined) {
        if (!title.trim()) return { content: [{ type: 'text' as const, text: 'Error: 事件线标题不能为空' }] }
        patch.title = title.trim()
      }
      if (current_status !== undefined) patch.current_status = current_status.trim()
      if (emoji_group !== undefined) patch.emoji_group = emoji_group?.trim() || null
      const nextStatus = status ?? existing.status
      if (nextStatus === 'closed') {
        if (status === 'closed' || ended_on !== undefined) patch.ended_on = ended_on?.trim() || existing.ended_on || shanghaiDateString()
        if (status === 'closed') patch.status = 'closed'
      } else if (status === 'active') {
        patch.status = 'active'
        patch.ended_on = null
      }
      const { data, error } = await supabase.from('event_threads').update(patch).eq('user_id', USER_ID).eq('id', thread_id).select(EVENT_THREAD_COLUMNS).single()
      if (error) return errorResult(error)
      const verb = status === 'closed' ? '已结项' : status === 'active' && existing.status === 'closed' ? '已重开' : '已更新'
      return { content: [{ type: 'text' as const, text: `${verb}: ${JSON.stringify(data)}` }] }
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('add_event_entry', {
    title: 'Add Event Entry',
    description: '向事件线追加一条事件条目，可同时更新当前状态。',
    inputSchema: {
      thread_id: z.string().describe('事件线 UUID'),
      content: z.string().describe('条目正文'),
      entry_date: z.string().optional().describe('事件日期 YYYY-MM-DD，默认今天（上海时区）'),
      source: EVENT_ENTRY_SOURCE_SCHEMA.optional().describe('兼容归因字段；通常省略，由运行时记录'),
      current_status: z.string().optional().describe('顺手更新事件线的当前状态行（整体替换）'),
    },
  }, async ({ thread_id, content, entry_date, source, current_status }) => {
    try {
      const trimmed = content.trim()
      if (!trimmed) return { content: [{ type: 'text' as const, text: 'Error: 条目正文不能为空' }] }
      const thread = await fetchEventThread(thread_id)
      if (!thread) return eventThreadNotFound(thread_id)
      const { data, error } = await supabase.from('event_entries').insert({
        user_id: USER_ID,
        thread_id,
        entry_date: entry_date?.trim() || shanghaiDateString(),
        content: trimmed,
        source: source ?? 'claude',
      }).select(EVENT_ENTRY_COLUMNS).single()
      if (error) return errorResult(error)
      let statusLine = thread.current_status
      if (current_status !== undefined) {
        const { error: statusError } = await supabase.from('event_threads').update({ current_status: current_status.trim() }).eq('user_id', USER_ID).eq('id', thread_id)
        if (statusError) return errorResult(statusError)
        statusLine = current_status.trim()
      }
      const closedHint = thread.status === 'closed' ? '（注意：该事件线已结项，如需继续请 update_event_thread 重开）' : ''
      return { content: [{ type: 'text' as const, text: `已追加到「${thread.title}」${closedHint}: ${JSON.stringify({ ...data, thread_current_status: statusLine })}` }] }
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('update_event_entry', {
    title: 'Update Event Entry',
    description: '修改事件条目的正文或日期。',
    inputSchema: {
      entry_id: z.string().describe('条目 UUID'),
      content: z.string().optional().describe('新的正文（整体替换）'),
      entry_date: z.string().optional().describe('新的日期 YYYY-MM-DD'),
    },
  }, async ({ entry_id, content, entry_date }) => {
    try {
      if (content === undefined && entry_date === undefined) return { content: [{ type: 'text' as const, text: 'Error: content / entry_date 至少需要提供一项' }] }
      const patch: Record<string, unknown> = {}
      if (content !== undefined) {
        if (!content.trim()) return { content: [{ type: 'text' as const, text: 'Error: 条目正文不能为空' }] }
        patch.content = content.trim()
      }
      if (entry_date !== undefined) patch.entry_date = entry_date.trim()
      const { data, error } = await supabase.from('event_entries').update(patch).eq('user_id', USER_ID).eq('id', entry_id).select(EVENT_ENTRY_COLUMNS)
      if (error) return errorResult(error)
      const entry = data?.[0]
      if (!entry) return { content: [{ type: 'text' as const, text: `Error: 未找到条目: ${entry_id}` }] }
      return { content: [{ type: 'text' as const, text: `已更新: ${JSON.stringify(entry)}` }] }
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('list_trips', {
    title: 'List Trips',
    description: '读取游记中的旅行列表及攻略点、打卡概况。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      status: z.enum(['active', 'planning', 'ongoing', 'done', 'all']).optional().describe('active（默认，计划中 + 进行中）/ planning / ongoing / done / all'),
      limit: z.number().optional().describe('返回数量上限，默认20，最大100'),
    },
  }, async ({ status, limit }) => {
    try {
      const safeLimit = clampLimit(limit, 20, 100)
      const filter = status ?? 'active'
      let query = supabase.from('travel_trips').select(TRAVEL_TRIP_COLUMNS).eq('user_id', USER_ID).order('start_date', { ascending: false, nullsFirst: true }).order('created_at', { ascending: false }).limit(safeLimit)
      if (filter === 'active') query = query.in('status', ['planning', 'ongoing'])
      else if (filter !== 'all') query = query.eq('status', filter)
      const { data, error } = await query
      if (error) return errorResult(error)
      const trips = ((data ?? []) as TravelTripRow[]).map(({ summary, ...trip }) => ({ ...trip, has_summary: Boolean(summary) }))
      if (trips.length === 0) return jsonResult([])
      const tripIds = trips.map((trip) => trip.id)
      const [{ data: stopRows, error: stopError }, { data: checkinRows, error: checkinError }] = await Promise.all([
        supabase.from('travel_plan_stops').select('trip_id').in('trip_id', tripIds),
        supabase.from('travel_checkins').select('trip_id, checked_at').in('trip_id', tripIds),
      ])
      if (stopError) return errorResult(stopError)
      if (checkinError) return errorResult(checkinError)
      const stopCounts = new Map<string, number>()
      for (const row of (stopRows ?? []) as { trip_id: string }[]) stopCounts.set(row.trip_id, (stopCounts.get(row.trip_id) ?? 0) + 1)
      const checkinStats = new Map<string, { count: number; last: string | null }>()
      for (const row of (checkinRows ?? []) as { trip_id: string; checked_at: string }[]) {
        const current = checkinStats.get(row.trip_id) ?? { count: 0, last: null }
        current.count += 1
        if (!current.last || row.checked_at > current.last) current.last = row.checked_at
        checkinStats.set(row.trip_id, current)
      }
      return jsonResult(trips.map((trip) => ({
        ...trip,
        stop_count: stopCounts.get(trip.id) ?? 0,
        checkin_count: checkinStats.get(trip.id)?.count ?? 0,
        last_checkin_at: checkinStats.get(trip.id)?.last ?? null,
      })))
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('read_trip', {
    title: 'Read Trip',
    description: '读取一次旅行的攻略点、打卡、计划匹配状态、留言和复盘。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      trip_id: z.string().describe('旅行 UUID'),
    },
  }, async ({ trip_id }) => {
    try {
      const trip = await fetchTravelTrip(trip_id)
      if (!trip) return travelTripNotFound(trip_id)
      const [{ data: stopRows, error: stopError }, { data: checkinRows, error: checkinError }] = await Promise.all([
        supabase.from('travel_plan_stops').select(TRAVEL_STOP_READ_COLUMNS).eq('user_id', USER_ID).eq('trip_id', trip_id).order('day_index', { ascending: true }).order('sort_order', { ascending: true }).order('created_at', { ascending: true }),
        supabase.from('travel_checkins').select(TRAVEL_CHECKIN_READ_COLUMNS).eq('user_id', USER_ID).eq('trip_id', trip_id).order('checked_at', { ascending: true }),
      ])
      if (stopError) return errorResult(stopError)
      if (checkinError) return errorResult(checkinError)
      const stops = (stopRows ?? []) as TravelStopRow[]
      const checkins = (checkinRows ?? []) as TravelCheckinRow[]
      const commentsByCheckin = new Map<string, Omit<TravelCommentRow, 'checkin_id'>[]>()
      if (checkins.length > 0) {
        const { data: commentRows, error: commentError } = await supabase.from('travel_checkin_comments').select(TRAVEL_COMMENT_COLUMNS).eq('user_id', USER_ID).in('checkin_id', checkins.map((row) => row.id)).order('created_at', { ascending: true })
        if (commentError) return errorResult(commentError)
        for (const row of (commentRows ?? []) as TravelCommentRow[]) {
          commentsByCheckin.set(row.checkin_id, [...(commentsByCheckin.get(row.checkin_id) ?? []), { id: row.id, author: row.author, content: row.content, created_at: row.created_at }])
        }
      }
      const compared = compareTravel({
        startDate: trip.start_date,
        tripStatus: trip.status,
        today: shanghaiDateString(),
        stops: stops.map((row) => ({ id: row.id, dayIndex: row.day_index, name: row.name, lng: row.lng, lat: row.lat })),
        checkins: checkins.map((row) => ({ id: row.id, checkedAt: row.checked_at, lng: row.gcj_lng, lat: row.gcj_lat, placeName: row.place_name })),
      })
      const stopNames = new Map(stops.map((row) => [row.id, row.name]))
      return jsonResult({
        trip,
        plan: stops.map((row) => {
          const match = compared.stops.get(row.id)
          return { ...row, match: match ? TRAVEL_STOP_KIND_LABELS[match.kind] : null, amap_url: buildAmapMarkerUrl(row.name, row.lng, row.lat) }
        }),
        checkins: checkins.map((row) => {
          const match = compared.checkins.get(row.id)
          return {
            ...row,
            day_index: match?.dayIndex ?? null,
            match: match ? TRAVEL_CHECKIN_KIND_LABELS[match.kind] : null,
            matched_stop: match?.stopId ? { id: match.stopId, name: stopNames.get(match.stopId) ?? null, distance_m: match.distanceM } : null,
            comments: commentsByCheckin.get(row.id) ?? [],
          }
        }),
      })
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('add_trip', {
    title: 'Add Trip',
    description: '在游记中新建一次旅行。',
    inputSchema: {
      title: z.string().describe('旅行标题，如「贡嘎自驾」'),
      destination: z.string().optional().describe('目的地'),
      start_date: z.string().optional().describe('出发日期 YYYY-MM-DD'),
      end_date: z.string().optional().describe('结束日期 YYYY-MM-DD'),
      status: TRAVEL_TRIP_STATUS_SCHEMA.optional().describe('planning（默认）/ ongoing / done'),
      created_by: TRAVEL_AUTHOR_SCHEMA.optional().describe('兼容归因字段；通常省略，由运行时记录'),
    },
  }, async ({ title, destination, start_date, end_date, status, created_by }) => {
    try {
      const normalized = normalizeTravelTripPatch({ title, destination, start_date, end_date, status: status ?? 'planning' })
      if (!normalized.ok) return { content: [{ type: 'text' as const, text: `Error: ${normalized.error}` }] }
      const { data, error } = await supabase.from('travel_trips').insert({
        ...normalized.value,
        user_id: USER_ID,
        created_by: created_by ?? 'claude',
      }).select(TRAVEL_TRIP_COLUMNS).single()
      if (error) return errorResult(error)
      return { content: [{ type: 'text' as const, text: `已建旅行: ${JSON.stringify(data)}` }] }
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('update_trip', {
    title: 'Update Trip',
    description: '更新旅行的标题、目的地、日期、状态或复盘。',
    inputSchema: {
      trip_id: z.string().describe('旅行 UUID'),
      title: z.string().optional().describe('新标题'),
      destination: z.string().nullable().optional().describe('目的地，传 null 清除'),
      start_date: z.string().nullable().optional().describe('出发日期 YYYY-MM-DD，传 null 清除'),
      end_date: z.string().nullable().optional().describe('结束日期 YYYY-MM-DD，传 null 清除'),
      status: TRAVEL_TRIP_STATUS_SCHEMA.optional().describe('planning / ongoing / done'),
      summary: z.string().nullable().optional().describe('旅行复盘（Markdown，整体替换），传 null 清除'),
    },
  }, async ({ trip_id, title, destination, start_date, end_date, status, summary }) => {
    try {
      if ([title, destination, start_date, end_date, status, summary].every((value) => value === undefined)) {
        return { content: [{ type: 'text' as const, text: 'Error: title / destination / start_date / end_date / status / summary 至少需要提供一项' }] }
      }
      const existing = await fetchTravelTrip(trip_id)
      if (!existing) return travelTripNotFound(trip_id)
      const normalized = normalizeTravelTripPatch({ title, destination, start_date, end_date, status })
      if (!normalized.ok) return { content: [{ type: 'text' as const, text: `Error: ${normalized.error}` }] }
      const patch = normalized.value
      const nextStart = (patch.start_date !== undefined ? patch.start_date : existing.start_date) as string | null
      const nextEnd = (patch.end_date !== undefined ? patch.end_date : existing.end_date) as string | null
      if (nextStart && nextEnd && nextEnd < nextStart) return { content: [{ type: 'text' as const, text: 'Error: 结束日期不能早于出发日期' }] }
      if (summary !== undefined) {
        const trimmed = summary?.replace(/\r\n?/g, '\n').trim() ?? ''
        if (trimmed.length > MAX_TRAVEL_SUMMARY_LENGTH) return { content: [{ type: 'text' as const, text: `Error: 复盘不能超过 ${MAX_TRAVEL_SUMMARY_LENGTH} 字` }] }
        patch.summary = trimmed || null
      }
      const { data, error } = await supabase.from('travel_trips').update(patch).eq('user_id', USER_ID).eq('id', trip_id).select(TRAVEL_TRIP_COLUMNS).single()
      if (error) return errorResult(error)
      return { content: [{ type: 'text' as const, text: `已更新: ${JSON.stringify(data)}` }] }
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('write_trip_plan', {
    title: 'Write Trip Plan',
    description: '为旅行写入多个计划停留点；replace 会清空已有攻略并需显式确认。',
    inputSchema: {
      trip_id: z.string().describe('旅行 UUID'),
      stops: z.array(TRAVEL_STOP_SCHEMA).describe(`计划停留点，按游览顺序排列，一次最多 ${MAX_TRAVEL_STOPS_PER_WRITE} 个`),
      mode: z.enum(['append', 'replace']).optional().describe('append（默认）/ replace'),
      confirm: z.boolean().optional().describe('mode=replace 时必须显式传 true'),
      written_by: TRAVEL_AUTHOR_SCHEMA.optional().describe('兼容归因字段；通常省略，由运行时记录'),
    },
  }, async ({ trip_id, stops, mode, confirm, written_by }) => {
    try {
      if (stops.length === 0) return { content: [{ type: 'text' as const, text: 'Error: stops 不能为空' }] }
      if (stops.length > MAX_TRAVEL_STOPS_PER_WRITE) return { content: [{ type: 'text' as const, text: `Error: 一次最多写 ${MAX_TRAVEL_STOPS_PER_WRITE} 个点` }] }
      const trip = await fetchTravelTrip(trip_id)
      if (!trip) return travelTripNotFound(trip_id)
      const replace = mode === 'replace'
      if (replace && confirm !== true) return { content: [{ type: 'text' as const, text: 'Error: mode=replace 会清空这次旅行已有的全部攻略点，需显式传 confirm=true' }] }
      // replace 先插新的、再删旧的：插入失败时旧攻略原样还在；删旧的失败时最坏是新旧并存，不会一个点都不剩。
      let currentMax: number | null = null
      let oldIds: string[] = []
      if (replace) {
        const { data: existing, error: existingError } = await supabase.from('travel_plan_stops').select('id').eq('user_id', USER_ID).eq('trip_id', trip_id)
        if (existingError) return errorResult(existingError)
        oldIds = ((existing ?? []) as { id: string }[]).map((row) => row.id)
      } else {
        const { data: last, error: lastError } = await supabase.from('travel_plan_stops').select('sort_order').eq('user_id', USER_ID).eq('trip_id', trip_id).order('sort_order', { ascending: false }).limit(1).maybeSingle()
        if (lastError) return errorResult(lastError)
        currentMax = (last as { sort_order: number } | null)?.sort_order ?? null
      }
      const sortOrders = nextTravelSortOrders(currentMax, stops.length)
      const rows: Record<string, unknown>[] = []
      for (const [index, stop] of stops.entries()) {
        const normalized = normalizeTravelStopInput(stop, sortOrders[index])
        if (!normalized.ok) return { content: [{ type: 'text' as const, text: `Error: 第 ${index + 1} 个点（${stop.name}）: ${normalized.error}` }] }
        rows.push({ ...normalized.value, user_id: USER_ID, trip_id, written_by: written_by ?? 'claude' })
      }
      const { data, error } = await supabase.from('travel_plan_stops').insert(rows).select('id, day_index, sort_order, name')
      if (error) return errorResult(error)
      if (oldIds.length > 0) {
        const { error: deleteError } = await supabase.from('travel_plan_stops').delete().eq('user_id', USER_ID).eq('trip_id', trip_id).in('id', oldIds)
        if (deleteError) {
          return { content: [{ type: 'text' as const, text: `Error: 新攻略 ${data?.length ?? 0} 个点已写入，但旧的 ${oldIds.length} 个点没删掉（${deleteError.message}）。现在新旧并存，可以再 replace 一次，或让用户在 PWA 里删掉旧点。新点: ${JSON.stringify(data)}` }] }
        }
      }
      return { content: [{ type: 'text' as const, text: `已${replace ? '重写' : '追加'}「${trip.title}」攻略 ${data?.length ?? 0} 个点: ${JSON.stringify(data)}` }] }
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('update_trip_stop', {
    title: 'Update Trip Stop',
    description: '更新单个计划停留点。',
    inputSchema: {
      stop_id: z.string().describe('攻略点 UUID'),
      day_index: z.number().int().optional().describe('第几天，出发当天为 1'),
      sort_order: z.number().int().optional().describe('排序值，越小越靠前（read_trip 可看到现有值）'),
      planned_time: z.string().nullable().optional().describe('大致时间，传 null 清除'),
      name: z.string().optional().describe('地点名'),
      address: z.string().nullable().optional().describe('地址，传 null 清除'),
      lng: z.number().nullable().optional().describe('经度，GCJ-02，与 lat 成对；传 null 清除坐标'),
      lat: z.number().nullable().optional().describe('纬度，GCJ-02，与 lng 成对；传 null 清除坐标'),
      reason: z.string().nullable().optional().describe('为什么去（整体替换），传 null 清除'),
      notes: z.string().nullable().optional().describe('注意事项（整体替换），传 null 清除'),
      nav_hint: z.string().nullable().optional().describe('导航提示（整体替换），传 null 清除'),
    },
  }, async ({ stop_id, ...changes }) => {
    try {
      if (Object.values(changes).every((value) => value === undefined)) {
        return { content: [{ type: 'text' as const, text: 'Error: 至少要改一个字段' }] }
      }
      if ((changes.lng === undefined) !== (changes.lat === undefined)) {
        return { content: [{ type: 'text' as const, text: 'Error: 经纬度要成对改' }] }
      }
      const { data: existing, error: existingError } = await supabase.from('travel_plan_stops').select(TRAVEL_STOP_READ_COLUMNS).eq('user_id', USER_ID).eq('id', stop_id).maybeSingle()
      if (existingError) return errorResult(existingError)
      if (!existing) return { content: [{ type: 'text' as const, text: `Error: 未找到攻略点: ${stop_id}（用 read_trip 核对 id）` }] }
      const merged = { ...(existing as TravelStopRow) }
      for (const [key, value] of Object.entries(changes)) {
        if (value !== undefined) (merged as Record<string, unknown>)[key] = value
      }
      const normalized = normalizeTravelStopInput(merged)
      if (!normalized.ok) return { content: [{ type: 'text' as const, text: `Error: ${normalized.error}` }] }
      const { data, error } = await supabase.from('travel_plan_stops').update(normalized.value).eq('user_id', USER_ID).eq('id', stop_id).select(TRAVEL_STOP_READ_COLUMNS).single()
      if (error) return errorResult(error)
      return { content: [{ type: 'text' as const, text: `已更新攻略点: ${JSON.stringify(data)}` }] }
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('delete_trip_stop', {
    title: 'Delete Trip Stop',
    description: '物理删除单个计划停留点；不可恢复，需显式确认。既有打卡保留。',
    inputSchema: {
      stop_id: z.string().describe('攻略点 UUID'),
      confirm: z.boolean().describe('二次确认：必须显式传 true 才执行删除'),
    },
    annotations: { destructiveHint: true },
  }, async ({ stop_id, confirm }) => {
    try {
      if (confirm !== true) return { content: [{ type: 'text' as const, text: 'Error: 删除需显式传 confirm=true' }] }
      const { data, error } = await supabase.from('travel_plan_stops').delete().eq('user_id', USER_ID).eq('id', stop_id).select('id, day_index, name')
      if (error) return errorResult(error)
      if (!data || data.length === 0) return { content: [{ type: 'text' as const, text: `Error: 未找到攻略点: ${stop_id}（用 read_trip 核对 id）` }] }
      return { content: [{ type: 'text' as const, text: `已删除攻略点: ${JSON.stringify(data[0])}` }] }
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('add_travel_comment', {
    title: 'Add Travel Comment',
    description: '在某个旅行打卡点下留言或回复。',
    inputSchema: {
      checkin_id: z.string().describe('打卡 UUID'),
      content: z.string().describe('留言正文'),
      author: TRAVEL_AUTHOR_SCHEMA.optional().describe('兼容归因字段；通常省略，由运行时记录'),
    },
  }, async ({ checkin_id, content, author }) => {
    try {
      const trimmed = content.replace(/\r\n?/g, '\n').trim()
      if (!trimmed) return { content: [{ type: 'text' as const, text: 'Error: 留言不能为空' }] }
      if (trimmed.length > MAX_TRAVEL_COMMENT_LENGTH) return { content: [{ type: 'text' as const, text: `Error: 留言不能超过 ${MAX_TRAVEL_COMMENT_LENGTH} 字` }] }
      const { data: checkin, error: checkinError } = await supabase.from('travel_checkins').select('id, place_name').eq('user_id', USER_ID).eq('id', checkin_id).maybeSingle()
      if (checkinError) return errorResult(checkinError)
      if (!checkin) return { content: [{ type: 'text' as const, text: `Error: 未找到打卡: ${checkin_id}（用 read_trip 核对 id）` }] }
      const { data, error } = await supabase.from('travel_checkin_comments').insert({
        user_id: USER_ID,
        checkin_id,
        author: author ?? 'claude',
        content: trimmed,
      }).select(TRAVEL_COMMENT_COLUMNS).single()
      if (error) return errorResult(error)
      return { content: [{ type: 'text' as const, text: `已留言: ${JSON.stringify(data)}` }] }
    } catch (err) {
      return errorResult(err)
    }
  })
}, { instructions: HAMSTER_MCP_INSTRUCTIONS })
