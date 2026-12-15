/// <reference types="npm:@supabase/functions-js@2.110.8/src/edge-runtime.d.ts" />
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.110.8'
import { isAllowedBrowserOrigin } from '../_shared/cors.ts'
import { getOwnerUserId } from '../_shared/owner.ts'
import { getSupabaseAdminKey, isApprovedSupabaseSecretKey } from '../_shared/supabase_secret.ts'

const GATEWAY_URL = 'https://i.weread.qq.com/api/agent/gateway'
const SKILL_VERSION = '1.0.7'
const REQUEST_TIMEOUT_MS = 30_000
const MAX_RESULT_CHARS = 120_000

type SettingsRow = {
  user_id: string
  enabled: boolean
  api_key: string
  updated_at: string
}

type JsonRpcBody = {
  jsonrpc?: unknown
  id?: unknown
  method?: unknown
  params?: unknown
}

const corsHeadersForOrigin = (origin: string): Record<string, string> => ({
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-veyr-worker-generation-id, x-veyr-worker-claim-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin',
})

const jsonResponse = (
  payload: unknown,
  status: number,
  corsHeaders: Record<string, string>,
) => new Response(JSON.stringify(payload), {
  status,
  headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
})

const verifyUser = async (supabaseUrl: string, apiKey: string, authorization: string) => {
  const response = await fetch(new URL('/auth/v1/user', supabaseUrl), {
    headers: { apikey: apiKey, Authorization: authorization },
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) return ''
  const payload = await response.json().catch(() => null) as { id?: unknown } | null
  return typeof payload?.id === 'string' ? payload.id : ''
}

const ownerIdForRequest = async (
  admin: SupabaseClient,
): Promise<string> => {
  try {
    return getOwnerUserId()
  } catch {
    const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 2 })
    if (error) throw error
    const users = data?.users ?? []
    if (users.length !== 1 || !users[0]?.id) {
      throw new Error('无法唯一确定 Veyr owner')
    }
    return users[0].id
  }
}

const getSettings = async (
  admin: SupabaseClient,
  userId: string,
): Promise<SettingsRow | null> => {
  const { data, error } = await admin
    .from('veyr_weread_settings')
    .select('user_id,enabled,api_key,updated_at')
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw error
  return data as SettingsRow | null
}

const callGateway = async (
  apiKey: string,
  apiName: string,
  args: Record<string, unknown> = {},
) => {
  const response = await fetch(GATEWAY_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      api_name: apiName,
      ...args,
      skill_version: SKILL_VERSION,
    }),
    redirect: 'error',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
  const text = await response.text()
  if (!response.ok) {
    throw new Error(`微信读书 Agent Gateway HTTP ${response.status}: ${text.slice(0, 300)}`)
  }
  let payload: unknown
  try {
    payload = JSON.parse(text)
  } catch {
    throw new Error('微信读书 Agent Gateway 返回了非 JSON 响应')
  }
  if (payload && typeof payload === 'object') {
    const object = payload as Record<string, unknown>
    const code = object.errcode ?? object.error_code ?? object.code
    if (typeof code === 'number' && code !== 0) {
      throw new Error(`微信读书 Agent Gateway 错误 ${code}: ${String(object.errmsg ?? object.message ?? '未知错误')}`)
    }
  }
  return payload
}

const truncateResult = (value: unknown) => {
  const text = JSON.stringify(value)
  if (text.length <= MAX_RESULT_CHARS) return text
  return JSON.stringify({
    truncated: true,
    note: '返回内容过长，已截断；请缩小范围或使用分页参数。',
    preview: text.slice(0, MAX_RESULT_CHARS),
  })
}

const toolResult = (value: unknown) => ({
  content: [{ type: 'text', text: truncateResult(value) }],
})

const toolError = (message: string) => ({
  isError: true,
  content: [{ type: 'text', text: message }],
})

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}

const isNonEmptyValue = (value: unknown) => {
  if (Array.isArray(value)) return value.length > 0
  if (value && typeof value === 'object') return Object.keys(value as Record<string, unknown>).length > 0
  return Boolean(value)
}

