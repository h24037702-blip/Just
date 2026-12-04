export type MapEyeMode = 'off' | 'auto' | 'explore'
export type MapEntityType =
  | 'burg'
  | 'state'
  | 'province'
  | 'feature'
  | 'culture'
  | 'religion'
  | 'river'
  | 'marker'
  | 'route'
  | 'journey'

export type AzgaarInfo = {
  version?: string
  exportedAt?: string
  mapName?: string
  width?: number
  height?: number
  seed?: string | number
  mapId?: string | number
}

type RecordLike = Record<string, unknown>

export type AzgaarExport = {
  info?: AzgaarInfo
  settings?: RecordLike
  mapCoordinates?: unknown
  pack?: {
    cells?: unknown
    features?: unknown[]
    biomes?: unknown[]
    cultures?: unknown[]
    burgs?: unknown[]
    states?: unknown[]
    provinces?: unknown[]
    religions?: unknown[]
    rivers?: unknown[]
    markers?: unknown[]
    routes?: unknown[]
    zones?: unknown[]
    journeys?: unknown[]
    [key: string]: unknown
  }
  grid?: {
    cells?: unknown
    [key: string]: unknown
  }
  [key: string]: unknown
}

export type MapEntity = {
  key: string
  type: MapEntityType
  id: string | number
  name: string
  aliases: string[]
  x?: number
  y?: number
  stateId?: number
  featureId?: number
  cultureId?: number
  religionId?: number
  note?: string
  raw: RecordLike
}

export type MapSnapshot = {
  worldId: string
  name: string
  importedAt: string
  exportMode: 'full' | 'minimal'
  sourceInfo: AzgaarInfo
  data: AzgaarExport
  entities: MapEntity[]
}

export type MapScope =
  | { kind: 'world' }
  | { kind: 'state'; id: number }
  | { kind: 'feature'; id: number }
  | { kind: 'burgs'; ids: number[] }

export type ClimateSummary = {
  available: boolean
  scopeLabel: string
  cellCount: number
  precipitation?: {
    meanMm: number
    minMm: number
    maxMm: number
    wettestDirection?: string
    driestDirection?: string
    directionalSpreadMm?: number
  }
  temperature?: {
    meanC: number
    minC: number
    maxC: number
    warmestDirection?: string
    coolestDirection?: string
  }
  elevation?: {
    mean: string
    min: string
    max: string
    highestDirection?: string
    lowestDirection?: string
  }
  biomeLeaders?: string[]
  note?: string
}

export type MultiEntityContext = {
  entities: MapEntity[]
  common: string[]
  differences: string[]
  compactText: string
}

const asObject = (value: unknown): RecordLike | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as RecordLike : null

const asArray = <T = unknown>(value: unknown): T[] => Array.isArray(value) ? value as T[] : []

const textValue = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : ''

const numberValue = (value: unknown): number | undefined => {
  const number = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(number) ? number : undefined
}

const normalize = (value: string) =>
  value.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '')

const plainText = (value: unknown) => {
  const input = textValue(value)
  if (!input) return ''
  if (typeof document === 'undefined') return input.replace(/<[^>]+>/g, ' ')
  const element = document.createElement('div')
  element.innerHTML = input
  return (element.textContent ?? '').replace(/\s+/g, ' ').trim()
}

const entityConfig: Array<{
  type: MapEntityType
  field: string
  defaultName: string
}> = [
  { type: 'burg', field: 'burgs', defaultName: '未命名聚落' },
  { type: 'state', field: 'states', defaultName: '未命名国家' },
  { type: 'province', field: 'provinces', defaultName: '未命名省份' },
  { type: 'feature', field: 'features', defaultName: '未命名地貌' },
  { type: 'culture', field: 'cultures', defaultName: '未命名文化' },
  { type: 'religion', field: 'religions', defaultName: '未命名宗教' },
  { type: 'river', field: 'rivers', defaultName: '未命名河流' },
  { type: 'marker', field: 'markers', defaultName: '未命名标记' },
  { type: 'route', field: 'routes', defaultName: '未命名路线' },
  { type: 'journey', field: 'journeys', defaultName: '未命名旅程' },
]

const idOf = (row: RecordLike, fallback: number): string | number => {
  const candidate = row.i ?? row.id
  return typeof candidate === 'string' || typeof candidate === 'number' ? candidate : fallback
}

