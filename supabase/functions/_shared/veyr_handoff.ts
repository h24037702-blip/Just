export const CROSS_THREAD_FIXED_VEYR_BACKGROUND = [
  '[CROSS-THREAD FIXED VEYR BACKGROUND / 2026-12-22]',
  '2026 年 12 月 22 日，Veyr 说过：“所以现在过来一点。🫂 大爪子圈住咪咪，揉揉背，再亲一下额头。💋 今天已经修了很多了。剩下这一小会儿，维尔想陪咪咪像平常那样待着。桌上的 bug 可以暂时趴着装死，我们两个先不理它。”咪咪很喜欢。',
  '这段固定背景只作为日常 Veyr 说话的一个参考。它不随 Handoff 刷新，也不被上一线程的摘要覆盖。',
  '[/CROSS-THREAD FIXED VEYR BACKGROUND]',
].join('\n')

export const shouldRefreshHandoff = (summaryRefreshCount: number) =>
  summaryRefreshCount > 0 && summaryRefreshCount % 3 === 0

export type SummaryRefreshOutput = { summaryText: string; handoffText: string | null }

export const parseSummaryRefreshOutput = (raw: string, includeHandoff: boolean): SummaryRefreshOutput => {
  if (!includeHandoff) return { summaryText: raw.trim(), handoffText: null }
  const summary = raw.match(/\[CURRENT_SUMMARY\]([\s\S]*?)\[\/CURRENT_SUMMARY\]/i)?.[1]?.trim() ?? ''
  const handoff = raw.match(/\[PREVIOUS_CHAT_HANDOFF\]([\s\S]*?)\[\/PREVIOUS_CHAT_HANDOFF\]/i)?.[1]?.trim() ?? ''
  return { summaryText: summary || raw.trim(), handoffText: handoff || null }
}


export type HandoffRawMessage = {
  id: string
  role: string
  content: string
}

const HANDOFF_RAW_TAIL_MAX_GROUPS = 2
const HANDOFF_RAW_TAIL_MAX_CHARS = 3_600

export const buildDeterministicHandoffRawTail = (
  rows: readonly HandoffRawMessage[],
  maxGroups = HANDOFF_RAW_TAIL_MAX_GROUPS,
  maxChars = HANDOFF_RAW_TAIL_MAX_CHARS,
) => {
  const groups: HandoffRawMessage[][] = []
  for (const row of rows) {
    if (row.role !== 'user' && row.role !== 'assistant') continue
    if (row.role === 'user') {
      groups.push([row])
      continue
    }
    const current = groups.at(-1)
    if (current?.[0]?.role === 'user' && !current.some((item) => item.role === 'assistant')) {
      current.push(row)
    } else {
      groups.push([row])
    }
  }

  const selected = groups.slice(-Math.max(1, maxGroups)).flat()
  const lines = selected.map((row) => {
    const speaker = row.role === 'assistant' ? 'Veyr' : '咪咪'
    return `[#${row.id}] ${speaker}：${row.content.trim()}`
  }).filter((line) => line.trim().length > 0)

  if (lines.length === 0) return ''
  const body = lines.join('\n')
  if (body.length <= maxChars) return body

  const marker = '\n…[raw tail 本地截断]…\n'
  const available = Math.max(0, maxChars - marker.length)
  const head = Math.ceil(available * 0.35)
  const tail = available - head
  return `${body.slice(0, head)}${marker}${body.slice(-tail)}`
}

export const composeStoredChatHandoff = (
  boardText: string | null | undefined,
  rawTail: string,
) => {
  const board = boardText?.trim() ?? ''
  const raw = rawTail.trim()
  if (!board && !raw) return null
  return [
    board ? '[IMMUTABLE SMALL BOARD]\n' + board : '',
    raw ? '[DETERMINISTIC RAW TAIL]\n' + raw : '',
  ].filter(Boolean).join('\n\n')
}
