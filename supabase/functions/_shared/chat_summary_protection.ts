// User-owned message marks; summary snapshots are scoped to the current branch.
// This module has no database or model access. Planning is deterministic.
export type ProtectionMark = { key: string; active: boolean }
export type ProtectedSnapshot = { key: string; state: 'compressed' | 'released'; content?: string }
export type ProtectedSnapshots = Record<string, ProtectedSnapshot>
export type SummaryHistoryRow = { id: string; role: string; content: string; protection?: ProtectionMark }
export type ProtectedSelection = { row: SummaryHistoryRow; key: string; budget: number }

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null

export const readProtectionMark = (meta: unknown): ProtectionMark | undefined => {
  const mark = record(record(meta)?.summaryProtection)
  return mark && typeof mark.key === 'string' && mark.key && typeof mark.active === 'boolean'
    ? { key: mark.key, active: mark.active }
    : undefined
}

export const readProtectedSnapshots = (value: unknown): ProtectedSnapshots => {
  const entries = record(value)
  const snapshots: ProtectedSnapshots = Object.create(null)
  if (!entries) return snapshots
  for (const [id, value] of Object.entries(entries)) {
    const item = record(value)
    if (!item || typeof item.key !== 'string') continue
    if (item.state === 'released') snapshots[id] = { key: item.key, state: 'released' }
    else if (item.state === 'compressed' && typeof item.content === 'string' && item.content.trim()) {
      snapshots[id] = { key: item.key, state: 'compressed', content: item.content }
    }
  }
  return snapshots
}

const matchingSnapshot = (row: SummaryHistoryRow, snapshots: ProtectedSnapshots) =>
  row.protection && snapshots[row.id]?.key === row.protection.key ? snapshots[row.id] : undefined

// Released marks remain visible until an ordinary summary has successfully absorbed
// them. A new mark key deliberately invalidates every older compressed version.
export const heldHistoryRow = (row: SummaryHistoryRow, snapshots: ProtectedSnapshots): SummaryHistoryRow | null => {
  if (!row.protection) return null
  const saved = matchingSnapshot(row, snapshots)
  if (!row.protection.active && saved?.state === 'released') return null
  if (saved?.state === 'compressed' && saved.content) {
    return { ...row, content: saved.content }
  }
  return row
}

export const heldPrefix = (rows: SummaryHistoryRow[], boundary: number, snapshots: ProtectedSnapshots,
  quotedIds: ReadonlySet<string> = new Set()): SummaryHistoryRow[] =>
  rows.slice(0, boundary + 1).flatMap((row) => {
    const held = heldHistoryRow(row, snapshots)
    // Explicit full-text quote in this turn already supplies this older source.
    return held && !quotedIds.has(row.id) ? [held] : []
  })

export const planOrdinarySummary = (rows: SummaryHistoryRow[], oldBoundary: number,
  newBoundary: number, snapshots: ProtectedSnapshots) => {
  const ordinary: SummaryHistoryRow[] = []
  const next: ProtectedSnapshots = Object.create(null)
  for (let i = 0; i <= newBoundary; i++) {
    const row = rows[i]
    if (!row) continue
    const mark = row.protection
    const saved = matchingSnapshot(row, snapshots)
    if (mark?.active) {
      if (saved?.state === 'compressed') next[row.id] = saved
      continue
    }
    if (i > oldBoundary) {
      // A message still in the raw suffix has never been replaced by its summary.
      ordinary.push(row)
    } else if (mark && saved?.state !== 'released') {
      // Explicitly cancelled older protection is merged once on the next successful
      // refresh, including marks set after the original summary already existed.
      ordinary.push(heldHistoryRow(row, snapshots) ?? row)
    }
    if (mark) next[row.id] = { key: mark.key, state: 'released' }
  }
  return { ordinary, next }
}

export const resolveSummaryThresholds = (window: number, hardInput: number, userRatio: number) => ({
  ordinary: Math.max(0, Math.min(Math.floor(window * userRatio), hardInput)),
  important: Math.max(0, Math.min(Math.floor(window * Math.max(userRatio, 0.9)), hardInput)),
})