const coordinatesOf = (row: RecordLike): [number | undefined, number | undefined] => {
  const x = numberValue(row.x)
  const y = numberValue(row.y)
  if (x !== undefined && y !== undefined) return [x, y]
  const point = Array.isArray(row.p) ? row.p : Array.isArray(row.coordinates) ? row.coordinates : null
  return [numberValue(point?.[0]), numberValue(point?.[1])]
}

export const parseAzgaarExport = (raw: string): MapSnapshot => {
  const parsed = JSON.parse(raw) as AzgaarExport
  if (!parsed || typeof parsed !== 'object' || !parsed.pack) {
    throw new Error('这不是可识别的 Azgaar JSON 导出。')
  }

  const packCells = asArray<RecordLike>(parsed.pack.cells)
  const gridCells = asArray<RecordLike>(parsed.grid?.cells)
  const exportMode: MapSnapshot['exportMode'] =
    packCells.length > 0 && gridCells.length > 0 ? 'full' : 'minimal'
  const info = parsed.info ?? {}
  const mapName = textValue(info.mapName) || textValue((parsed.settings as RecordLike | undefined)?.mapName) || '未命名世界'
  const stablePart = textValue(info.mapId) || textValue(info.seed) || normalize(mapName) || 'map'
  const entities: MapEntity[] = []

  for (const config of entityConfig) {
    const rows = asArray(parsed.pack?.[config.field])
    rows.forEach((entry, index) => {
      const row = asObject(entry)
      if (!row || row.removed === true) return
      const id = idOf(row, index)
      if ((config.type === 'burg' || config.type === 'state' || config.type === 'province') && Number(id) === 0) return
      const name = textValue(row.name) || textValue(row.fullName) || config.defaultName
      const [x, y] = coordinatesOf(row)
      const aliases = [
        textValue(row.fullName),
        textValue(row.formName),
      ].filter((value) => value && value !== name)

      entities.push({
        key: `${config.type}:${id}`,
        type: config.type,
        id,
        name,
        aliases,
        ...(x !== undefined ? { x } : {}),
        ...(y !== undefined ? { y } : {}),
        ...(numberValue(row.state) !== undefined ? { stateId: numberValue(row.state) } : {}),
        ...(numberValue(row.feature) !== undefined ? { featureId: numberValue(row.feature) } : {}),
        ...(numberValue(row.culture) !== undefined ? { cultureId: numberValue(row.culture) } : {}),
        ...(numberValue(row.religion) !== undefined ? { religionId: numberValue(row.religion) } : {}),
        note: plainText(row.note),
        raw: row,
      })
    })
  }

  return {
    worldId: `azgaar:${stablePart}`,
    name: mapName,
    importedAt: new Date().toISOString(),
    exportMode,
    sourceInfo: info,
    data: parsed,
    entities,
  }
}