const compactShelfResult = (
  value: unknown,
  options: { offset?: number; count?: number; keyword?: string } = {},
) => {
  const source = asRecord(value)
  const sourceBooks = Array.isArray(source.books) ? source.books : []
  const sourceAlbums = Array.isArray(source.albums) ? source.albums : []
  const sourceArchives = Array.isArray(source.archive) ? source.archive : []

  const books = sourceBooks.map((item) => {
    const book = asRecord(item)
    return {
      bookId: book.bookId,
      title: book.title,
      author: book.author,
      category: book.category,
      readUpdateTime: book.readUpdateTime,
      finishReading: book.finishReading,
      updateTime: book.updateTime,
      isTop: book.isTop,
      secret: book.secret,
      readerLink: book.readerLink,
      deepLink: book.deepLink,
    }
  })

  const albums = sourceAlbums.map((item) => {
    const album = asRecord(item)
    const info = asRecord(album.albumInfo)
    const extra = asRecord(album.albumInfoExtra)
    return {
      albumInfo: {
        albumId: info.albumId,
        name: info.name,
        authorName: info.authorName,
        trackCount: info.trackCount,
        finishStatus: info.finishStatus,
        finish: info.finish,
        payType: info.payType,
        updateTime: info.updateTime,
      },
      albumInfoExtra: {
        secret: extra.secret,
        lecturePaid: extra.lecturePaid,
        lectureReadUpdateTime: extra.lectureReadUpdateTime,
        isTop: extra.isTop,
      },
    }
  })

  const mpPresent = isNonEmptyValue(source.mp)
  const privateBooks = books.filter((book) => Number(book.secret) === 1).length
  const privateAlbums = albums.filter((album) => Number(album.albumInfoExtra.secret) === 1).length
  const publicBooks = books.filter((book) => Number(book.secret) !== 1).length
  const publicAlbums = albums.filter((album) => Number(album.albumInfoExtra.secret) !== 1).length

  const keyword = String(options.keyword ?? '').trim()
  const foldedKeyword = keyword.toLocaleLowerCase()
  const entries = [
    ...books.map((book) => ({
      kind: 'book' as const,
      book,
      searchText: `${String(book.title ?? '')}\n${String(book.author ?? '')}`.toLocaleLowerCase(),
    })),
    ...albums.map((album) => ({
      kind: 'album' as const,
      album,
      searchText: `${String(album.albumInfo.name ?? '')}\n${String(album.albumInfo.authorName ?? '')}`.toLocaleLowerCase(),
    })),
  ]
  const filtered = foldedKeyword
    ? entries.filter((entry) => entry.searchText.includes(foldedKeyword))
    : entries
  const offset = Math.min(Math.max(Math.floor(options.offset ?? 0), 0), filtered.length)
  const count = Math.min(Math.max(Math.floor(options.count ?? 40), 1), 100)
  const page = filtered.slice(offset, offset + count)
  const nextOffset = offset + page.length < filtered.length ? offset + page.length : null
  const pageBooks = page.filter((entry) => entry.kind === 'book').map((entry) => entry.book)
  const pageAlbums = page.filter((entry) => entry.kind === 'album').map((entry) => entry.album)

  return {
    visibleCount: books.length + albums.length + (mpPresent ? 1 : 0),
    electronicBookCount: books.length,
    albumCount: albums.length,
    mpPresent,
    publicCount: publicBooks + publicAlbums,
    privateCount: privateBooks + privateAlbums + (mpPresent ? 1 : 0),
    keyword: keyword || null,
    matchedCount: filtered.length,
    offset,
    pageCount: page.length,
    nextOffset,
    hasMore: nextOffset !== null,
    books: pageBooks,
    albums: pageAlbums,
    archive: sourceArchives.map((item) => {
      const archive = asRecord(item)
      const bookIds = Array.isArray(archive.bookIds) ? archive.bookIds : []
      return {
        name: archive.name,
        bookCount: bookIds.length,
      }
    }),
    upgrade_info: source.upgrade_info,
  }
}