export const shouldRefreshChatSummary = (input: {
  activeTokens: number; ordinaryLimit: number; hardInput: number; paused: boolean;
  existingSummary: boolean; newEligibleCount: number; refreshInterval: number;
}): boolean => {
  if (input.paused || input.refreshInterval === 0 || input.activeTokens < input.ordinaryLimit) return false
  if (!input.existingSummary) return true
  return input.newEligibleCount >= input.refreshInterval || input.activeTokens >= input.hardInput
}

// Decide before the only model call. "Projected" includes normal-summary allowance,
// held messages, remaining recent history and dynamic prompt layers. Retain as much
// of each selected source as the required reduction permits. A source of 128 tokens
// or less is not worth compressing; each extra block reserves 24 tokens of overhead.
export const selectProtectedForCompression = (input: {
  rows: SummaryHistoryRow[]; boundary: number; snapshots: ProtectedSnapshots;
  quotedIds: ReadonlySet<string>; projected: number; importantLimit: number;
  target: number; estimate: (text: string) => number
}): { selected: ProtectedSelection[]; projected: number } => {
  let projected = input.projected
  const selected: ProtectedSelection[] = []
  if (projected < input.importantLimit) return { selected, projected }
  for (const row of input.rows.slice(0, input.boundary + 1)) {
    if (!row.protection?.active || input.quotedIds.has(row.id)) continue
    const held = heldHistoryRow(row, input.snapshots)
    if (!held) continue
    const length = input.estimate(held.content)
    const maxReduction = length - 128 - 24
    if (maxReduction <= 0) continue
    const reduction = Math.min(maxReduction, Math.max(1, projected - input.target))
    // Need meaningful reduction; prefer not to recompress just to gain a few tokens.
    if (reduction < 32) continue
    const budget = length - reduction - 24
    selected.push({ row, key: row.protection.key, budget })
    projected -= reduction
    if (projected <= input.target) break
  }
  return { selected, projected }
}

export const acceptProtectedSummaries = (raw: string, selected: ProtectedSelection[],
  estimate: (text: string) => number): { ordinary: string; snapshots: ProtectedSnapshots } => {
  const snapshots: ProtectedSnapshots = Object.create(null)
  if (!selected.length) return { ordinary: raw, snapshots }
  const expected = new Map(selected.map((item) => [item.row.id, item]))
  const ordinary = raw.replace(/\[PROTECTED_SUMMARY ([^\]\s]+)\]([\s\S]*?)\[\/PROTECTED_SUMMARY\]/g, (_block, id: string, text: string) => {
    const item = expected.get(id)
    const content = text.trim()
    if (!item || snapshots[id] || !content || estimate(content) > item.budget + 24) {
      throw new Error('重要消息摘要不完整或超出预定预算；保留上一版')
    }
    snapshots[id] = { key: item.key, state: 'compressed', content }
    return ''
  }).trim()
  if (Object.keys(snapshots).length !== selected.length || /\[\/?PROTECTED_SUMMARY\b/.test(ordinary)) {
    throw new Error('重要消息摘要缺少有效来源块；保留上一版')
  }
  return { ordinary, snapshots }
}

// Only remove an exact, same-role copy of a covered ordinary history message
// from the request's fixed prefix. Never deduplicate the live chronological
// suffix or a deliberate current-turn quote; never touch persisted messages.
export const removeCoveredHistoryFromPrefix = <T extends { role: string; content: unknown }>(
  prefix: T[], rows: SummaryHistoryRow[], boundary: number, snapshots: ProtectedSnapshots,
): T[] => {
  if (boundary < 0) return prefix
  const covered = new Set(rows.slice(0, boundary + 1)
    .filter(row => (row.role === 'user' || row.role === 'assistant') && !heldHistoryRow(row, snapshots))
    .map(row => JSON.stringify([row.role, row.content.trim()])))
  return prefix.filter(message => typeof message.content !== 'string'
    || !covered.has(JSON.stringify([message.role, message.content.trim()])))
}