export const findMapEntities = (
  snapshot: MapSnapshot,
  queries: string[],
  limit = 8,
  types?: Set<MapEntityType>,
): MapEntity[] => {
  const wanted = queries.map(normalize).filter(Boolean)
  if (!wanted.length) return []

  const scored = snapshot.entities
    .filter((entity) => !types || types.has(entity.type))
    .map((entity) => {
      const names = [entity.name, ...entity.aliases].map(normalize)
      let score = 0
      for (const query of wanted) {
        for (const name of names) {
          if (!name) continue
          if (name === query) score = Math.max(score, 100)
          else if (name.startsWith(query) || query.startsWith(name)) score = Math.max(score, 70)
          else if (name.includes(query) || query.includes(name)) score = Math.max(score, 45)
        }
      }
      return { entity, score }
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.entity.name.localeCompare(b.entity.name, 'zh-CN'))

  const result: MapEntity[] = []
  const seen = new Set<string>()
  for (const item of scored) {
    if (seen.has(item.entity.key)) continue
    seen.add(item.entity.key)
    result.push(item.entity)
    if (result.length >= Math.max(1, Math.min(24, limit))) break
  }
  return result
}

const rowById = (rows: unknown[] | undefined, id: string | number) =>
  asArray(rows).map(asObject).find((row) => row && String(row.i ?? row.id) === String(id)) ?? null

const stateName = (snapshot: MapSnapshot, id?: number) =>
  id ? textValue(rowById(snapshot.data.pack?.states, id)?.name) : ''

const featureName = (snapshot: MapSnapshot, id?: number) =>
  id ? textValue(rowById(snapshot.data.pack?.features, id)?.name) : ''

const cultureName = (snapshot: MapSnapshot, id?: number) =>
  id ? textValue(rowById(snapshot.data.pack?.cultures, id)?.name) : ''

const relationLines = (snapshot: MapSnapshot, entity: MapEntity) => {
  const lines: string[] = []
  const state = stateName(snapshot, entity.stateId)
  const feature = featureName(snapshot, entity.featureId)
  const culture = cultureName(snapshot, entity.cultureId)
  if (state) lines.push(`国家：${state}`)
  if (feature) lines.push(`陆地/水体：${feature}`)
  if (culture) lines.push(`文化：${culture}`)
  const population = numberValue(entity.raw.population)
  if (population !== undefined) lines.push(`人口点：${population}`)
  if (entity.raw.capital === 1) lines.push('首都')
  if (numberValue(entity.raw.port)) lines.push('港口')
  if (entity.note) lines.push(`地图备注：${entity.note.slice(0, 260)}`)
  return lines
}

export const buildMultiEntityContext = (
  snapshot: MapSnapshot,
  entities: MapEntity[],
): MultiEntityContext => {
  const picked = entities.slice(0, 8)
  if (!picked.length) return { entities: [], common: [], differences: [], compactText: '' }

  const stateNames = picked.map((entity) => stateName(snapshot, entity.stateId)).filter(Boolean)
  const featureNames = picked.map((entity) => featureName(snapshot, entity.featureId)).filter(Boolean)
  const cultureNames = picked.map((entity) => cultureName(snapshot, entity.cultureId)).filter(Boolean)
  const common: string[] = []
  if (stateNames.length === picked.length && new Set(stateNames).size === 1) common.push(`同属国家：${stateNames[0]}`)
  if (featureNames.length === picked.length && new Set(featureNames).size === 1) common.push(`同一陆地/水体：${featureNames[0]}`)
  if (cultureNames.length === picked.length && new Set(cultureNames).size === 1) common.push(`共同文化：${cultureNames[0]}`)

  const differences = picked.map((entity) => {
    const relation = relationLines(snapshot, entity)
      .filter((line) => !common.some((shared) => shared.endsWith(line.split('：').slice(1).join('：'))))
    return `${entity.name}（${entity.type}:${entity.id}）：${relation.join('；') || '无额外摘要'}`
  })

  return {
    entities: picked,
    common,
    differences,
    compactText: [
      `【地图批量视野｜${snapshot.name}】`,
      ...(common.length ? [`共同背景：${common.join('；')}`] : []),
      ...differences,
      '提示：这些是地图事实摘要；需要更多地理、气候或剧情关联时再扩大读取，不要假定未提供的数据。',
    ].join('\n'),
  }
}

type FullCell = {
  i?: number
  p?: [number, number]
  g?: number
  h?: number
  area?: number
  f?: number
  state?: number
  province?: number
  biome?: number
}

type GridCell = {
  i?: number
  h?: number
  temp?: number
  prec?: number
}

const fullPackCells = (snapshot: MapSnapshot) => asArray<FullCell>(snapshot.data.pack?.cells)
const fullGridCells = (snapshot: MapSnapshot) => asArray<GridCell>(snapshot.data.grid?.cells)

const cellsForScope = (snapshot: MapSnapshot, scope: MapScope): FullCell[] => {
  const cells = fullPackCells(snapshot).filter((cell) => Number(cell.h ?? 0) >= 20)
  if (scope.kind === 'world') return cells
  if (scope.kind === 'state') return cells.filter((cell) => Number(cell.state) === scope.id)
  if (scope.kind === 'feature') return cells.filter((cell) => Number(cell.f) === scope.id)
  const burgs = scope.ids
    .map((id) => rowById(snapshot.data.pack?.burgs, id))
    .filter((row): row is RecordLike => Boolean(row))
  const burgCells = new Set(burgs.map((row) => Number(row.cell)).filter(Number.isFinite))
  return cells.filter((cell) => burgCells.has(Number(cell.i)))
}

const weightedMean = (values: Array<{ value: number; weight: number }>) => {
  const valid = values.filter((item) => Number.isFinite(item.value) && item.weight > 0)
  const total = valid.reduce((sum, item) => sum + item.weight, 0)
  return total ? valid.reduce((sum, item) => sum + item.value * item.weight, 0) / total : NaN
}

const round = (value: number, digits = 1) => {
  const power = 10 ** digits
  return Math.round(value * power) / power
}

const directionLabel = (xBand: number, yBand: number) => {
  const vertical = ['北', '中', '南'][yBand] ?? '中'
  const horizontal = ['西', '中', '东'][xBand] ?? '中'
  if (vertical === '中' && horizontal === '中') return '中央'
  if (vertical === '中') return horizontal
  if (horizontal === '中') return vertical
  return vertical + horizontal
}

const directionalMetric = (
  cells: FullCell[],
  getter: (cell: FullCell) => number | undefined,
) => {
  const points = cells.filter((cell) => Array.isArray(cell.p) && getter(cell) !== undefined)
  if (!points.length) return [] as Array<{ label: string; value: number }>
  const xs = points.map((cell) => Number(cell.p?.[0]))
  const ys = points.map((cell) => Number(cell.p?.[1]))
  const minX = Math.min(...xs), maxX = Math.max(...xs)
  const minY = Math.min(...ys), maxY = Math.max(...ys)
  const width = Math.max(1e-9, maxX - minX)
  const height = Math.max(1e-9, maxY - minY)
  const buckets = new Map<string, Array<{ value: number; weight: number }>>()

  for (const cell of points) {
    const x = Number(cell.p?.[0]), y = Number(cell.p?.[1])
    const xBand = Math.min(2, Math.floor(((x - minX) / width) * 3))
    const yBand = Math.min(2, Math.floor(((y - minY) / height) * 3))
    const label = directionLabel(xBand, yBand)
    const list = buckets.get(label) ?? []
    list.push({ value: getter(cell)!, weight: Math.max(1, Number(cell.area ?? 1)) })
    buckets.set(label, list)
  }

  return [...buckets.entries()]
    .map(([label, values]) => ({ label, value: weightedMean(values) }))
    .filter((item) => Number.isFinite(item.value))
}

const heightToMeters = (h: number, exponent = 1.8) => {
  if (h >= 20) return (h - 18) ** exponent
  if (h > 0) return ((h - 20) / h) * 50
  return -990
}

const scopeLabel = (snapshot: MapSnapshot, scope: MapScope) => {
  if (scope.kind === 'world') return snapshot.name
  if (scope.kind === 'state') return stateName(snapshot, scope.id) || `国家 #${scope.id}`
  if (scope.kind === 'feature') return featureName(snapshot, scope.id) || `大陆/地貌 #${scope.id}`
  const names = scope.ids
    .map((id) => textValue(rowById(snapshot.data.pack?.burgs, id)?.name))
    .filter(Boolean)
  return names.join('、') || '所选城市'
}

export const summarizeMapScope = (
  snapshot: MapSnapshot,
  scope: MapScope,
): ClimateSummary => {
  if (snapshot.exportMode !== 'full') {
    return {
      available: false,
      scopeLabel: scopeLabel(snapshot, scope),
      cellCount: 0,
      note: '当前导入的是 Minimal JSON，只能读实体与关系；大陆/国家气候与地形统计需要 Azgaar Full JSON。',
    }
  }

  const cells = cellsForScope(snapshot, scope)
  const grid = new Map(fullGridCells(snapshot).map((cell) => [Number(cell.i), cell]))
  const climateRows = cells.map((cell) => {
    const source = grid.get(Number(cell.g))
    return {
      cell,
      prec: numberValue(source?.prec),
      temp: numberValue(source?.temp),
      height: numberValue(cell.h),
      weight: Math.max(1, Number(cell.area ?? 1)),
    }
  })

  const precValues = climateRows.filter((row) => row.prec !== undefined)
  const tempValues = climateRows.filter((row) => row.temp !== undefined)
  const heightValues = climateRows.filter((row) => row.height !== undefined)
  const precipDirections = directionalMetric(cells, (cell) => numberValue(grid.get(Number(cell.g))?.prec))
  const tempDirections = directionalMetric(cells, (cell) => numberValue(grid.get(Number(cell.g))?.temp))
  const heightDirections = directionalMetric(cells, (cell) => numberValue(cell.h))
  const wettest = [...precipDirections].sort((a, b) => b.value - a.value)[0]
  const driest = [...precipDirections].sort((a, b) => a.value - b.value)[0]
  const warmest = [...tempDirections].sort((a, b) => b.value - a.value)[0]
  const coolest = [...tempDirections].sort((a, b) => a.value - b.value)[0]
  const highest = [...heightDirections].sort((a, b) => b.value - a.value)[0]
  const lowest = [...heightDirections].sort((a, b) => a.value - b.value)[0]
  const exponent = numberValue((snapshot.data.settings as RecordLike | undefined)?.heightExponent) ?? 1.8

  const biomeRows = asArray<RecordLike>(snapshot.data.pack?.biomes)
  const biomeCounts = new Map<number, number>()
  for (const cell of cells) {
    const id = Number(cell.biome ?? 0)
    if (!id) continue
    biomeCounts.set(id, (biomeCounts.get(id) ?? 0) + Math.max(1, Number(cell.area ?? 1)))
  }
  const biomeLeaders = [...biomeCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([id]) => textValue((asObject(biomeRows[id]) ?? {}).name) || `Biome #${id}`)

  return {
    available: true,
    scopeLabel: scopeLabel(snapshot, scope),
    cellCount: cells.length,
    ...(precValues.length ? {
      precipitation: {
        meanMm: round(weightedMean(precValues.map((row) => ({ value: row.prec! * 100, weight: row.weight }))), 0),
        minMm: round(Math.min(...precValues.map((row) => row.prec! * 100)), 0),
        maxMm: round(Math.max(...precValues.map((row) => row.prec! * 100)), 0),
        wettestDirection: wettest?.label,
        driestDirection: driest?.label,
        directionalSpreadMm: wettest && driest ? round((wettest.value - driest.value) * 100, 0) : undefined,
      },
    } : {}),
    ...(tempValues.length ? {
      temperature: {
        meanC: round(weightedMean(tempValues.map((row) => ({ value: row.temp!, weight: row.weight })))),
        minC: round(Math.min(...tempValues.map((row) => row.temp!))),
        maxC: round(Math.max(...tempValues.map((row) => row.temp!))),
        warmestDirection: warmest?.label,
        coolestDirection: coolest?.label,
      },
    } : {}),
    ...(heightValues.length ? {
      elevation: {
        mean: `${round(weightedMean(heightValues.map((row) => ({ value: heightToMeters(row.height!, exponent), weight: row.weight }))), 0)} m`,
        min: `${round(Math.min(...heightValues.map((row) => heightToMeters(row.height!, exponent))), 0)} m`,
        max: `${round(Math.max(...heightValues.map((row) => heightToMeters(row.height!, exponent))), 0)} m`,
        highestDirection: highest?.label,
        lowestDirection: lowest?.label,
      },
    } : {}),
    biomeLeaders,
    note: '降水按 Azgaar 自身换算（prec × 100 mm）；方向结论由所选范围划分为 3×3 区域后按 cell area 加权得到，避免把原始百分比/格点数组直接塞给模型。',
  }
}

export const formatScopeSummaryForModel = (summary: ClimateSummary) => {
  if (!summary.available) return `【区域摘要｜${summary.scopeLabel}】\n${summary.note ?? '暂无深层数据。'}`
  const lines = [`【区域摘要｜${summary.scopeLabel}】`]
  if (summary.precipitation) {
    const p = summary.precipitation
    lines.push(`降水：平均约 ${p.meanMm} mm；范围 ${p.minMm}–${p.maxMm} mm；${p.wettestDirection ?? '局部'}最湿，${p.driestDirection ?? '局部'}最干。`)
  }
  if (summary.temperature) {
    const t = summary.temperature
    lines.push(`气温：平均约 ${t.meanC}°C；范围 ${t.minC}–${t.maxC}°C；${t.warmestDirection ?? '局部'}偏暖，${t.coolestDirection ?? '局部'}偏冷。`)
  }
  if (summary.elevation) {
    const h = summary.elevation
    lines.push(`地势：平均约 ${h.mean}；范围 ${h.min}–${h.max}；${h.highestDirection ?? '局部'}最高，${h.lowestDirection ?? '局部'}最低。`)
  }
  if (summary.biomeLeaders?.length) lines.push(`主要生物群系：${summary.biomeLeaders.join('、')}。`)
  lines.push('这是前端压缩后的区域统计。原始格点数据未注入上下文；需要具体城市、路线或视觉形状时再继续读取。')
  return lines.join('\n')
}

export const listContinents = (snapshot: MapSnapshot): MapEntity[] =>
  snapshot.entities.filter((entity) =>
    entity.type === 'feature'
    && entity.raw.land === true
    && textValue(entity.raw.subtype) === 'continent',
  )
