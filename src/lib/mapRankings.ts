import type { MapScope, MapSnapshot } from './mapLab'
import {
  summarizeMapMacro,
  type MapMacroFocus,
  type MapMacroSummary,
} from './mapMacro'

type Row = Record<string, unknown>

export type StateRankingRow = {
  id: number
  name: string
  precipitationMedian?: number
  temperatureMedian?: number
  population?: number
  density?: number
  urbanShare?: number
  development?: number
  prosperity?: number
  military?: number
  treasury?: number
  tradeBalance?: number
  routeDensity?: number
  ports?: number
  events?: number
}

const rows = (value: unknown): Row[] =>
  Array.isArray(value)
    ? value.filter((item): item is Row => Boolean(item && typeof item === 'object' && !Array.isArray(item)))
    : []

const numberValue = (value: unknown): number | undefined => {
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

const stateName = (snapshot: MapSnapshot, stateId: number) => {
  const state = rows(snapshot.data.pack?.states).find((item) => Number(item.i) === stateId)
  return typeof state?.name === 'string' && state.name.trim() ? state.name.trim() : `#${stateId}`
}

const stateIdsForScope = (snapshot: MapSnapshot, scope: MapScope) => {
  if (scope.kind === 'state') return [scope.id]
  if (scope.kind === 'burgs') {
    const burgIds = new Set(scope.ids)
    const ids = rows(snapshot.data.pack?.burgs)
      .filter((burg) => burgIds.has(Number(burg.i)))
      .map((burg) => Number(burg.state))
      .filter((id) => id > 0)
    return [...new Set(ids)]
  }

  const ids = rows(snapshot.data.pack?.cells)
    .filter((cell) => {
      if (Number(cell.h ?? 0) < 20) return false
      if (scope.kind === 'feature') return Number(cell.f) === scope.id
      return true
    })
    .map((cell) => Number(cell.state))
    .filter((id) => id > 0)
  return [...new Set(ids)]
}

const rankingRow = (
  snapshot: MapSnapshot,
  stateId: number,
): StateRankingRow | null => {
  const summary = summarizeMapMacro(snapshot, { kind: 'state', id: stateId })
  if (!summary) return null
  return {
    id: stateId,
    name: stateName(snapshot, stateId),
    precipitationMedian: summary.climate?.precipitationMm?.median,
    temperatureMedian: summary.climate?.temperatureC?.median,
    population: summary.population?.total,
    density: summary.population?.density,
    urbanShare: summary.population?.urbanShare,
    development: summary.society?.meanDevelopment,
    prosperity: summary.society?.meanProsperity,
    military: summary.politics?.militaryTroops,
    treasury: summary.politics?.finance?.treasury,
    tradeBalance: summary.economy?.tradeBalance,
    routeDensity: summary.transport?.routeDensity,
    ports: summary.transport?.ports,
    events: summary.story?.events,
  }
}

export const buildStateRankings = (
  snapshot: MapSnapshot,
  scope: MapScope,
  limitStates = 80,
): StateRankingRow[] =>
  stateIdsForScope(snapshot, scope)
    .slice(0, Math.max(1, limitStates))
    .map((id) => rankingRow(snapshot, id))
    .filter((row): row is StateRankingRow => Boolean(row))

export const wantsStateRankings = (text: string) =>
  /(?:各国|诸国|哪个国家|哪些国家|哪国|国家.{0,8}(?:比较|排名|排行|最多|最少|最高|最低|最湿|最干|最冷|最热|更高|更低|更湿|更干)|(?:最湿|最干|最冷|最热|人口最多|人口最少|最发达|最繁荣|最富|最穷|道路最多|贸易最多).{0,8}(?:国|国家))/u.test(text)

const validRanked = (
  entries: StateRankingRow[],
  getter: (row: StateRankingRow) => number | undefined,
) => entries
  .map((row) => ({ row, value: getter(row) }))
  .filter((item): item is { row: StateRankingRow; value: number } => item.value !== undefined && Number.isFinite(item.value))

const compactRanking = (
  rows: StateRankingRow[],
  getter: (row: StateRankingRow) => number | undefined,
  format: (value: number) => string,
  highLabel: string,
  lowLabel: string,
) => {
  const ranked = validRanked(rows, getter).sort((left, right) => right.value - left.value)
  if (ranked.length < 2) return ''
  const take = (items: typeof ranked) =>
    items.slice(0, Math.min(3, items.length)).map(({ row, value }) => `${row.name} ${format(value)}`).join('、')
  return `${highLabel}：${take(ranked)}；${lowLabel}：${take([...ranked].reverse())}。`
}

const percent = (value: number) => `${Math.round(value * 1000) / 10}%`
const number = (value: number) => String(Math.round(value * 10) / 10)

export const formatStateRankingsForModel = (
  entries: StateRankingRow[],
  focus: Set<MapMacroFocus>,
) => {
  if (entries.length < 2) return ''
  const overview = focus.has('overview')
  const lines = [`【范围内国家比较｜${entries.length} 国】`]

  if (overview || focus.has('climate')) {
    lines.push(compactRanking(entries, (row) => row.precipitationMedian, (value) => `${number(value)} mm`, '较湿', '较干'))
    lines.push(compactRanking(entries, (row) => row.temperatureMedian, (value) => `${number(value)}°C`, '较暖', '较冷'))
  }
  if (overview || focus.has('population')) {
    lines.push(compactRanking(entries, (row) => row.population, number, '人口较多', '人口较少'))
    lines.push(compactRanking(entries, (row) => row.density, number, '人口更密', '人口更疏'))
    lines.push(compactRanking(entries, (row) => row.urbanShare, percent, '城市化较高', '城市化较低'))
  }
  if (overview || focus.has('society')) {
    lines.push(compactRanking(entries, (row) => row.development, number, '发展度较高', '发展度较低'))
    lines.push(compactRanking(entries, (row) => row.prosperity, number, '繁荣度较高', '繁荣度较低'))
  }
  if (overview || focus.has('politics')) {
    lines.push(compactRanking(entries, (row) => row.military, number, '现役兵力较多', '现役兵力较少'))
    lines.push(compactRanking(entries, (row) => row.treasury, number, '国库较高', '国库较低'))
  }
  if (overview || focus.has('economy')) {
    lines.push(compactRanking(entries, (row) => row.tradeBalance, number, '贸易差额较高', '贸易差额较低'))
  }
  if (overview || focus.has('transport')) {
    lines.push(compactRanking(entries, (row) => row.routeDensity, number, '路线密度较高', '路线密度较低'))
    lines.push(compactRanking(entries, (row) => row.ports, number, '港口较多', '港口较少'))
  }
  if (overview || focus.has('story')) {
    lines.push(compactRanking(entries, (row) => row.events, number, '地图事件较多', '地图事件较少'))
  }

  lines.push('排名由浏览器逐国本地汇总后压缩；未把各国原始 cell、市场或交易表送入模型。')
  return lines.filter((line) => line.trim()).join('\n')
}
