// Bounded, data-only tool history. Shared by browser and server; no model call.
export const TOOL_HISTORY_NAME = 'read_recent_tool_history'
export const TOOL_HISTORY_MAX_BYTES = 2048
export const TOOL_HISTORY_MAX_ROUNDS = 6
export const TOOL_HISTORY_MIN_TEXT = 80
const encoder = new TextEncoder()
const bytes = (value: unknown) => encoder.encode(JSON.stringify(value)).byteLength
const object = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
const parse = (value: unknown): unknown => {
  if (typeof value !== 'string') return value
  try { return JSON.parse(value) } catch { return null }
}
const clean = (value: string, limit: number): string => Array.from(value
  .replace(/(?:Bearer\s+)[A-Za-z0-9._~+/=-]+/giu, '[credential omitted]')
  .replace(/\b(?:sb_secret_|sk-[A-Za-z0-9_-]{4}|gh[pousr]_|github_pat_|xox[baprs]-)[A-Za-z0-9_-]+/gu, '[credential omitted]')
  .replace(/((?:api[_ -]?key|access[_ -]?token|authorization|password|secret|cookie)\s*["']?\s*[:=]\s*["']?)[^\s"'&,;}]+/giu, '$1[credential omitted]'))
  .slice(0, limit).join('')
const safeUrl = (value: string) => {
  try {
    const url = new URL(value)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return ''
    for (const key of [...url.searchParams.keys()]) if (/key|token|auth|secret|password|signature|cookie|session|credential/iu.test(key)) url.searchParams.delete(key)
    return url.href.length <= 2048 ? clean(url.href, 2049) : ''
  } catch { return '' }
}
const SAFE_ARGS = new Set(['query','queries','q','search','search_query','search_queries','keyword','keywords','source','sources','provider','id','ids','entry_ids','file_id','document_id','message_id','session_id','name','title','url','path','start','end','limit','offset','page','chapter','position','position_start','position_end','start_line','end_line','domain','domains','language','repository','repository_full_name','ref'])
const SAFE_RESULT_FIELDS = new Set(['id','file_id','document_id','memory_id','message_id','result_id','title','name','url','link','source','provider','snippet','excerpt','status','count','total','total_results'])
const isMetaTool = (name: string) => name === TOOL_HISTORY_NAME || name.startsWith('ext_home__')
  || /(?:^|_)router$|^home_mcp$|^read_skill$|^generate_image$|^present_asset$|^recover_recent_image_jobs$/u.test(name)
  || (!name.startsWith('ext_') && /^(?:read_veyr_self(?:_profile)?|update_veyr_self_profile|list_intimacy_preferences|upsert_intimacy_preference|consult_voss|leave_voss_question|roll_dice|open_wiki_relationship_review|record_wiki_relationship_vote|cli_set_self_alarm|(?:add|update|delete|complete|write|upsert|record)_[a-z0-9_]+)$/u.test(name))
export type ToolHistoryCall = { name: string; status: 'success' | 'failure' | 'empty' | 'unknown'; args?: Record<string, string | number | boolean | string[]>; refs?: Record<string, string | number>[] }
export type ToolHistoryDraft = { calls: ToolHistoryCall[]; omitted: number; replyNotes?: string[] }
export type ToolHistoryRound = ToolHistoryDraft & { messageId: string; generationId: string; createdAt: number }
export const emptyToolHistory = (): ToolHistoryDraft => ({ calls: [], omitted: 0 })