const TOOLS = [
  {
    name: 'weread_search',
    description: '搜索微信读书。找书默认 scope=10；全文搜索可用 scope=12。context 传触发本次搜索的用户原话和最少必要上下文。',
    inputSchema: {
      type: 'object',
      properties: {
        keyword: { type: 'string', description: '核心检索词' },
        context: { type: 'string', description: '触发本次搜索的用户原话；多轮时附最少必要上下文，不含凭据' },
        scope: { type: 'integer', description: '0=全部, 10=电子书, 12=全文, 16=网文, 14=有声, 6=作者, 13=书单, 2=公众号, 4=文章', default: 10 },
        maxIdx: { type: 'integer', minimum: 0 },
        count: { type: 'integer', minimum: 1, maximum: 50 },
      },
      required: ['keyword', 'context'],
      additionalProperties: false,
    },
  },
  {
    name: 'weread_shelf',
    description: '读取当前用户微信读书个人书架。默认分页返回，不把大书架整份塞给模型；keyword 可只搜个人书架中的书名/作者。nextOffset 非空时可继续下一页。',
    inputSchema: {
      type: 'object',
      properties: {
        offset: { type: 'integer', minimum: 0, default: 0, description: '书架分页起点；继续翻页时使用上一页 nextOffset' },
        count: { type: 'integer', minimum: 1, maximum: 100, default: 40, description: '本页最多返回条目数' },
        keyword: { type: 'string', description: '可选，只在当前用户个人书架中按书名/作者包含匹配；不会退化成全站目录搜索' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'weread_notebooks',
    description: '读取个人笔记本概览。noteCount 是划线数；总笔记口径为 reviewCount + noteCount + bookmarkCount。',
    inputSchema: {
      type: 'object',
      properties: {
        count: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
        lastSort: { type: 'integer', description: '上一页最后一项 sort，游标翻页' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'weread_book_notes',
    description: '读取一本书的个人可导出笔记内容：划线 + 个人想法/点评。书签仅有数量，官方接口不提供书签内容。',
    inputSchema: {
      type: 'object',
      properties: {
        bookId: { type: 'string' },
        synckey: { type: 'integer', minimum: 0, default: 0 },
        count: { type: 'integer', minimum: 1, maximum: 100, default: 50 },
      },
      required: ['bookId'],
      additionalProperties: false,
    },
  },
  {
    name: 'weread_multi_book_notes',
    description: '一次读取 2-6 本书的个人划线 + 想法/点评，按 bookId 分组返回。适合比较多本书或一次查几本，不要为了同一请求逐本重复调用 weread_book_notes。',
    inputSchema: {
      type: 'object',
      properties: {
        bookIds: {
          type: 'array',
          items: { type: 'string' },
          minItems: 2,
          maxItems: 6,
          description: '2-6 个微信读书 bookId；重复项会自动去重',
        },
        synckey: { type: 'integer', minimum: 0, default: 0 },
        count: { type: 'integer', minimum: 1, maximum: 100, default: 50, description: '每本书最多读取多少条个人想法/点评' },
      },
      required: ['bookIds'],
      additionalProperties: false,
    },
  },
  {
    name: 'weread_book_progress',
    description: '读取一本书的个人阅读进度和累计阅读时长。progress 为 0-100 的百分比整数。',
    inputSchema: {
      type: 'object',
      properties: { bookId: { type: 'string' } },
      required: ['bookId'],
      additionalProperties: false,
    },
  },
  {
    name: 'weread_companion_mark',
    description: '记录 Veyr 对某本微信读书内容的陪读状态。只保存 bookId/状态/可选条目ID，不复制划线、想法或书评正文；旧内容仍可从微信读书重新读取。',
    inputSchema: {
      type: 'object',
      properties: {
        bookId: { type: 'string' },
        state: { type: 'string', enum: ['seen', 'discussed'] },
        itemType: { type: 'string', description: '可选，如 highlight/thought/review/book' },
        itemId: { type: 'string', description: '可选，微信读书原条目ID；不存正文' },
        progress: { type: 'integer', minimum: 0, maximum: 100 },
      },
      required: ['bookId', 'state'],
      additionalProperties: false,
    },
  },
  {
    name: 'weread_reading_stats',
    description: '读取个人微信读书统计。时长字段按官方定义均以秒为主；mode 可为 weekly/monthly/annually/overall。',
    inputSchema: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['weekly', 'monthly', 'annually', 'overall'], default: 'monthly' },
        baseTime: { type: 'integer', description: '可选 Unix 时间戳；服务端归一到对应自然周期' },
      },
      additionalProperties: false,
    },
  },
] as const

const executeTool = async (
  apiKey: string,
  name: string,
  args: Record<string, unknown>,
  admin?: SupabaseClient,
  userId?: string,
) => {
  switch (name) {
    case 'weread_search': {
      const keyword = typeof args.keyword === 'string' ? args.keyword.trim() : ''
      const context = typeof args.context === 'string' ? args.context.trim() : ''
      if (!keyword || !context) return toolError('weread_search 需要 keyword 和 context')
      return toolResult(await callGateway(apiKey, '/store/search', {
        keyword,
        context,
        scope: Number.isInteger(args.scope) ? args.scope : 10,
        ...(Number.isInteger(args.maxIdx) ? { maxIdx: args.maxIdx } : {}),
        ...(Number.isInteger(args.count) ? { count: args.count } : {}),
      }))
    }
    case 'weread_shelf':
      return toolResult(compactShelfResult(
        await callGateway(apiKey, '/shelf/sync'),
        {
          offset: Number.isInteger(args.offset) ? Number(args.offset) : 0,
          count: Number.isInteger(args.count) ? Number(args.count) : 40,
          keyword: typeof args.keyword === 'string' ? args.keyword : '',
        },
      ))
    case 'weread_notebooks':
      return toolResult(await callGateway(apiKey, '/user/notebooks', {
        count: Number.isInteger(args.count) ? args.count : 20,
        ...(Number.isInteger(args.lastSort) ? { lastSort: args.lastSort } : {}),
      }))
    case 'weread_book_notes': {
      const bookId = typeof args.bookId === 'string' ? args.bookId.trim() : ''
      if (!bookId) return toolError('weread_book_notes 需要 bookId')
      const [highlights, thoughts] = await Promise.all([
        callGateway(apiKey, '/book/bookmarklist', { bookId }),
        callGateway(apiKey, '/review/list/mine', {
          bookid: bookId,
          synckey: Number.isInteger(args.synckey) ? args.synckey : 0,
          count: Number.isInteger(args.count) ? args.count : 50,
        }),
      ])
      return toolResult({
        bookId,
        contentScope: 'personal_highlights_and_thoughts',
        bookmarkContentAvailable: false,
        highlights,
        thoughts,
      })
    }
    case 'weread_multi_book_notes': {
      const rawIds = Array.isArray(args.bookIds) ? args.bookIds : []
      const bookIds = Array.from(new Set(
        rawIds
          .filter((item): item is string => typeof item === 'string')
          .map((item) => item.trim())
          .filter(Boolean),
      )).slice(0, 6)
      if (bookIds.length < 2) return toolError('weread_multi_book_notes 需要 2-6 个不同的 bookId')

      const synckey = Number.isInteger(args.synckey) ? Number(args.synckey) : 0
      const count = Number.isInteger(args.count)
        ? Math.min(100, Math.max(1, Number(args.count)))
        : 50

      const readOne = async (bookId: string) => {
        try {
          const [highlights, thoughts] = await Promise.all([
            callGateway(apiKey, '/book/bookmarklist', { bookId }),
            callGateway(apiKey, '/review/list/mine', {
              bookid: bookId,
              synckey,
              count,
            }),
          ])
          return {
            bookId,
            ok: true,
            contentScope: 'personal_highlights_and_thoughts',
            bookmarkContentAvailable: false,
            highlights,
            thoughts,
          }
        } catch (error) {
          return {
            bookId,
            ok: false,
            error: error instanceof Error ? error.message : '读取失败',
          }
        }
      }

      const results: Array<Record<string, unknown>> = []
      for (let offset = 0; offset < bookIds.length; offset += 3) {
        const batch = bookIds.slice(offset, offset + 3)
        results.push(...await Promise.all(batch.map(readOne)))
      }

      return toolResult({
        requestedCount: bookIds.length,
        successCount: results.filter((item) => item.ok === true).length,
        failureCount: results.filter((item) => item.ok !== true).length,
        books: results,
      })
    }
    case 'weread_book_progress': {
      const bookId = typeof args.bookId === 'string' ? args.bookId.trim() : ''
      if (!bookId) return toolError('weread_book_progress 需要 bookId')
      return toolResult(await callGateway(apiKey, '/book/getprogress', { bookId }))
    }
    case 'weread_companion_mark': {
      const bookId = typeof args.bookId === 'string' ? args.bookId.trim() : ''
      const state = args.state === 'discussed' ? 'discussed' : 'seen'
      if (!bookId) return toolError('weread_companion_mark 需要 bookId')
      if (!admin || !userId) return toolError('陪读状态存储不可用')
      const now = new Date().toISOString()
      const progress = Number.isInteger(args.progress) ? Math.min(100, Math.max(0, Number(args.progress))) : null
      const { data: companion, error: upsertError } = await admin.from('veyr_weread_companion_books').upsert({
        user_id: userId,
        book_id: bookId,
        last_checked_at: now,
        ...(progress !== null ? { last_progress: progress } : {}),
        ...(state === 'discussed' ? { last_discussed_at: now } : {}),
        updated_at: now,
      }, { onConflict: 'user_id,book_id' }).select('id').single()
      if (upsertError) return toolError(upsertError.message)
      if (state === 'discussed') {
        const itemType = typeof args.itemType === 'string' && args.itemType.trim() ? args.itemType.trim().slice(0, 40) : 'book'
        const itemId = typeof args.itemId === 'string' ? args.itemId.trim().slice(0, 300) : ''
        const { error } = await admin.from('veyr_weread_discussions').upsert({
          user_id: userId,
          companion_id: companion.id,
          item_type: itemType,
          item_id: itemId,
          discussed_at: now,
        }, { onConflict: 'user_id,companion_id,item_type,item_id' })
        if (error) return toolError(error.message)
      }
      return toolResult({ bookId, state, storedBody: false })
    }
    case 'weread_reading_stats':
      return toolResult(await callGateway(apiKey, '/readdata/detail', {
        mode: typeof args.mode === 'string' ? args.mode : 'monthly',
        ...(Number.isInteger(args.baseTime) ? { baseTime: args.baseTime } : {}),
      }))
    default:
      return toolError(`未知微信读书工具：${name}`)
  }
}

Deno.serve(async (request) => {
  const origin = request.headers.get('origin') ?? ''
  const corsHeaders = corsHeadersForOrigin(origin)

  try {
    if (origin && !isAllowedBrowserOrigin(origin)) {
      return jsonResponse({ error: '来源不允许' }, 403, corsHeaders)
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
    if (request.method !== 'POST') return jsonResponse({ error: '只支持 POST' }, 405, corsHeaders)

    const authorization = request.headers.get('authorization') ?? ''
    const apiKey = request.headers.get('apikey') ?? ''
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
    if (!authorization || !apiKey || !supabaseUrl) {
      return jsonResponse({ error: '缺少身份或服务配置' }, 401, corsHeaders)
    }

    const admin = createClient(supabaseUrl, getSupabaseAdminKey(), {
      auth: { autoRefreshToken: false, persistSession: false },
    })
    const workerGenerationId = request.headers.get('x-veyr-worker-generation-id')?.trim() ?? ''
    const workerClaimToken = request.headers.get('x-veyr-worker-claim-token')?.trim() ?? ''
    const internalWorker = isApprovedSupabaseSecretKey(apiKey) && Boolean(workerGenerationId && workerClaimToken)

    let userId = ''
    if (internalWorker) {
      const { data: generation, error: generationError } = await admin
        .from('veyr_chat_generations')
        .select('user_id')
        .eq('id', workerGenerationId)
        .eq('worker_claim_token', workerClaimToken)
        .eq('worker_state', 'running')
        .eq('background_mode', 'detached')
        .maybeSingle()
      if (generationError || !generation) {
        return jsonResponse({ error: '后台任务 claim 无效或已过期' }, 403, corsHeaders)
      }
      userId = generation.user_id
    } else {
      userId = await verifyUser(supabaseUrl, apiKey, authorization)
      if (!userId) return jsonResponse({ error: '身份令牌无效' }, 401, corsHeaders)
    }

    const ownerId = await ownerIdForRequest(admin)
    if (userId !== ownerId) return jsonResponse({ error: '无权访问' }, 403, corsHeaders)

    const body = await request.json().catch(() => null) as (JsonRpcBody & {
      action?: unknown
      enabled?: unknown
      api_key?: unknown
      clear_key?: unknown
    }) | null
    if (!body) return jsonResponse({ error: '请求体无效' }, 400, corsHeaders)

    if (typeof body.action === 'string') {
      if (body.action === 'companion_list') {
        const { data, error } = await admin
          .from('veyr_weread_companion_books')
          .select('id,book_id,kind,title,author,read_update_time,finish_reading,last_checked_at,last_progress,last_discussed_at,updated_at,veyr_weread_discussions(count)')
          .eq('user_id', userId)
          .order('read_update_time', { ascending: false, nullsFirst: false })
          .order('updated_at', { ascending: false })
        if (error) throw error
        return jsonResponse({
          books: (data ?? []).map((row: Record<string, unknown>) => ({
            ...row,
            discussion_count: Array.isArray(row.veyr_weread_discussions)
              ? Number((row.veyr_weread_discussions[0] as Record<string, unknown> | undefined)?.count ?? 0)
              : 0,
            veyr_weread_discussions: undefined,
          })),
        }, 200, corsHeaders)
      }

      if (body.action === 'companion_sync_shelf') {
        const row = await getSettings(admin, userId)
        if (!row?.api_key) return jsonResponse({ error: '还没有保存微信读书 API Key' }, 400, corsHeaders)
        const shelf = asRecord(await callGateway(row.api_key, '/shelf/sync'))
        const books = Array.isArray(shelf.books) ? shelf.books.map(asRecord) : []
        const albums = Array.isArray(shelf.albums) ? shelf.albums.map(asRecord) : []
        const records = [
          ...books.map((book) => ({
            user_id: userId,
            book_id: String(book.bookId ?? ''),
            kind: 'book',
            title: typeof book.title === 'string' ? book.title : null,
            author: typeof book.author === 'string' ? book.author : null,
            read_update_time: Number.isFinite(Number(book.readUpdateTime)) ? Number(book.readUpdateTime) : null,
            finish_reading: typeof book.finishReading === 'boolean' ? book.finishReading : Number(book.finishReading) === 1,
            updated_at: new Date().toISOString(),
          })),
          ...albums.map((album) => {
            const info = asRecord(album.albumInfo)
            const extra = asRecord(album.albumInfoExtra)
            return {
              user_id: userId,
              book_id: String(info.albumId ?? ''),
              kind: 'album',
              title: typeof info.name === 'string' ? info.name : null,
              author: typeof info.authorName === 'string' ? info.authorName : null,
              read_update_time: Number.isFinite(Number(extra.lectureReadUpdateTime)) ? Number(extra.lectureReadUpdateTime) : null,
              finish_reading: Boolean(info.finish),
              updated_at: new Date().toISOString(),
            }
          }),
        ].filter((item) => item.book_id)
        if (records.length > 0) {
          const { error } = await admin.from('veyr_weread_companion_books').upsert(records, { onConflict: 'user_id,book_id' })
          if (error) throw error
        }
        return jsonResponse({ synced: records.length }, 200, corsHeaders)
      }

      if (body.action === 'companion_delete') {
        const ids = Array.isArray((body as Record<string, unknown>).book_ids)
          ? ((body as Record<string, unknown>).book_ids as unknown[]).filter((id): id is string => typeof id === 'string' && id.trim().length > 0).slice(0, 500)
          : []
        if (ids.length > 0) {
          const { error } = await admin.from('veyr_weread_companion_books').delete().eq('user_id', userId).in('book_id', ids)
          if (error) throw error
        }
        return jsonResponse({ deleted: ids.length }, 200, corsHeaders)
      }

      if (body.action === 'companion_clear') {
        const { error } = await admin.from('veyr_weread_companion_books').delete().eq('user_id', userId)
        if (error) throw error
        return jsonResponse({ cleared: true }, 200, corsHeaders)
      }

      if (body.action === 'companion_merge') {
        const sourceBookId = typeof (body as Record<string, unknown>).source_book_id === 'string' ? String((body as Record<string, unknown>).source_book_id) : ''
        const targetBookId = typeof (body as Record<string, unknown>).target_book_id === 'string' ? String((body as Record<string, unknown>).target_book_id) : ''
        const userClient = createClient(supabaseUrl, apiKey, { global: { headers: { Authorization: authorization, apikey: apiKey } } })
        const { data, error } = await userClient.rpc('veyr_merge_weread_companion_books', { p_source_book_id: sourceBookId, p_target_book_id: targetBookId })
        if (error) throw error
        return jsonResponse({ result: data }, 200, corsHeaders)
      }

      if (body.action === 'settings_get') {
        const row = await getSettings(admin, userId)
        return jsonResponse({
          enabled: row?.enabled === true,
          keyConfigured: Boolean(row?.api_key),
          updatedAt: row?.updated_at ?? null,
          skillVersion: SKILL_VERSION,
        }, 200, corsHeaders)
      }

      if (body.action === 'settings_save') {
        const current = await getSettings(admin, userId)
        const clearKey = body.clear_key === true
        const incomingKey = typeof body.api_key === 'string' ? body.api_key.trim() : ''
        const nextKey = clearKey ? '' : incomingKey || current?.api_key || ''
        const enabled = body.enabled === true

        if (nextKey && (!nextKey.startsWith('wrk-') || nextKey.length < 12 || nextKey.length > 512)) {
          return jsonResponse({ error: '微信读书 API Key 格式无效，应以 wrk- 开头' }, 400, corsHeaders)
        }
        if (enabled && !nextKey) {
          return jsonResponse({ error: '启用微信读书前需要先保存 API Key' }, 400, corsHeaders)
        }

        if (!nextKey) {
          await admin.from('veyr_weread_settings').delete().eq('user_id', userId)
          return jsonResponse({ enabled: false, keyConfigured: false }, 200, corsHeaders)
        }

        const { error } = await admin.from('veyr_weread_settings').upsert({
          user_id: userId,
          enabled,
          api_key: nextKey,
          updated_at: new Date().toISOString(),
        }, { onConflict: 'user_id' })
        if (error) throw error
        return jsonResponse({ enabled, keyConfigured: true }, 200, corsHeaders)
      }

      if (body.action === 'settings_test') {
        const row = await getSettings(admin, userId)
        if (!row?.api_key) return jsonResponse({ error: '还没有保存微信读书 API Key' }, 400, corsHeaders)
        const listed = await callGateway(row.api_key, '/_list')
        return jsonResponse({
          ok: true,
          skillVersion: SKILL_VERSION,
          gateway: 'WeChat Reading Agent Gateway',
          response: listed,
        }, 200, corsHeaders)
      }

      return jsonResponse({ error: '未知设置 action' }, 400, corsHeaders)
    }

    const id = body.id ?? null
    if (body.jsonrpc !== '2.0' || typeof body.method !== 'string') {
      return jsonResponse({ jsonrpc: '2.0', id, error: { code: -32600, message: 'Invalid Request' } }, 200, corsHeaders)
    }

    const settings = await getSettings(admin, userId)

    if (body.method === 'tools/list') {
      return jsonResponse({
        jsonrpc: '2.0',
        id,
        result: { tools: settings?.enabled && settings.api_key ? TOOLS : [] },
      }, 200, corsHeaders)
    }

    if (body.method === 'tools/call') {
      if (!settings?.enabled || !settings.api_key) {
        return jsonResponse({
          jsonrpc: '2.0',
          id,
          result: toolError('微信读书接入尚未启用或未配置 API Key'),
        }, 200, corsHeaders)
      }
      const params = body.params && typeof body.params === 'object'
        ? body.params as Record<string, unknown>
        : {}
      const name = typeof params.name === 'string' ? params.name : ''
      const args = params.arguments && typeof params.arguments === 'object'
        ? params.arguments as Record<string, unknown>
        : {}
      const result = await executeTool(settings.api_key, name, args, admin, userId)
      return jsonResponse({ jsonrpc: '2.0', id, result }, 200, corsHeaders)
    }

    return jsonResponse({
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: 'Method not found' },
    }, 200, corsHeaders)
  } catch (error) {
    console.error('[veyr-weread-mcp] request failed', error instanceof Error ? error.message : String(error))
    return jsonResponse({
      error: error instanceof Error ? error.message : '微信读书接入发生未知错误',
    }, 500, corsHeaders)
  }
})
