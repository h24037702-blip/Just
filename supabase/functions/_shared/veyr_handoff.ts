export const shouldRefreshHandoff = (summaryRefreshCount: number) =>
  summaryRefreshCount > 0 && summaryRefreshCount % 3 === 0

export type SummaryRefreshOutput = { summaryText: string; handoffText: string | null }

export const parseSummaryRefreshOutput = (raw: string, includeHandoff: boolean): SummaryRefreshOutput => {
  if (!includeHandoff) return { summaryText: raw.trim(), handoffText: null }
  const summary = raw.match(/\[CURRENT_SUMMARY\]([\s\S]*?)\[\/CURRENT_SUMMARY\]/i)?.[1]?.trim() ?? ''
  const handoff = raw.match(/\[PREVIOUS_CHAT_HANDOFF\]([\s\S]*?)\[\/PREVIOUS_CHAT_HANDOFF\]/i)?.[1]?.trim() ?? ''
  return { summaryText: summary || raw.trim(), handoffText: handoff || null }
}