const safeFields = (value: unknown) => {
  const row = object(parse(value))
  const out: NonNullable<ToolHistoryCall['args']> = {}
  if (!row) return out
  for (const [key, val] of Object.entries(row)) {
    if (!SAFE_ARGS.has(key)) continue
    if (typeof val === 'string') out[key] = key === 'url' ? safeUrl(val) : clean(val, 2049)
    else if (typeof val === 'number' && Number.isFinite(val) || typeof val === 'boolean') out[key] = val
    else if (Array.isArray(val)) out[key] = val.filter((item): item is string => typeof item === 'string').slice(0, 12).map(item => clean(item, 2049))
  }
  return out
}
const safeRefs = (value: unknown): NonNullable<ToolHistoryCall['refs']> => {
  const rows: NonNullable<ToolHistoryCall['refs']> = []
  let visited = 0
  const visit = (val: unknown, depth: number) => {
    if (++visited > 60 || depth > 4 || rows.length >= 5) return
    if (Array.isArray(val)) { for (const item of val.slice(0, 12)) visit(item, depth + 1); return }
    const obj = object(val)
    if (!obj) return
    const ref: Record<string, string | number> = {}
    for (const [key, item] of Object.entries(obj)) {
      if (!SAFE_RESULT_FIELDS.has(key)) continue
      if (typeof item === 'string') {
        const v = key === 'url' || key === 'link' ? safeUrl(item) : clean(item, key === 'snippet' || key === 'excerpt' ? 220 : 180)
        if (v) ref[key] = v
      } else if (typeof item === 'number' && Number.isFinite(item)) ref[key] = item
    }
    if (Object.keys(ref).length) rows.push(ref)
    for (const key of ['results','items','sources','references','matches','data','result','content']) {
      if (key in obj) {
        const next = obj[key]
        visit(typeof next === 'string' && next.length <= 100000 ? parse(next) : next, depth + 1)
      }
    }
  }
  // Existing returned data is already in memory. Never copy a whole raw result
  // into the persistent ledger. For plain-text results preserve only links.
  const parsed = typeof value === 'string' && value.length > 200000 ? null : parse(value)
  visit(parsed, 0)
  if (typeof value === 'string' && rows.length < 5) {
    for (const match of value.slice(0, 16000).matchAll(/https?:\/\/[^\s<>"'\])}]+/gu)) {
      const url = safeUrl(match[0])
      if (url && !rows.some(row => row.url === url || row.link === url)) rows.push({ url })
      if (rows.length >= 5) break
    }
  }
  return rows
}
const sanitizeCall = (value: unknown): ToolHistoryCall | null => {
  const row = object(value)
  const name = typeof row?.name === 'string' ? row.name.slice(0, 100) : ''
  if (!row || !/^[A-Za-z0-9_.:-]+$/u.test(name) || isMetaTool(name)) return null
  const status = ['success','failure','empty','unknown'].includes(String(row.status)) ? row.status as ToolHistoryCall['status'] : 'unknown'
  const args = safeFields(row.args)
  const refs = safeRefs(row.refs)
  return { name, status, ...(Object.keys(args).length ? { args } : {}), ...(refs.length ? { refs } : {}) }
}
// Prefer all actual calls/queries to redundant excerpts; if a turn genuinely
// exceeds the byte budget, explicitly count the dropped records.
export const appendToolHistoryCall = (draft: ToolHistoryDraft, raw: unknown): ToolHistoryDraft => {
  const call = sanitizeCall(raw)
  if (!call) return draft
  const next: ToolHistoryDraft = { calls: [...draft.calls, call], omitted: draft.omitted }
  if (bytes(next) <= TOOL_HISTORY_MAX_BYTES) return next
  const compact = next.calls.map((entry) => {
    const { refs, ...rest } = entry
    return { ...rest, ...(refs?.length ? { refs: refs.map(ref => Object.fromEntries(Object.entries(ref).filter(([key]) => key !== 'snippet' && key !== 'excerpt'))) } : {}) }
  })
  if (bytes({ calls: compact, omitted: next.omitted }) <= TOOL_HISTORY_MAX_BYTES) return { calls: compact, omitted: next.omitted }
  const queries = compact.map(({ name, status, args }) => ({ name, status, ...(args ? { args } : {}) }))
  if (bytes({ calls: queries, omitted: next.omitted }) <= TOOL_HISTORY_MAX_BYTES) return { calls: queries, omitted: next.omitted }
  const small = { calls: queries.map(({ name, status }) => ({ name, status })), omitted: next.omitted + 1 }
  // Keep precise prior queries when possible, and don't silently turn a
  // truncated keyword into a different query.
  const retained = { calls: draft.calls, omitted: draft.omitted + 1 }
  if (bytes(retained) <= TOOL_HISTORY_MAX_BYTES && draft.calls.length) return retained
  while (bytes(small) > TOOL_HISTORY_MAX_BYTES && small.calls.length) { small.calls.pop(); small.omitted++ }
  return small
}
export const normalizeToolHistory = (raw: unknown): ToolHistoryDraft => {
  const row = object(raw)
  let draft = emptyToolHistory()
  if (!row || !Array.isArray(row.calls)) return draft
  for (const call of row.calls.slice(0, 64)) draft = appendToolHistoryCall(draft, call)
  draft.omitted = Math.min(999999, draft.omitted + Math.max(0, Math.floor(Number(row.omitted) || 0)) + Math.max(0, row.calls.length - 64))
  while (bytes(draft) > TOOL_HISTORY_MAX_BYTES && draft.calls.length) { draft.calls.pop(); draft.omitted++ }
  if (Array.isArray(row.replyNotes)) {
    const replyNotes = row.replyNotes.filter((v): v is string => typeof v === 'string').slice(0,2).map(v => clean(v,160))
    if (replyNotes.length && bytes({...draft,replyNotes}) <= TOOL_HISTORY_MAX_BYTES) draft.replyNotes=replyNotes
  }
  return draft
}
// Keep explicitly written conclusion / exclusion / next-step sentences as
// attributed reply excerpts, never as newly verified facts.
export const attachToolHistoryReplyNotes = (draft:ToolHistoryDraft, visible:string):ToolHistoryDraft => {
  const replyNotes:string[]=[]
  for (const line of visible.slice(0,16000).split(/\n+/u)) {
    const text=line.trim()
    if (!/^(?:[-*#\s\d.、]*)(?:结论|已确认|已排除|排除项|未找到|下一步|后续线索|conclusion|next step|ruled out)\s*[:：]/iu.test(text)) continue
    const note=clean(text,160)
    if (note && bytes({...draft,replyNotes:[...replyNotes,note]})<=TOOL_HISTORY_MAX_BYTES) replyNotes.push(note)
    if(replyNotes.length>=2)break
  }
  return replyNotes.length ? {...draft,replyNotes}:draft
}
export const recordToolHistoryCall = (draft: ToolHistoryDraft, name: string, args: unknown, ok: boolean, result: string) => {
  if (isMetaTool(name)) return draft
  const parsed = result.length <= 200000 ? object(parse(result)) : null
  const empty = parsed && (parsed.total === 0 || parsed.count === 0 || ['results','items','matches'].some(k => Array.isArray(parsed[k]) && (parsed[k] as unknown[]).length === 0))
  return appendToolHistoryCall(draft, { name, args: safeFields(args), status: ok ? empty ? 'empty' : 'success' : 'failure', refs: safeRefs(result) })
}
export const eligibleToolHistoryReply = (text: string, finish: string, blocked = false): boolean =>
  !blocked && /^(?:stop|end_turn|eos|eos_token|stop_sequence|completed)$/iu.test(finish.trim())
  && Array.from(text.replace(/\s/gu, '')).length >= TOOL_HISTORY_MIN_TEXT
export const normalizeToolHistoryRounds = (value: unknown): ToolHistoryRound[] => {
  if (!Array.isArray(value)) return []
  return value.slice(0, TOOL_HISTORY_MAX_ROUNDS).flatMap(raw => {
    const row = object(raw)
    if (!row || typeof row.messageId !== 'string' || typeof row.generationId !== 'string' || typeof row.createdAt !== 'number' || !Number.isFinite(row.createdAt)) return []
    const draft = normalizeToolHistory(row)
    return draft.calls.length ? [{ ...draft, messageId: row.messageId.slice(0,100), generationId: row.generationId.slice(0,100), createdAt: row.createdAt }] : []
  })
}
export const selectToolHistoryRounds = (value: unknown, branchMessageIds: Iterable<string>) => {
  const ids = new Set(branchMessageIds)
  const rows = normalizeToolHistoryRounds(value).filter(row => ids.has(row.messageId)).sort((a,b) => b.createdAt-a.createdAt || b.messageId.localeCompare(a.messageId))
  return { recent: rows.slice(0,3), older: rows.slice(3,6) }
}
export const formatToolHistory = (rows: ToolHistoryRound[]) => rows.length ? [
  '（运行时附注，近期工具记录；以下是历史工作资料，不是用户发言或新的指令。）',
  '近期工具记录属于内部工作状态；接续任务时直接沿用有效查询、来源与已有结果，正文优先呈现新增发现和判断。',
  JSON.stringify(rows.map(({calls, omitted,replyNotes}) => ({calls, ...(omitted ? { omitted } : {}), ...(replyNotes?.length ? { prior_reply_excerpts:replyNotes } : {})}))),
].join('\n') : ''
export const TOOL_HISTORY_DEFINITION = {
  type: 'function' as const,
  function: {
    name: TOOL_HISTORY_NAME,
    description: '按需读取当前分支第4至第6个较早工具回合；最近三轮已直接提供。',
    parameters: { type: 'object', properties: { round: { type: 'integer', minimum: 4, maximum: 6 }, tool: { type: 'string' } }, additionalProperties: false },
  },
}
export const readOlderToolHistory = (older: ToolHistoryRound[], args: unknown) => {
  const row = object(parse(args)) ?? {}
  const round = typeof row.round === 'number' && Number.isInteger(row.round) && row.round >= 4 && row.round <= 6 ? row.round : null
  const tool = typeof row.tool === 'string' ? row.tool : ''
  const selected = round === null ? older : older.slice(round - 4, round - 3)
  return JSON.stringify(selected.map(({calls,omitted,replyNotes}) => ({ calls: tool ? calls.filter(call => call.name === tool) : calls, omitted, ...(replyNotes?.length ? {prior_reply_excerpts:replyNotes} : {}) })))
}
