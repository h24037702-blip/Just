export type MapAtlasMacroFocus =
  | 'overview'
  | 'climate'
  | 'terrain'
  | 'population'
  | 'society'
  | 'politics'
  | 'economy'
  | 'transport'
  | 'story'
  | 'setting'

type Row = Record<string, unknown>

type Cell = {
  i?: number
  c?: number[]
  p?: [number, number]
  g?: number
  h?: number
  area?: number
  f?: number
  t?: number
  harbor?: number
  biome?: number
  pop?: number
  culture?: number
  burg?: number
  routes?: unknown[]
  state?: number
  religion?: number
  province?: number
  good?: number
  market?: number
  development?: number
  prosperity?: number
  r?: number
}

type GridCell = {
  i?: number
  temp?: number
  prec?: number
}

type WeightedRow = { value: number; weight: number }

type Stats = {
  mean: number
  p10: number
  median: number
  p90: number
  min: number
  max: number
}

type NamedShare = {
  id: number
  name: string
  value: number
  share: number
}

type Direction = {
  high: string | null
  low: string | null
  spread: number | null
}

type HierarchyDigest = {
  roots: string[]
  meanDepth: number
  mainParents: Array<{ name: string; children: number }>
  types: Array<{ name: string; count: number }>
}

export type MapAtlasMacroSummary = {
  label: string
  area: number
  areaUnit: string
  distanceUnit: string
  cellCount: number
  climate: {
    precipitationMm: Stats | null
    temperatureC: Stats | null
    precipitationDirection: Direction | null
    temperatureDirection: Direction | null
    inhabitedPrecipitationMm: number | null
    inhabitedTemperatureC: number | null
  }
  terrain: {
    elevationM: Stats | null
    elevationDirection: Direction | null
    roughnessM: number | null
    coastAreaShare: number
    riverAreaShare: number
    biomesByArea: NamedShare[]
    biomesByPeople: NamedShare[]
    meanHabitability: number | null
  }
  population: {
    total: number
    rural: number
    urban: number
    urbanShare: number
    density: number
    coastalShare: number
    riverShare: number
    portUrbanShare: number
    topCities: Array<{ name: string; people: number; share: number; capital: boolean; port: boolean }>
    top3Share: number
    primacyRatio: number | null
    direction: Direction | null
  }
  society: {
    cultures: NamedShare[]
    religions: NamedShare[]
    cultureDiversity: number
    religionDiversity: number
    cultureHierarchy: HierarchyDigest | null
    religionHierarchy: HierarchyDigest | null
    meanDevelopment: number | null
    meanProsperity: number | null
    settlementRainBiasMm: number | null
    settlementTemperatureBiasC: number | null
  }
  politics: {
    stateNames: string[]
    forms: Array<{ name: string; count: number }>
    diplomacy: Array<{ name: string; count: number }>
    hostilePairs: Array<{ left: string; right: string; relation: string }>
    troops: number
    activeWars: string[]
    alliances: number
    vassalages: number
    connectedComponents: number
    largestComponentShare: number
    stateDetail: null | {
      neighbors: Array<{ name: string; relation: string }>
      borderAdjacencyEdges: number
      borderCultureMismatchShare: number | null
      borderReligionMismatchShare: number | null
      borderMeanElevationM: number | null
      treasury: number
      collected: number
      pocketed: number
      corruption: number | null
      salesTax: number | null
      pollTax: number | null
      marketFee: number | null
    }
  }
  economy: {
    markets: number
    grossBurgProduct: number
    production: NamedShare[]
    resourcesByArea: NamedShare[]
    highPriceSignals: Array<{ market: string; good: string; ratio: number; stock: number }>
    nearEmptyMarketGoods: number
    ruralEarned: number
    ruralSpent: number
    ruralMarketMargin: number
    oneStateTrade: null | {
      importsBaseValue: number
      exportsBaseValue: number
      balanceBaseValue: number
      importGoods: NamedShare[]
      exportGoods: NamedShare[]
      partners: Array<{ name: string; value: number }>
      tax: number
      tariff: number
      carriage: number
    }
    interstateBaseValue: number
  }
  transport: {
    ports: number
    routeCount: number
    routeLength: number
    routeDensity: number
    routeGroups: Array<{ name: string; count: number }>
    hubs: Array<{ name: string; routes: number }>
    riverCount: number
    riverLength: number
    riverDensity: number
    navigableRivers: number
    majorRivers: Array<{ name: string; discharge: number; length: number }>
    basins: Array<{ name: string; rivers: number; discharge: number }>
  }
  story: {
    markers: number
    zones: number
    journeys: number
    events: number
    eventTypes: Array<{ name: string; count: number }>
    ongoingEvents: string[]
    tags: Array<{ name: string; count: number }>
    journeyModes: Array<{ name: string; count: number }>
    journeyTypes: Array<{ name: string; count: number }>
    journeyMedianDistance: number | null
    journeyMedianCalendarDays: number | null
    offRoadSegments: number
    explicitDurationSegments: number
    hiddenSegments: number
    longestJourneys: Array<{
      name: string
      distance: number
      calendarDays: number
      modes: string[]
    }>
  }
  setting: {
    latitude: null | { north: number; south: number; span: number }
    longitude: null | { west: number; east: number; span: number }
    calendar: null | { year: number; era: string; eraShort: string }
    climateAnchors: null | {
      equatorC: number | null
      northPoleC: number | null
      southPoleC: number | null
      precipitation: number | null
      winds: number[]
    }
    eras: Array<{ level: number; name: string }>
    transports: Array<{ name: string; domain: string; speed: number; hoursPerDay: number | null }>
    militaryUnits: Array<{
      name: string
      type: string
      crew: number
      attack: number
      defense: number
      speed: number
      range: number
      morale: number
    }>
  }
}

export type MapAtlasBurgInput = {
  id: string
  name: string
  row: Row
}

export type MapAtlasStateRanking = {
  id: number
  name: string
  rainMedian: number | null
  temperatureMedian: number | null
  population: number
  density: number
  urbanShare: number
  development: number | null
  prosperity: number | null
  troops: number
  treasury: number | null
  tradeBalance: number | null
  routeDensity: number
  ports: number
  events: number
}

const asRecord = (value: unknown): Row =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {}

const asArray = <T = unknown>(value: unknown): T[] =>
  Array.isArray(value) ? value as T[] : []

const numberValue = (value: unknown): number | null => {
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

const textValue = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : ''

const packOf = (data: Row) => asRecord(data.pack)
const gridOf = (data: Row) => asRecord(data.grid)
const settingsOf = (data: Row) => asRecord(data.settings)

const rowsOf = (data: Row, key: string): Row[] =>
  asArray(packOf(data)[key]).map(asRecord).filter((row) => Object.keys(row).length > 0)

const cellsOf = (data: Row): Cell[] =>
  asArray<Cell>(packOf(data).cells)

const gridCellsOf = (data: Row): GridCell[] =>
  asArray<GridCell>(gridOf(data).cells)

const byId = (data: Row, key: string, id: unknown): Row | null => {
  if (id == null) return null
  return rowsOf(data, key).find((row) => String(row.i ?? row.id) === String(id)) ?? null
}

const nameById = (data: Row, key: string, id: unknown, fallback = '') => {
  const row = byId(data, key, id)
  return textValue(row?.name) || textValue(row?.fullName) || fallback
}

const round = (value: number, digits = 1) => {
  const power = 10 ** digits
  return Math.round(value * power) / power
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)

const settingNumber = (data: Row, key: string, fallback: number) =>
  numberValue(settingsOf(data)[key]) ?? fallback

const distanceScale = (data: Row) => settingNumber(data, 'distanceScale', 1)
const distanceUnit = (data: Row) => textValue(settingsOf(data).distanceUnit) || 'map units'

const areaUnit = (data: Row) => {
  const configured = textValue(settingsOf(data).areaUnit)
  if (configured && configured !== 'square') return configured
  const unit = distanceUnit(data)
  return unit === 'map units' ? 'map units²' : `${unit}²`
}

const populationRate = (data: Row) => settingNumber(data, 'populationRate', 1)
const urbanizationRate = (data: Row) => settingNumber(data, 'urbanization', 1)
const heightExponent = (data: Row) => settingNumber(data, 'heightExponent', 1.8)

const heightMeters = (data: Row, height: number) => {
  const exponent = heightExponent(data)
  if (height >= 20) return (height - 18) ** exponent
  if (height > 0) return ((height - 20) / height) * 50
  return -990
}

const weightedMean = (values: WeightedRow[]) => {
  const valid = values.filter((row) => Number.isFinite(row.value) && Number.isFinite(row.weight) && row.weight > 0)
  const totalWeight = sum(valid.map((row) => row.weight))
  return totalWeight ? sum(valid.map((row) => row.value * row.weight)) / totalWeight : null
}

const weightedQuantile = (values: WeightedRow[], q: number) => {
  const valid = values
    .filter((row) => Number.isFinite(row.value) && Number.isFinite(row.weight) && row.weight > 0)
    .sort((left, right) => left.value - right.value)
  if (!valid.length) return null
  const totalWeight = sum(valid.map((row) => row.weight))
  const target = Math.max(0, Math.min(1, q)) * totalWeight
  let cursor = 0
  for (const row of valid) {
    cursor += row.weight
    if (cursor >= target) return row.value
  }
  return valid[valid.length - 1].value
}

const stats = (values: WeightedRow[]): Stats | null => {
  const valid = values.filter((row) => Number.isFinite(row.value) && Number.isFinite(row.weight) && row.weight > 0)
  if (!valid.length) return null
  const mean = weightedMean(valid)
  const p10 = weightedQuantile(valid, 0.1)
  const median = weightedQuantile(valid, 0.5)
  const p90 = weightedQuantile(valid, 0.9)
  if (mean == null || p10 == null || median == null || p90 == null) return null
  return {
    mean: round(mean, 1),
    p10: round(p10, 1),
    median: round(median, 1),
    p90: round(p90, 1),
    min: round(Math.min(...valid.map((row) => row.value)), 1),
    max: round(Math.max(...valid.map((row) => row.value)), 1),
  }
}

const pct = (value: number | null | undefined) =>
  value == null ? '—' : `${round(value * 100, 1)}%`

const directionName = (xBand: number, yBand: number) => {
  const vertical = ['北', '中', '南'][yBand] ?? '中'
  const horizontal = ['西', '中', '东'][xBand] ?? '中'
  if (vertical === '中' && horizontal === '中') return '中央'
  if (vertical === '中') return horizontal
  if (horizontal === '中') return vertical
  return vertical + horizontal
}

const directionalMean = (
  cells: Cell[],
  getter: (cell: Cell) => number | null,
): Direction | null => {
  const usable = cells.filter((cell) => Array.isArray(cell.p) && getter(cell) != null)
  if (!usable.length) return null
  const xs = usable.map((cell) => Number(cell.p?.[0]))
  const ys = usable.map((cell) => Number(cell.p?.[1]))
  const minX = Math.min(...xs), maxX = Math.max(...xs)
  const minY = Math.min(...ys), maxY = Math.max(...ys)
  const width = Math.max(1e-9, maxX - minX)
  const height = Math.max(1e-9, maxY - minY)
  const buckets = new Map<string, WeightedRow[]>()
  for (const cell of usable) {
    const x = Number(cell.p?.[0]), y = Number(cell.p?.[1])
    const xBand = Math.min(2, Math.floor(((x - minX) / width) * 3))
    const yBand = Math.min(2, Math.floor(((y - minY) / height) * 3))
    const key = directionName(xBand, yBand)
    const bucket = buckets.get(key) ?? []
    bucket.push({
      value: getter(cell)!,
      weight: Math.max(0.0001, Number(cell.area ?? 1)),
    })
    buckets.set(key, bucket)
  }
  const ranked = [...buckets.entries()]
    .map(([name, values]) => ({ name, value: weightedMean(values) }))
    .filter((row): row is { name: string; value: number } => row.value != null)
    .sort((left, right) => left.value - right.value)
  if (!ranked.length) return null
  return {
    low: ranked[0].name,
    high: ranked[ranked.length - 1].name,
    spread: round(ranked[ranked.length - 1].value - ranked[0].value, 1),
  }
}

const directionalSum = (
  cells: Cell[],
  getter: (cell: Cell) => number,
): Direction | null => {
  const usable = cells.filter((cell) => Array.isArray(cell.p))
  if (!usable.length) return null
  const xs = usable.map((cell) => Number(cell.p?.[0]))
  const ys = usable.map((cell) => Number(cell.p?.[1]))
  const minX = Math.min(...xs), maxX = Math.max(...xs)
  const minY = Math.min(...ys), maxY = Math.max(...ys)
  const width = Math.max(1e-9, maxX - minX)
  const height = Math.max(1e-9, maxY - minY)
  const buckets = new Map<string, number>()
  for (const cell of usable) {
    const x = Number(cell.p?.[0]), y = Number(cell.p?.[1])
    const xBand = Math.min(2, Math.floor(((x - minX) / width) * 3))
    const yBand = Math.min(2, Math.floor(((y - minY) / height) * 3))
    const key = directionName(xBand, yBand)
    buckets.set(key, (buckets.get(key) ?? 0) + Math.max(0, getter(cell)))
  }
  const ranked = [...buckets.entries()].sort((left, right) => left[1] - right[1])
  if (!ranked.length) return null
  return {
    low: ranked[0][0],
    high: ranked[ranked.length - 1][0],
    spread: round(ranked[ranked.length - 1][1] - ranked[0][1], 1),
  }
}

const actualBurgPeople = (data: Row, burg: Row) =>
  Math.max(0, numberValue(burg.population) ?? 0) * populationRate(data) * urbanizationRate(data)

const cellPeople = (data: Row, cell: Cell) => {
  const rural = Math.max(0, Number(cell.pop ?? 0)) * populationRate(data)
  const burg = Number(cell.burg ?? 0) > 0 ? byId(data, 'burgs', Number(cell.burg)) : null
  const urban = burg ? actualBurgPeople(data, burg) : 0
  return { rural, urban, total: rural + urban }
}

const namedShares = (
  totals: Map<number, number>,
  sourceRows: Row[],
  limit = 5,
): NamedShare[] => {
  const total = sum([...totals.values()])
  if (!total) return []
  return [...totals.entries()]
    .filter(([id, value]) => id > 0 && value > 0)
    .sort((left, right) => right[1] - left[1])
    .slice(0, limit)
    .map(([id, value]) => ({
      id,
      name: textValue(sourceRows.find((row) => Number(row.i) === id)?.name) || `#${id}`,
      value: round(value, 1),
      share: round(value / total, 4),
    }))
}

const shannonDiversity = (values: number[]) => {
  const positive = values.filter((value) => value > 0)
  const total = sum(positive)
  if (!total || positive.length <= 1) return 0
  const entropy = positive.reduce((acc, value) => {
    const p = value / total
    return acc - p * Math.log(p)
  }, 0)
  return round(entropy / Math.log(positive.length), 3)
}

const hierarchyDigest = (
  sourceRows: Row[],
  relevantIds: Set<number>,
  typeKey: string,
): HierarchyDigest | null => {
  const relevant = sourceRows.filter((row) => relevantIds.has(Number(row.i)) && Number(row.i) > 0)
  if (!relevant.length) return null
  const rowMap = new Map(sourceRows.map((row) => [Number(row.i), row]))
  const directChildren = new Map<number, number>()
  const depths: number[] = []
  const roots = new Map<number, number>()

  for (const row of relevant) {
    const id = Number(row.i)
    const origins = asArray<number | null>(row.origins).filter((value): value is number => typeof value === 'number' && value > 0)
    for (const parent of origins) directChildren.set(parent, (directChildren.get(parent) ?? 0) + 1)

    let cursor = id
    let depth = 0
    const seen = new Set<number>()
    while (cursor > 0 && !seen.has(cursor) && depth < 24) {
      seen.add(cursor)
      const current = rowMap.get(cursor)
      const parent = asArray<number | null>(current?.origins).find((value): value is number => typeof value === 'number' && value > 0)
      if (!parent) break
      cursor = parent
      depth++
    }
    depths.push(depth)
    roots.set(cursor, (roots.get(cursor) ?? 0) + 1)
  }

  const typeCounts = new Map<string, number>()
  for (const row of relevant) {
    const type = textValue(row[typeKey]) || '未标注'
    typeCounts.set(type, (typeCounts.get(type) ?? 0) + 1)
  }

  return {
    roots: [...roots.entries()]
      .sort((left, right) => right[1] - left[1])
      .slice(0, 4)
      .map(([id]) => textValue(rowMap.get(id)?.name) || `#${id}`),
    meanDepth: round(depths.length ? sum(depths) / depths.length : 0, 2),
    mainParents: [...directChildren.entries()]
      .sort((left, right) => right[1] - left[1])
      .slice(0, 4)
      .map(([id, children]) => ({
        name: textValue(rowMap.get(id)?.name) || `#${id}`,
        children,
      })),
    types: [...typeCounts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((left, right) => right.count - left.count || left.name.localeCompare(right.name)),
  }
}

const componentStats = (cells: Cell[]) => {
  if (!cells.length) return { count: 0, largestShare: 0 }
  const byCell = new Map(cells.map((cell) => [Number(cell.i), cell]))
  const unseen = new Set(byCell.keys())
  const areas: number[] = []
  while (unseen.size) {
    const first = unseen.values().next().value as number
    unseen.delete(first)
    const stack = [first]
    let area = 0
    while (stack.length) {
      const id = stack.pop()!
      const cell = byCell.get(id)
      if (!cell) continue
      area += Math.max(0.0001, Number(cell.area ?? 1))
      for (const neighbor of asArray<number>(cell.c)) {
        if (!unseen.has(neighbor) || !byCell.has(neighbor)) continue
        unseen.delete(neighbor)
        stack.push(neighbor)
      }
    }
    areas.push(area)
  }
  const total = sum(areas)
  return {
    count: areas.length,
    largestShare: total ? round(Math.max(...areas) / total, 4) : 0,
  }
}

const borderStats = (data: Row, cells: Cell[], onlyStateId: number | null) => {
  if (!onlyStateId) {
    return {
      edges: 0,
      cultureMismatch: null,
      religionMismatch: null,
      meanElevation: null,
    }
  }
  const all = new Map(cellsOf(data).map((cell) => [Number(cell.i), cell]))
  let edges = 0
  let cultureCompared = 0
  let cultureMismatch = 0
  let religionCompared = 0
  let religionMismatch = 0
  const elevations: number[] = []

  for (const cell of cells) {
    for (const neighborId of asArray<number>(cell.c)) {
      const neighbor = all.get(neighborId)
      if (!neighbor || Number(neighbor.h ?? 0) < 20 || Number(neighbor.state ?? 0) === onlyStateId) continue
      edges++
      const culture = Number(cell.culture ?? 0), otherCulture = Number(neighbor.culture ?? 0)
      if (culture > 0 && otherCulture > 0) {
        cultureCompared++
        if (culture !== otherCulture) cultureMismatch++
      }
      const religion = Number(cell.religion ?? 0), otherReligion = Number(neighbor.religion ?? 0)
      if (religion > 0 && otherReligion > 0) {
        religionCompared++
        if (religion !== otherReligion) religionMismatch++
      }
      elevations.push(heightMeters(data, Number(cell.h ?? 20)))
    }
  }

  return {
    edges,
    cultureMismatch: cultureCompared ? round(cultureMismatch / cultureCompared, 4) : null,
    religionMismatch: religionCompared ? round(religionMismatch / religionCompared, 4) : null,
    meanElevation: elevations.length ? round(sum(elevations) / elevations.length, 0) : null,
  }
}

const routeTouches = (route: Row, cellIds: Set<number>) => {
  const explicitCells = asArray<number>(route.cells)
  if (explicitCells.some((id) => cellIds.has(Number(id)))) return true
  return asArray<unknown[]>(route.points).some((point) => cellIds.has(Number(point?.[2])))
}

const routeLength = (route: Row) => {
  const stored = numberValue(route.length)
  if (stored != null) return stored
  const points = asArray<unknown[]>(route.points)
  let length = 0
  for (let index = 1; index < points.length; index++) {
    const previous = points[index - 1]
    const current = points[index]
    const x0 = numberValue(previous?.[0]), y0 = numberValue(previous?.[1])
    const x1 = numberValue(current?.[0]), y1 = numberValue(current?.[1])
    if (x0 == null || y0 == null || x1 == null || y1 == null) continue
    length += Math.hypot(x1 - x0, y1 - y0)
  }
  return length
}

const riverTouches = (river: Row, cellIds: Set<number>) =>
  asArray<number>(river.cells).some((id) => id >= 0 && cellIds.has(Number(id)))

const eventTouches = (event: Row, cellIds: Set<number>, stateIds: Set<number>) => {
  const cell = numberValue(event.cell)
  if (cell != null && cellIds.has(cell)) return true
  const ids = [
    ...asArray<number>(event.attackers),
    ...asArray<number>(event.defenders),
    ...asArray<number>(event.states),
    numberValue(event.suzerain) ?? 0,
    numberValue(event.vassal) ?? 0,
  ].filter((id) => id > 0)
  return ids.some((id) => stateIds.has(id))
}

const journeyTouches = (journey: Row, cellIds: Set<number>) =>
  asArray<Row>(journey.segments).some((segment) => {
    const from = numberValue(segment.from)
    const to = numberValue(segment.to)
    if (from != null && cellIds.has(from)) return true
    if (to != null && cellIds.has(to)) return true
    return asArray<unknown[]>(segment.points).some((point) => cellIds.has(Number(point?.[2])))
  })

const KM_IN_DISTANCE_UNIT: Record<string, number> = {
  km: 1,
  mi: 1.609344,
  lg: 4.828032,
  vr: 1.0668,
  nmi: 1.852,
  nlg: 5.556,
}

const journeyDistanceUnitRatio = (data: Row) => {
  const kmInUnit = KM_IN_DISTANCE_UNIT[distanceUnit(data)] ?? 0
  return kmInUnit ? 1 / kmInUnit : 1
}

const journeyTransportRows = (data: Row) => {
  const options = asRecord(settingsOf(data).options)
  const map = asRecord(options.map)
  return asArray<Row>(map.transports)
}

const journeyTransportInfo = (data: Row, name: string) => {
  const transport = journeyTransportRows(data).find((row) => textValue(row.name) === name)
  const domain = textValue(transport?.domain) || 'air'
  const configuredHours = numberValue(transport?.hoursPerDay)
  const fallbackHours = domain === 'land'
    ? 8
    : domain === 'water'
      ? 12
      : domain === 'stay'
        ? 24
        : 8
  const hoursPerDay = configuredHours != null && configuredHours > 0 && configuredHours <= 24
    ? configuredHours
    : fallbackHours
  return { domain, hoursPerDay }
}

const journeyElapsedHours = (hours: number, hoursPerDay: number) => {
  if (!Number.isFinite(hours) || hours <= 0) return 0
  const rate = hoursPerDay > 0 && hoursPerDay <= 24 ? hoursPerDay : 24
  const days = Math.floor(hours / rate)
  return days * 24 + (hours - days * rate)
}

const median = (values: number[]) => {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b)
  if (!sorted.length) return null
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2
}

const journeyDigest = (data: Row, journeys: Row[]) => {
  const modeCounts = new Map<string, number>()
  const typeCounts = new Map<string, number>()
  const summaries: Array<{
    name: string
    distance: number
    calendarDays: number
    modes: string[]
  }> = []
  let offRoadSegments = 0
  let explicitDurationSegments = 0
  let hiddenSegments = 0
  const unitRatio = journeyDistanceUnitRatio(data)
  const scale = distanceScale(data)

  for (const journey of journeys) {
    const journeyType = textValue(journey.type) || 'Travel'
    typeCounts.set(journeyType, (typeCounts.get(journeyType) ?? 0) + 1)
    let totalDistance = 0
    let elapsedHours = 0
    const modes = new Set<string>()

    for (const segment of asArray<Row>(journey.segments)) {
      if (segment.visible === false) {
        hiddenSegments++
        continue
      }
      const transport = textValue(segment.transport) || 'Unknown'
      const { domain, hoursPerDay } = journeyTransportInfo(data, transport)
      modes.add(transport)
      modeCounts.set(transport, (modeCounts.get(transport) ?? 0) + 1)

      const stay = domain === 'stay'
      const segmentDistance = stay
        ? 0
        : Math.max(0, numberValue(segment.distance) ?? 0) * scale
      totalDistance += segmentDistance

      const explicitDuration = numberValue(segment.duration)
      if (explicitDuration != null) explicitDurationSegments++
      if (segment.avoidRoads === true) offRoadSegments++

      const storedSpeed = Math.max(0, numberValue(segment.speed) ?? 0)
      const effectiveSpeed = storedSpeed * (segment.avoidRoads === true ? 0.5 : 1) * unitRatio
      const travelHours = explicitDuration != null
        ? Math.max(0, explicitDuration)
        : effectiveSpeed > 0
          ? segmentDistance / effectiveSpeed
          : 0
      elapsedHours += journeyElapsedHours(travelHours, hoursPerDay)
    }

    summaries.push({
      name: textValue(journey.name) || `Journey #${journey.i ?? summaries.length + 1}`,
      distance: round(totalDistance, 1),
      calendarDays: round(elapsedHours / 24, 2),
      modes: [...modes],
    })
  }

  const byDays = [...summaries]
    .sort((left, right) => right.calendarDays - left.calendarDays || right.distance - left.distance)
    .slice(0, 5)

  return {
    modes: [...modeCounts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((left, right) => right.count - left.count || left.name.localeCompare(right.name)),
    types: [...typeCounts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((left, right) => right.count - left.count || left.name.localeCompare(right.name)),
    medianDistance: median(summaries.map((row) => row.distance)),
    medianCalendarDays: median(summaries.map((row) => row.calendarDays)),
    offRoadSegments,
    explicitDurationSegments,
    hiddenSegments,
    longest: byDays,
  }
}

const topTags = (rows: Row[], limit = 6) => {
  const counts = new Map<string, number>()
  for (const row of rows) {
    for (const tagRaw of asArray(row.tags)) {
      const tag = textValue(tagRaw)
      if (tag) counts.set(tag, (counts.get(tag) ?? 0) + 1)
    }
  }
  return [...counts.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, limit)
    .map(([name, count]) => ({ name, count }))
}

const worldSettings = (data: Row): MapAtlasMacroSummary['setting'] => {
  const settings = settingsOf(data)
  const options = asRecord(settings.options)
  const map = asRecord(options.map)
  const geography = asRecord(map.geography)
  const coords = asRecord(geography.coordinates)
  const fallbackCoords = asRecord(data.mapCoordinates)
  const coordinates = Object.keys(coords).length ? coords : fallbackCoords
  const climate = asRecord(map.climate)
  const temperature = asRecord(climate.temperature)
  const lore = asRecord(map.lore)
  const calendar = asRecord(lore.calendar)

  const latN = numberValue(coordinates.latN)
  const latS = numberValue(coordinates.latS)
  const latT = numberValue(coordinates.latT)
  const lonW = numberValue(coordinates.lonW)
  const lonE = numberValue(coordinates.lonE)
  const lonT = numberValue(coordinates.lonT)

  return {
    latitude: latN != null || latS != null
      ? {
          north: latN ?? 0,
          south: latS ?? 0,
          span: latT ?? (latN != null && latS != null ? Math.abs(latN - latS) : 0),
        }
      : null,
    longitude: lonW != null || lonE != null
      ? {
          west: lonW ?? 0,
          east: lonE ?? 0,
          span: lonT ?? (lonW != null && lonE != null ? Math.abs(lonE - lonW) : 0),
        }
      : null,
    calendar: Object.keys(calendar).length
      ? {
          year: numberValue(calendar.year) ?? 0,
          era: textValue(calendar.era),
          eraShort: textValue(calendar.eraShort),
        }
      : null,
    climateAnchors: Object.keys(climate).length
      ? {
          equatorC: numberValue(temperature.equator),
          northPoleC: numberValue(temperature.northPole),
          southPoleC: numberValue(temperature.southPole),
          precipitation: numberValue(climate.precipitation),
          winds: asArray<number>(climate.winds).filter(Number.isFinite),
        }
      : null,
    eras: asArray<Row>(map.eras)
      .map((row) => ({ level: numberValue(row.level) ?? 0, name: textValue(row.name) }))
      .filter((row) => row.level > 0 && row.name),
    transports: asArray<Row>(map.transports)
      .map((row) => ({
        name: textValue(row.name),
        domain: textValue(row.domain),
        speed: numberValue(row.speed) ?? 0,
        hoursPerDay: numberValue(row.hoursPerDay),
      }))
      .filter((row) => row.name),
    militaryUnits: asArray<Row>(asRecord(map.military).units)
      .map((row) => ({
        name: textValue(row.name),
        type: textValue(row.type),
        crew: numberValue(row.crew) ?? 0,
        attack: numberValue(row.attack) ?? 0,
        defense: numberValue(row.defense) ?? 0,
        speed: numberValue(row.speed) ?? 0,
        range: numberValue(row.range) ?? 0,
        morale: numberValue(row.morale) ?? 0,
      }))
      .filter((row) => row.name),
  }
}

const compute = (
  data: Row,
  label: string,
  sourceCells: Row[],
): MapAtlasMacroSummary | null => {
  const cells = sourceCells as Cell[]
  if (!cells.length) return null
  const gridById = new Map(gridCellsOf(data).map((cell) => [Number(cell.i), cell]))
  const scale = distanceScale(data)
  const area = sum(cells.map((cell) => Math.max(0, Number(cell.area ?? 0)) * scale ** 2))
  const rawArea = sum(cells.map((cell) => Math.max(0.0001, Number(cell.area ?? 1))))

  const cellIds = new Set(cells.map((cell) => Number(cell.i)))
  const stateIds = new Set(cells.map((cell) => Number(cell.state ?? 0)).filter((id) => id > 0))
  const burgIds = new Set(cells.map((cell) => Number(cell.burg ?? 0)).filter((id) => id > 0))
  const cultureIds = new Set(cells.map((cell) => Number(cell.culture ?? 0)).filter((id) => id > 0))
  const religionIds = new Set(cells.map((cell) => Number(cell.religion ?? 0)).filter((id) => id > 0))

  const burgs = rowsOf(data, 'burgs').filter((burg) => burgIds.has(Number(burg.i)))
  const states = rowsOf(data, 'states').filter((state) => stateIds.has(Number(state.i)))
  const biomes = rowsOf(data, 'biomes')
  const goods = rowsOf(data, 'goods')
  const markets = rowsOf(data, 'markets').filter((market) => {
    const center = byId(data, 'burgs', market.centerBurgId)
    return center ? burgIds.has(Number(center.i)) : false
  })

  const precipRows: WeightedRow[] = []
  const tempRows: WeightedRow[] = []
  const elevationRows: WeightedRow[] = []
  const inhabitedPrecip: WeightedRow[] = []
  const inhabitedTemp: WeightedRow[] = []
  const developmentRows: WeightedRow[] = []
  const prosperityRows: WeightedRow[] = []
  const biomeArea = new Map<number, number>()
  const biomePeople = new Map<number, number>()
  const culturePeople = new Map<number, number>()
  const religionPeople = new Map<number, number>()
  const resourceArea = new Map<number, number>()
  let rural = 0
  let urban = 0
  let coastalPeople = 0
  let riverPeople = 0
  let coastArea = 0
  let riverArea = 0
  let habitabilityTotal = 0
  let habitabilityArea = 0

  for (const cell of cells) {
    const weight = Math.max(0.0001, Number(cell.area ?? 1))
    const grid = gridById.get(Number(cell.g))
    const precip = numberValue(grid?.prec)
    const temp = numberValue(grid?.temp)
    const elevation = heightMeters(data, Number(cell.h ?? 20))
    if (precip != null) precipRows.push({ value: precip * 100, weight })
    if (temp != null) tempRows.push({ value: temp, weight })
    elevationRows.push({ value: elevation, weight })

    const people = cellPeople(data, cell)
    rural += people.rural
    urban += people.urban
    if (Number(cell.t) === 1) {
      coastArea += weight
      coastalPeople += people.total
    }
    if (Number(cell.r ?? 0) > 0) {
      riverArea += weight
      riverPeople += people.total
    }
    if (precip != null && people.total > 0) inhabitedPrecip.push({ value: precip * 100, weight: people.total })
    if (temp != null && people.total > 0) inhabitedTemp.push({ value: temp, weight: people.total })

    const biomeId = Number(cell.biome ?? 0)
    if (biomeId > 0) {
      biomeArea.set(biomeId, (biomeArea.get(biomeId) ?? 0) + weight)
      biomePeople.set(biomeId, (biomePeople.get(biomeId) ?? 0) + people.total)
      const habitability = numberValue(biomes.find((row) => Number(row.i) === biomeId)?.habitability)
      if (habitability != null) {
        habitabilityTotal += habitability * weight
        habitabilityArea += weight
      }
    }

    const culture = Number(cell.culture ?? 0)
    if (culture > 0) culturePeople.set(culture, (culturePeople.get(culture) ?? 0) + people.rural)
    const burg = Number(cell.burg ?? 0) > 0 ? byId(data, 'burgs', Number(cell.burg)) : null
    const urbanCulture = Number(burg?.culture ?? culture)
    if (urbanCulture > 0) culturePeople.set(urbanCulture, (culturePeople.get(urbanCulture) ?? 0) + people.urban)

    const religion = Number(cell.religion ?? 0)
    if (religion > 0) religionPeople.set(religion, (religionPeople.get(religion) ?? 0) + people.total)

    const good = Number(cell.good ?? 0)
    if (good > 0) resourceArea.set(good, (resourceArea.get(good) ?? 0) + weight)

    const development = numberValue(cell.development)
    if (development != null && people.total > 0) developmentRows.push({ value: development, weight: people.total })
    const prosperity = numberValue(cell.prosperity)
    if (prosperity != null && people.total > 0) prosperityRows.push({ value: prosperity, weight: people.total })
  }

  const roughness: WeightedRow[] = []
  const byCell = new Map(cells.map((cell) => [Number(cell.i), cell]))
  for (const cell of cells) {
    const id = Number(cell.i)
    for (const neighborId of asArray<number>(cell.c)) {
      if (neighborId <= id) continue
      const neighbor = byCell.get(neighborId)
      if (!neighbor) continue
      roughness.push({
        value: Math.abs(heightMeters(data, Number(cell.h ?? 20)) - heightMeters(data, Number(neighbor.h ?? 20))),
        weight: Math.max(0.0001, (Number(cell.area ?? 1) + Number(neighbor.area ?? 1)) / 2),
      })
    }
  }

  const totalPeople = rural + urban
  const topCitiesRaw = burgs
    .map((burg) => ({
      name: textValue(burg.name) || `#${burg.i}`,
      people: actualBurgPeople(data, burg),
      capital: Boolean(burg.capital),
      port: Boolean(burg.port),
    }))
    .sort((left, right) => right.people - left.people)
  const topCities = topCitiesRaw.slice(0, 5).map((city) => ({
    ...city,
    people: round(city.people, 0),
    share: totalPeople ? round(city.people / totalPeople, 4) : 0,
  }))
  const top3Share = totalPeople ? sum(topCitiesRaw.slice(0, 3).map((city) => city.people)) / totalPeople : 0
  const primacy = topCitiesRaw.length > 1 && topCitiesRaw[1].people > 0
    ? topCitiesRaw[0].people / topCitiesRaw[1].people
    : null
  const portUrban = burgs.filter((burg) => Boolean(burg.port)).reduce((total, burg) => total + actualBurgPeople(data, burg), 0)

  const forms = new Map<string, number>()
  for (const state of states) {
    const form = textValue(state.formName) || textValue(state.form) || textValue(state.type) || '未标注'
    forms.set(form, (forms.get(form) ?? 0) + 1)
  }

  const diplomacy = new Map<string, number>()
  const hostilePairs: Array<{ left: string; right: string; relation: string }> = []
  const stateById = new Map(states.map((state) => [Number(state.i), state]))
  const sortedStateIds = [...stateIds].sort((a, b) => a - b)
  for (let leftIndex = 0; leftIndex < sortedStateIds.length; leftIndex++) {
    const leftId = sortedStateIds[leftIndex]
    const left = stateById.get(leftId)
    const leftDiplomacy = asArray<string>(left?.diplomacy)
    for (let rightIndex = leftIndex + 1; rightIndex < sortedStateIds.length; rightIndex++) {
      const rightId = sortedStateIds[rightIndex]
      const relation = textValue(leftDiplomacy[rightId]) || 'Unknown'
      diplomacy.set(relation, (diplomacy.get(relation) ?? 0) + 1)
      if (relation === 'Enemy' || relation === 'Rival' || relation === 'Suspicion') {
        hostilePairs.push({
          left: textValue(left?.name) || `#${leftId}`,
          right: textValue(stateById.get(rightId)?.name) || `#${rightId}`,
          relation,
        })
      }
    }
  }

  const troops = states.reduce((total, state) =>
    total + asArray<Row>(state.military).reduce((acc, regiment) => acc + Math.max(0, numberValue(regiment.t) ?? 0), 0),
  0)

  const events = rowsOf(data, 'events').filter((event) => eventTouches(event, cellIds, stateIds))
  const activeWars = events
    .filter((event) => event.type === 'war' && !textValue(event.end))
    .map((event) => textValue(event.name) || `War #${event.i}`)
  const alliances = events.filter((event) => event.type === 'alliance').length
  const vassalages = events.filter((event) => event.type === 'vassalage').length

  const components = componentStats(cells)
  const onlyStateId = stateIds.size === 1 ? [...stateIds][0] : null
  const border = borderStats(data, cells, onlyStateId)
  let stateDetail: MapAtlasMacroSummary['politics']['stateDetail'] = null
  if (onlyStateId) {
    const state = byId(data, 'states', onlyStateId)
    const diplomacyValues = asArray<string>(state?.diplomacy)
    const neighbors = asArray<number>(state?.neighbors).map((id) => ({
      name: nameById(data, 'states', id, `#${id}`),
      relation: textValue(diplomacyValues[id]) || 'Unknown',
    }))
    const economy = asRecord(state?.economy)
    const budget = asRecord(economy.budget)
    stateDetail = {
      neighbors,
      borderAdjacencyEdges: border.edges,
      borderCultureMismatchShare: border.cultureMismatch,
      borderReligionMismatchShare: border.religionMismatch,
      borderMeanElevationM: border.meanElevation,
      treasury: round(numberValue(economy.treasury) ?? 0, 1),
      collected: round(numberValue(economy.collected) ?? 0, 1),
      pocketed: round(numberValue(economy.pocketed) ?? 0, 1),
      corruption: numberValue(budget.corruption),
      salesTax: numberValue(economy.salesTax),
      pollTax: numberValue(economy.pollTax),
      marketFee: numberValue(economy.marketFee),
    }
  }

  const productionValue = new Map<number, number>()
  let grossBurgProduct = 0
  for (const burg of burgs) {
    grossBurgProduct += Math.max(0, numberValue(burg.product) ?? 0)
    for (const tuple of asArray<unknown[]>(burg.production)) {
      const goodId = numberValue(tuple?.[0])
      const units = numberValue(tuple?.[1])
      if (goodId == null || units == null) continue
      const base = numberValue(byId(data, 'goods', goodId)?.value) ?? 1
      productionValue.set(goodId, (productionValue.get(goodId) ?? 0) + units * base)
    }
  }

  const highPriceSignals: MapAtlasMacroSummary['economy']['highPriceSignals'] = []
  let nearEmptyMarketGoods = 0
  let ruralEarned = 0
  let ruralSpent = 0
  let ruralMarketMargin = 0
  for (const market of markets) {
    const center = byId(data, 'burgs', market.centerBurgId)
    const marketName = textValue(market.name) || textValue(center?.name) || `Market #${market.i}`
    const goodsObject = asRecord(market.goods)
    for (const [idText, raw] of Object.entries(goodsObject)) {
      const marketGood = asRecord(raw)
      const goodId = Number(idText)
      const good = byId(data, 'goods', goodId)
      const base = numberValue(good?.value)
      const price = numberValue(marketGood.price)
      const stock = numberValue(marketGood.stock) ?? 0
      if (stock <= 0.01) nearEmptyMarketGoods++
      if (base != null && base > 0 && price != null && price > 0) {
        highPriceSignals.push({
          market: marketName,
          good: textValue(good?.name) || `#${goodId}`,
          ratio: round(price / base, 2),
          stock: round(stock, 2),
        })
      }
    }
    const ruralDay = asRecord(market.rural)
    ruralEarned += numberValue(ruralDay.earned) ?? 0
    ruralSpent += numberValue(ruralDay.spent) ?? 0
    ruralMarketMargin += numberValue(ruralDay.margin) ?? 0
  }
  highPriceSignals.sort((left, right) => right.ratio - left.ratio)

  const importValues = new Map<number, number>()
  const exportValues = new Map<number, number>()
  const tradePartners = new Map<number, number>()
  let importsBase = 0
  let exportsBase = 0
  let interstateBase = 0
  let tax = 0
  let tariff = 0
  let carriage = 0

  const marketState = (marketId: number) => {
    const market = byId(data, 'markets', marketId)
    const center = market ? byId(data, 'burgs', market.centerBurgId) : null
    return Number(center?.state ?? 0)
  }

  for (const deal of asArray<unknown[]>(packOf(data).deals)) {
    const burgId = numberValue(deal?.[0])
    const marketId = numberValue(deal?.[1])
    const goodId = numberValue(deal?.[2])
    const kind = numberValue(deal?.[3])
    const units = numberValue(deal?.[4])
    const dealTax = numberValue(deal?.[6]) ?? 0
    const dealTariff = numberValue(deal?.[7]) ?? 0
    const perUnitCarriage = numberValue(deal?.[8]) ?? 0
    if (burgId == null || marketId == null || goodId == null || kind == null || units == null || kind === 3) continue

    const burg = byId(data, 'burgs', burgId)
    const burgState = Number(burg?.state ?? 0)
    const centerState = marketState(marketId)
    if (!burgState || !centerState) continue
    const base = numberValue(byId(data, 'goods', goodId)?.value) ?? 0
    const baseValue = Math.max(0, units * base)
    if (burgState !== centerState && stateIds.has(burgState) && stateIds.has(centerState)) {
      interstateBase += baseValue
    }

    if (onlyStateId && burgState !== centerState && (burgState === onlyStateId || centerState === onlyStateId)) {
      const isExport = kind === 0 ? burgState === onlyStateId : centerState === onlyStateId
      const partner = burgState === onlyStateId ? centerState : burgState
      if (isExport) {
        exportsBase += baseValue
        exportValues.set(goodId, (exportValues.get(goodId) ?? 0) + baseValue)
      } else {
        importsBase += baseValue
        importValues.set(goodId, (importValues.get(goodId) ?? 0) + baseValue)
      }
      tradePartners.set(partner, (tradePartners.get(partner) ?? 0) + baseValue)
      tax += dealTax
      tariff += dealTariff
      carriage += units * perUnitCarriage
    }
  }

  const oneStateTrade = onlyStateId
    ? {
        importsBaseValue: round(importsBase, 1),
        exportsBaseValue: round(exportsBase, 1),
        balanceBaseValue: round(exportsBase - importsBase, 1),
        importGoods: namedShares(importValues, goods),
        exportGoods: namedShares(exportValues, goods),
        partners: [...tradePartners.entries()]
          .sort((left, right) => right[1] - left[1])
          .slice(0, 5)
          .map(([id, value]) => ({ name: nameById(data, 'states', id, `#${id}`), value: round(value, 1) })),
        tax: round(tax, 1),
        tariff: round(tariff, 1),
        carriage: round(carriage, 1),
      }
    : null

  const routes = rowsOf(data, 'routes').filter((route) => routeTouches(route, cellIds))
  const routeGroups = new Map<string, number>()
  for (const route of routes) {
    const group = textValue(route.group) || '未分类'
    routeGroups.set(group, (routeGroups.get(group) ?? 0) + 1)
  }

  const hubCounts = new Map<number, number>()
  for (const route of routes) {
    const seen = new Set<number>()
    for (const point of asArray<unknown[]>(route.points)) {
      const cell = byCell.get(Number(point?.[2]))
      const burgId = Number(cell?.burg ?? 0)
      if (burgId > 0) seen.add(burgId)
    }
    for (const burgId of seen) hubCounts.set(burgId, (hubCounts.get(burgId) ?? 0) + 1)
  }
  const hubs = [...hubCounts.entries()]
    .sort((left, right) => right[1] - left[1])
    .slice(0, 5)
    .map(([id, count]) => ({ name: nameById(data, 'burgs', id, `#${id}`), routes: count }))

  const rivers = rowsOf(data, 'rivers').filter((river) => riverTouches(river, cellIds))
  const majorRivers = rivers
    .map((river) => ({
      name: [textValue(river.name), textValue(river.type)].filter(Boolean).join(' ') || `River #${river.i}`,
      discharge: numberValue(river.discharge) ?? 0,
      length: round((numberValue(river.length) ?? 0) * scale, 1),
    }))
    .sort((left, right) => right.discharge - left.discharge || right.length - left.length)
    .slice(0, 5)

  const basinStats = new Map<number, { rivers: number; discharge: number }>()
  for (const river of rivers) {
    const basinId = Number(river.basin ?? river.i ?? 0)
    if (basinId <= 0) continue
    const current = basinStats.get(basinId) ?? { rivers: 0, discharge: 0 }
    current.rivers++
    current.discharge += Math.max(0, numberValue(river.discharge) ?? 0)
    basinStats.set(basinId, current)
  }
  const basins = [...basinStats.entries()]
    .sort((left, right) => right[1].discharge - left[1].discharge)
    .slice(0, 5)
    .map(([id, value]) => ({
      name: nameById(data, 'rivers', id, `Basin #${id}`),
      rivers: value.rivers,
      discharge: round(value.discharge, 1),
    }))

  const markers = rowsOf(data, 'markers').filter((row) => cellIds.has(Number(row.cell)))
  const zones = rowsOf(data, 'zones').filter((row) => asArray<number>(row.cells).some((id) => cellIds.has(Number(id))))
  const journeys = rowsOf(data, 'journeys').filter((row) => journeyTouches(row, cellIds))
  const journeySummary = journeyDigest(data, journeys)
  const eventTypes = new Map<string, number>()
  for (const event of events) {
    const type = textValue(event.type) || 'custom'
    eventTypes.set(type, (eventTypes.get(type) ?? 0) + 1)
  }

  const tags = topTags([...markers, ...zones, ...journeys, ...events])

  return {
    label,
    area: round(area, 1),
    areaUnit: areaUnit(data),
    distanceUnit: distanceUnit(data),
    cellCount: cells.length,
    climate: {
      precipitationMm: stats(precipRows),
      temperatureC: stats(tempRows),
      precipitationDirection: directionalMean(cells, (cell) => {
        const value = numberValue(gridById.get(Number(cell.g))?.prec)
        return value == null ? null : value * 100
      }),
      temperatureDirection: directionalMean(cells, (cell) => numberValue(gridById.get(Number(cell.g))?.temp)),
      inhabitedPrecipitationMm: inhabitedPrecip.length ? round(weightedMean(inhabitedPrecip) ?? 0, 0) : null,
      inhabitedTemperatureC: inhabitedTemp.length ? round(weightedMean(inhabitedTemp) ?? 0, 1) : null,
    },
    terrain: {
      elevationM: stats(elevationRows),
      elevationDirection: directionalMean(cells, (cell) => heightMeters(data, Number(cell.h ?? 20))),
      roughnessM: roughness.length ? round(weightedMean(roughness) ?? 0, 0) : null,
      coastAreaShare: rawArea ? round(coastArea / rawArea, 4) : 0,
      riverAreaShare: rawArea ? round(riverArea / rawArea, 4) : 0,
      biomesByArea: namedShares(biomeArea, biomes),
      biomesByPeople: namedShares(biomePeople, biomes),
      meanHabitability: habitabilityArea ? round(habitabilityTotal / habitabilityArea, 1) : null,
    },
    population: {
      total: round(totalPeople, 0),
      rural: round(rural, 0),
      urban: round(urban, 0),
      urbanShare: totalPeople ? round(urban / totalPeople, 4) : 0,
      density: area > 0 ? round(totalPeople / area, 2) : 0,
      coastalShare: totalPeople ? round(coastalPeople / totalPeople, 4) : 0,
      riverShare: totalPeople ? round(riverPeople / totalPeople, 4) : 0,
      portUrbanShare: urban ? round(portUrban / urban, 4) : 0,
      topCities,
      top3Share: round(top3Share, 4),
      primacyRatio: primacy == null ? null : round(primacy, 2),
      direction: directionalSum(cells, (cell) => cellPeople(data, cell).total),
    },
    society: {
      cultures: namedShares(culturePeople, rowsOf(data, 'cultures')),
      religions: namedShares(religionPeople, rowsOf(data, 'religions')),
      cultureDiversity: shannonDiversity([...culturePeople.values()]),
      religionDiversity: shannonDiversity([...religionPeople.values()]),
      cultureHierarchy: hierarchyDigest(rowsOf(data, 'cultures'), cultureIds, 'type'),
      religionHierarchy: hierarchyDigest(rowsOf(data, 'religions'), religionIds, 'type'),
      meanDevelopment: developmentRows.length ? round(weightedMean(developmentRows) ?? 0, 1) : null,
      meanProsperity: prosperityRows.length ? round(weightedMean(prosperityRows) ?? 0, 1) : null,
      settlementRainBiasMm: inhabitedPrecip.length && precipRows.length
        ? round((weightedMean(inhabitedPrecip) ?? 0) - (weightedMean(precipRows) ?? 0), 0)
        : null,
      settlementTemperatureBiasC: inhabitedTemp.length && tempRows.length
        ? round((weightedMean(inhabitedTemp) ?? 0) - (weightedMean(tempRows) ?? 0), 1)
        : null,
    },
    politics: {
      stateNames: states.map((state) => textValue(state.fullName) || textValue(state.name)).filter(Boolean),
      forms: [...forms.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
      diplomacy: [...diplomacy.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
      hostilePairs: hostilePairs.slice(0, 8),
      troops: round(troops, 0),
      activeWars,
      alliances,
      vassalages,
      connectedComponents: components.count,
      largestComponentShare: components.largestShare,
      stateDetail,
    },
    economy: {
      markets: markets.length,
      grossBurgProduct: round(grossBurgProduct, 1),
      production: namedShares(productionValue, goods),
      resourcesByArea: namedShares(resourceArea, goods),
      highPriceSignals: highPriceSignals.slice(0, 6),
      nearEmptyMarketGoods,
      ruralEarned: round(ruralEarned, 1),
      ruralSpent: round(ruralSpent, 1),
      ruralMarketMargin: round(ruralMarketMargin, 1),
      oneStateTrade,
      interstateBaseValue: round(interstateBase, 1),
    },
    transport: {
      ports: burgs.filter((burg) => Boolean(burg.port)).length,
      routeCount: routes.length,
      routeLength: round(sum(routes.map(routeLength)) * scale, 1),
      routeDensity: area > 0 ? round((sum(routes.map(routeLength)) * scale) / area, 4) : 0,
      routeGroups: [...routeGroups.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
      hubs,
      riverCount: rivers.length,
      riverLength: round(sum(rivers.map((river) => numberValue(river.length) ?? 0)) * scale, 1),
      riverDensity: area > 0 ? round((sum(rivers.map((river) => numberValue(river.length) ?? 0)) * scale) / area, 4) : 0,
      navigableRivers: rivers.filter((river) => (numberValue(river.discharge) ?? 0) >= 100).length,
      majorRivers,
      basins,
    },
    story: {
      markers: markers.length,
      zones: zones.length,
      journeys: journeys.length,
      events: events.length,
      eventTypes: [...eventTypes.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
      ongoingEvents: events.filter((event) => !textValue(event.end)).map((event) => textValue(event.name)).filter(Boolean).slice(0, 8),
      tags,
      journeyModes: journeySummary.modes,
      journeyTypes: journeySummary.types,
      journeyMedianDistance: journeySummary.medianDistance == null ? null : round(journeySummary.medianDistance, 1),
      journeyMedianCalendarDays: journeySummary.medianCalendarDays == null ? null : round(journeySummary.medianCalendarDays, 2),
      offRoadSegments: journeySummary.offRoadSegments,
      explicitDurationSegments: journeySummary.explicitDurationSegments,
      hiddenSegments: journeySummary.hiddenSegments,
      longestJourneys: journeySummary.longest,
    },
    setting: worldSettings(data),
  }
}

const statsText = (value: Stats | null, unit: string) =>
  value ? `中位 ${value.median}${unit}，常见范围(P10–P90) ${value.p10}–${value.p90}${unit}，均值 ${value.mean}${unit}` : '无可用数据'

const sharesText = (rows: NamedShare[], limit = 4) =>
  rows.slice(0, limit).map((row) => `${row.name} ${pct(row.share)}`).join('、')

const hierarchyText = (digest: HierarchyDigest | null) => {
  if (!digest) return ''
  const roots = digest.roots.length ? `主要谱系根：${digest.roots.join('、')}` : ''
  const parents = digest.mainParents.length
    ? `分支较多：${digest.mainParents.map((row) => `${row.name}×${row.children}`).join('、')}`
    : ''
  const types = digest.types.length ? `类型：${digest.types.map((row) => `${row.name}×${row.count}`).join('、')}` : ''
  return [roots, parents, `平均谱系深度 ${digest.meanDepth}`, types].filter(Boolean).join('；')
}

export const formatMapAtlasMacro = (
  summary: MapAtlasMacroSummary,
  focus: MapAtlasMacroFocus = 'overview',
) => {
  const lines = [`【地图宏观分析｜${summary.label}】面积约 ${summary.area} ${summary.areaUnit}；${summary.cellCount} 个陆地 cell。原始格点/百分比数组已在浏览器本地统计，下面只给压缩结果。`]
  const include = (name: MapAtlasMacroFocus) => focus === 'overview' || focus === name

  if (include('climate')) {
    const rainDir = summary.climate.precipitationDirection
    const tempDir = summary.climate.temperatureDirection
    lines.push(
      `气候：年降水 ${statsText(summary.climate.precipitationMm, ' mm')}${rainDir?.high ? `；${rainDir.high}较湿、${rainDir.low}较干` : ''}。年均温 ${statsText(summary.climate.temperatureC, '°C')}${tempDir?.high ? `；${tempDir.high}较暖、${tempDir.low}较冷` : ''}。`,
      summary.climate.inhabitedPrecipitationMm != null || summary.climate.inhabitedTemperatureC != null
        ? `聚居地气候：人口加权年降水约 ${summary.climate.inhabitedPrecipitationMm ?? '—'} mm，年均温约 ${summary.climate.inhabitedTemperatureC ?? '—'}°C。`
        : '',
    )
  }

  if (include('terrain')) {
    const elevationDir = summary.terrain.elevationDirection
    lines.push(
      `地形：海拔 ${statsText(summary.terrain.elevationM, ' m')}${elevationDir?.high ? `；${elevationDir.high}较高、${elevationDir.low}较低` : ''}${summary.terrain.roughnessM != null ? `；平均相邻起伏约 ${summary.terrain.roughnessM} m` : ''}。`,
      `生态：按面积 ${sharesText(summary.terrain.biomesByArea)}；按人口 ${sharesText(summary.terrain.biomesByPeople)}${summary.terrain.meanHabitability != null ? `；面积加权宜居度约 ${summary.terrain.meanHabitability}` : ''}。`,
      `地表联系：海岸格面积约 ${pct(summary.terrain.coastAreaShare)}，河道格面积约 ${pct(summary.terrain.riverAreaShare)}。`,
    )
  }

  if (include('population')) {
    const cities = summary.population.topCities.map((city) =>
      `${city.name} ${city.people}${city.capital ? '[首都]' : ''}${city.port ? '[港口]' : ''}`
    ).join('、')
    lines.push(
      `人口：约 ${summary.population.total}；农村 ${summary.population.rural}、城市 ${summary.population.urban}，城市化 ${pct(summary.population.urbanShare)}，密度约 ${summary.population.density}/${summary.areaUnit}。`,
      `聚居格局：海岸人口约 ${pct(summary.population.coastalShare)}，河道格人口约 ${pct(summary.population.riverShare)}，港口城市约占城市人口 ${pct(summary.population.portUrbanShare)}；${summary.population.direction?.high ? `${summary.population.direction.high}人口更集中` : '无明显方向数据'}。`,
      cities ? `主要城市：${cities}；前三城合计 ${pct(summary.population.top3Share)}${summary.population.primacyRatio != null ? `；最大城/第二城≈${summary.population.primacyRatio}` : ''}。` : '',
    )
  }

  if (include('society')) {
    lines.push(
      summary.society.cultures.length ? `文化：${sharesText(summary.society.cultures)}；多样性指数 ${summary.society.cultureDiversity}；${hierarchyText(summary.society.cultureHierarchy)}。` : '',
      summary.society.religions.length ? `宗教：${sharesText(summary.society.religions)}；多样性指数 ${summary.society.religionDiversity}；${hierarchyText(summary.society.religionHierarchy)}。` : '',
      summary.society.meanDevelopment != null || summary.society.meanProsperity != null
        ? `社会指标：人口加权发展度 ${summary.society.meanDevelopment ?? '—'}，繁荣度 ${summary.society.meanProsperity ?? '—'}。`
        : '',
      summary.society.settlementRainBiasMm != null || summary.society.settlementTemperatureBiasC != null
        ? `聚居偏好：人口所在地相对国土面积平均，降水差 ${summary.society.settlementRainBiasMm != null ? `${summary.society.settlementRainBiasMm >= 0 ? '+' : ''}${summary.society.settlementRainBiasMm} mm` : '—'}，气温差 ${summary.society.settlementTemperatureBiasC != null ? `${summary.society.settlementTemperatureBiasC >= 0 ? '+' : ''}${summary.society.settlementTemperatureBiasC}°C` : '—'}。`
        : '',
    )
  }

  if (include('politics')) {
    const forms = summary.politics.forms.map((row) => `${row.name}×${row.count}`).join('、')
    const relations = summary.politics.diplomacy.map((row) => `${row.name}×${row.count}`).join('、')
    const hostile = summary.politics.hostilePairs.map((row) => `${row.left}–${row.right}(${row.relation})`).join('、')
    lines.push(
      `政治：${summary.politics.stateNames.length} 个国家${forms ? `；政体 ${forms}` : ''}；现役总兵力约 ${summary.politics.troops}。`,
      relations ? `范围内外交关系：${relations}。` : '',
      hostile ? `紧张关系：${hostile}。` : '',
      summary.politics.activeWars.length ? `进行中的战争：${summary.politics.activeWars.join('、')}。` : '',
      `领土/陆块：按陆地 cell 邻接分为 ${summary.politics.connectedComponents} 块，最大连续块占 ${pct(summary.politics.largestComponentShare)}。`,
    )
    if (summary.politics.stateDetail) {
      const detail = summary.politics.stateDetail
      lines.push(
        detail.neighbors.length ? `邻国：${detail.neighbors.map((row) => `${row.name}(${row.relation})`).join('、')}。` : '',
        `边界结构：外部陆地邻接 ${detail.borderAdjacencyEdges} 条 cell 边${detail.borderCultureMismatchShare != null ? `；跨文化约 ${pct(detail.borderCultureMismatchShare)}` : ''}${detail.borderReligionMismatchShare != null ? `；跨宗教约 ${pct(detail.borderReligionMismatchShare)}` : ''}${detail.borderMeanElevationM != null ? `；边界侧平均海拔约 ${detail.borderMeanElevationM} m` : ''}。这是拓扑邻接指标，不冒充真实边界公里数。`,
        `财政：国库 ${detail.treasury}，最近征收 ${detail.collected}，官员截留 ${detail.pocketed}${detail.corruption != null ? `，预算腐败 ${detail.corruption}%` : ''}${detail.salesTax != null ? `，销售税 ${pct(detail.salesTax)}` : ''}${detail.pollTax != null ? `，人头税 ${pct(detail.pollTax)}` : ''}。`,
      )
    }
  }

  if (include('economy')) {
    const price = summary.economy.highPriceSignals
      .filter((row) => row.ratio >= 1.2)
      .slice(0, 5)
      .map((row) => `${row.market}/${row.good}×${row.ratio}`)
      .join('、')
    lines.push(
      `经济：市场 ${summary.economy.markets}；城市总产值 ${summary.economy.grossBurgProduct}；城市生产价值构成 ${sharesText(summary.economy.production)}；资源面积构成 ${sharesText(summary.economy.resourcesByArea)}。`,
      price ? `市场价格压力（当前价/基准价）：${price}；近零库存商品-市场对 ${summary.economy.nearEmptyMarketGoods}。不同商品原始库存单位不互相比。` : '',
      summary.economy.ruralEarned || summary.economy.ruralSpent
        ? `农村市场上一轮：收入 ${summary.economy.ruralEarned}，支出 ${summary.economy.ruralSpent}，市场中心利润 ${summary.economy.ruralMarketMargin}。`
        : '',
    )
    if (summary.economy.oneStateTrade) {
      const trade = summary.economy.oneStateTrade
      lines.push(
        `跨境贸易（按商品基准价值）：进口 ${trade.importsBaseValue}，出口 ${trade.exportsBaseValue}，差额 ${trade.balanceBaseValue}；主要进口 ${sharesText(trade.importGoods)}；主要出口 ${sharesText(trade.exportGoods)}。`,
        trade.partners.length ? `主要贸易伙伴：${trade.partners.map((row) => `${row.name} ${row.value}`).join('、')}；该范围相关交易税 ${trade.tax}、关税 ${trade.tariff}、运输费 ${trade.carriage}。` : '',
      )
    } else if (summary.economy.interstateBaseValue > 0) {
      lines.push(`范围内部跨国交易基准价值约 ${summary.economy.interstateBaseValue}。`)
    }
  }

  if (include('transport')) {
    const groups = summary.transport.routeGroups.map((row) => `${row.name}×${row.count}`).join('、')
    const hubs = summary.transport.hubs.map((row) => `${row.name}×${row.routes}`).join('、')
    const rivers = summary.transport.majorRivers.map((row) => `${row.name}(流量 ${row.discharge} m³/s)`).join('、')
    const basins = summary.transport.basins.map((row) => `${row.name}(${row.rivers} 河，汇总流量 ${row.discharge})`).join('、')
    lines.push(
      `交通：港口 ${summary.transport.ports}；路线 ${summary.transport.routeCount} 条，总长约 ${summary.transport.routeLength} ${summary.distanceUnit}，路线密度 ${summary.transport.routeDensity} ${summary.distanceUnit}/${summary.areaUnit}${groups ? `；类型 ${groups}` : ''}。`,
      hubs ? `路线枢纽（按经过该城市 cell 的路线数）：${hubs}。` : '',
      `水系：河流 ${summary.transport.riverCount} 条，总长约 ${summary.transport.riverLength} ${summary.distanceUnit}，河网密度 ${summary.transport.riverDensity} ${summary.distanceUnit}/${summary.areaUnit}；按 Azgaar 可航判据(≥100 m³/s)计 ${summary.transport.navigableRivers} 条${rivers ? `；主要河流 ${rivers}` : ''}。`,
      basins ? `主要流域：${basins}。` : '',
    )
  }

  if (include('story')) {
    const types = summary.story.eventTypes.map((row) => `${row.name}×${row.count}`).join('、')
    const journeyModes = summary.story.journeyModes.map((row) => `${row.name}×${row.count}`).join('、')
    const journeyTypes = summary.story.journeyTypes.map((row) => `${row.name}×${row.count}`).join('、')
    const longest = summary.story.longestJourneys
      .slice(0, 4)
      .map((row) => `${row.name}(${row.distance} ${summary.distanceUnit} / ${row.calendarDays} 天${row.modes.length ? ` / ${row.modes.join('+')}` : ''})`)
      .join('、')
    lines.push(
      `故事结构：Marker ${summary.story.markers}、Zone ${summary.story.zones}、Journey ${summary.story.journeys}、Event ${summary.story.events}${types ? `；事件类型 ${types}` : ''}。`,
      summary.story.journeys
        ? `旅程统计：类型 ${journeyTypes || '未标注'}；交通段 ${journeyModes || '未标注'}；中位路程 ${summary.story.journeyMedianDistance ?? '—'} ${summary.distanceUnit}，中位日历耗时 ${summary.story.journeyMedianCalendarDays ?? '—'} 天；离路段 ${summary.story.offRoadSegments}、显式时长覆盖段 ${summary.story.explicitDurationSegments}、隐藏备选段 ${summary.story.hiddenSegments}（已排除在总耗时之外）。`
        : '',
      longest ? `耗时较长的现有 Journey：${longest}。` : '',
      summary.story.ongoingEvents.length ? `仍在进行：${summary.story.ongoingEvents.join('、')}。` : '',
      summary.story.tags.length ? `常见标签：${summary.story.tags.map((row) => `${row.name}×${row.count}`).join('、')}。` : '',
    )
  }

  if (include('setting')) {
    const setting = summary.setting
    lines.push(
      setting.latitude || setting.longitude
        ? `世界坐标：${setting.latitude ? `纬度 ${setting.latitude.south}°～${setting.latitude.north}°` : ''}${setting.latitude && setting.longitude ? '；' : ''}${setting.longitude ? `经度 ${setting.longitude.west}°～${setting.longitude.east}°` : ''}。`
        : '',
      setting.calendar ? `纪年：${setting.calendar.year} ${setting.calendar.era || setting.calendar.eraShort}。` : '',
      setting.climateAnchors
        ? `气候生成锚点：赤道 ${setting.climateAnchors.equatorC ?? '—'}°C，北极 ${setting.climateAnchors.northPoleC ?? '—'}°C，南极 ${setting.climateAnchors.southPoleC ?? '—'}°C，全局降水系数 ${setting.climateAnchors.precipitation ?? '—'}${setting.climateAnchors.winds.length ? `；六纬度带盛行风角 ${setting.climateAnchors.winds.join('°、')}°` : ''}。`
        : '',
      setting.eras.length ? `发展时代：${setting.eras.map((row) => `${row.name}@${row.level}`).join('、')}。` : '',
      setting.transports.length ? `交通速度模板：${setting.transports.map((row) => `${row.name}[${row.domain}] ${row.speed} km/h${row.hoursPerDay ? `×${row.hoursPerDay}h/日` : ''}`).join('、')}。` : '',
      setting.militaryUnits.length ? `军事单位模板：${setting.militaryUnits.slice(0, 12).map((row) => `${row.name}[${row.type}] 编制${row.crew}/攻${row.attack}/防${row.defense}/速${row.speed}/射程${row.range}/士气${row.morale}`).join('；')}。` : '',
    )
  }

  return lines.filter((line) => line.trim()).join('\n')
}

export const analyzeMapAtlasScope = (
  data: Row,
  label: string,
  cells: Row[],
  focus: MapAtlasMacroFocus = 'overview',
) => {
  const summary = compute(data, label, cells)
  return summary ? formatMapAtlasMacro(summary, focus) : ''
}

const stateCellsWithin = (cells: Row[], stateId: number) =>
  cells.filter((cell) => Number(cell.state) === stateId && Number(cell.h) >= 20)

export const rankMapAtlasStates = (
  data: Row,
  scopeCells: Row[],
  focus: MapAtlasMacroFocus = 'overview',
): string => {
  const stateIds = [...new Set(scopeCells.map((cell) => Number(cell.state)).filter((id) => id > 0))].slice(0, 80)
  const rows: MapAtlasStateRanking[] = stateIds.map((stateId) => {
    const summary = compute(data, nameById(data, 'states', stateId, `#${stateId}`), stateCellsWithin(scopeCells, stateId))
    return {
      id: stateId,
      name: nameById(data, 'states', stateId, `#${stateId}`),
      rainMedian: summary?.climate.precipitationMm?.median ?? null,
      temperatureMedian: summary?.climate.temperatureC?.median ?? null,
      population: summary?.population.total ?? 0,
      density: summary?.population.density ?? 0,
      urbanShare: summary?.population.urbanShare ?? 0,
      development: summary?.society.meanDevelopment ?? null,
      prosperity: summary?.society.meanProsperity ?? null,
      troops: summary?.politics.troops ?? 0,
      treasury: summary?.politics.stateDetail?.treasury ?? null,
      tradeBalance: summary?.economy.oneStateTrade?.balanceBaseValue ?? null,
      routeDensity: summary?.transport.routeDensity ?? 0,
      ports: summary?.transport.ports ?? 0,
      events: summary?.story.events ?? 0,
    }
  })
  if (rows.length < 2) return '这个范围不足两个国家，无法形成国家间排名。'

  const rank = (
    getter: (row: MapAtlasStateRanking) => number | null,
    high: string,
    low: string,
    format: (value: number) => string = (value) => String(round(value, 1)),
  ) => {
    const ranked = rows
      .map((row) => ({ row, value: getter(row) }))
      .filter((item): item is { row: MapAtlasStateRanking; value: number } => item.value != null && Number.isFinite(item.value))
      .sort((left, right) => right.value - left.value)
    if (ranked.length < 2) return ''
    const show = (items: typeof ranked) => items.slice(0, 3).map(({ row, value }) => `${row.name} ${format(value)}`).join('、')
    return `${high}：${show(ranked)}；${low}：${show([...ranked].reverse())}。`
  }

  const lines = [`【范围内国家本地排名｜${rows.length} 国】原始 cell/市场/交易表没有进入模型上下文。`]
  const include = (name: MapAtlasMacroFocus) => focus === 'overview' || focus === name
  if (include('climate')) {
    lines.push(rank((row) => row.rainMedian, '较湿', '较干', (value) => `${value} mm`))
    lines.push(rank((row) => row.temperatureMedian, '较暖', '较冷', (value) => `${value}°C`))
  }
  if (include('population')) {
    lines.push(rank((row) => row.population, '人口较多', '人口较少', (value) => String(round(value, 0))))
    lines.push(rank((row) => row.density, '人口较密', '人口较疏'))
    lines.push(rank((row) => row.urbanShare, '城市化较高', '城市化较低', pct))
  }
  if (include('society')) {
    lines.push(rank((row) => row.development, '发展度较高', '发展度较低'))
    lines.push(rank((row) => row.prosperity, '繁荣度较高', '繁荣度较低'))
  }
  if (include('politics')) {
    lines.push(rank((row) => row.troops, '现役兵力较多', '现役兵力较少', (value) => String(round(value, 0))))
    lines.push(rank((row) => row.treasury, '国库较高', '国库较低'))
  }
  if (include('economy')) lines.push(rank((row) => row.tradeBalance, '贸易差额较高', '贸易差额较低'))
  if (include('transport')) {
    lines.push(rank((row) => row.routeDensity, '路线密度较高', '路线密度较低'))
    lines.push(rank((row) => row.ports, '港口较多', '港口较少', (value) => String(round(value, 0))))
  }
  if (include('story')) lines.push(rank((row) => row.events, '地图事件较多', '地图事件较少', (value) => String(round(value, 0))))
  return lines.filter((line) => line.trim()).join('\n')
}

export const compareMapAtlasBurgs = (
  data: Row,
  burgInputs: MapAtlasBurgInput[],
  focus: MapAtlasMacroFocus = 'overview',
) => {
  const cells = new Map(cellsOf(data).map((cell) => [Number(cell.i), cell]))
  const grid = new Map(gridCellsOf(data).map((cell) => [Number(cell.i), cell]))
  const scale = distanceScale(data)
  const unit = distanceUnit(data)
  const routes = rowsOf(data, 'routes')

  const rows = burgInputs.slice(0, 8).map((input) => {
    const cell = cells.get(Number(input.row.cell))
    const gridCell = cell ? grid.get(Number(cell.g)) : undefined
    const routeCount = cell
      ? routes.filter((route) => asArray<unknown[]>(route.points).some((point) => Number(point?.[2]) === Number(cell.i))).length
      : 0
    return {
      name: input.name,
      state: nameById(data, 'states', input.row.state ?? cell?.state),
      people: actualBurgPeople(data, input.row),
      rain: numberValue(gridCell?.prec) != null ? (numberValue(gridCell?.prec) ?? 0) * 100 : null,
      temp: numberValue(gridCell?.temp),
      elevation: cell ? heightMeters(data, Number(cell.h ?? 20)) : null,
      biome: cell ? nameById(data, 'biomes', cell.biome, `biome-${cell.biome}`) : '',
      capital: Boolean(input.row.capital),
      port: Boolean(input.row.port),
      routes: routeCount,
      x: numberValue(input.row.x),
      y: numberValue(input.row.y),
    }
  })

  if (!rows.length) return ''

  const include = (name: MapAtlasMacroFocus) => focus === 'overview' || focus === name
  const lines = ['【多城市一次本地比较】']
  for (const row of rows) {
    const parts = [row.state ? `国家=${row.state}` : '']
    if (include('population')) parts.push(`人口≈${round(row.people, 0)}`)
    if (include('climate') || include('terrain')) {
      if (row.rain != null) parts.push(`年降水≈${round(row.rain, 0)}mm`)
      if (row.temp != null) parts.push(`年均温≈${round(row.temp, 1)}°C`)
      if (row.elevation != null) parts.push(`海拔≈${round(row.elevation, 0)}m`)
      if (row.biome) parts.push(`biome=${row.biome}`)
    }
    if (include('transport')) parts.push(`路线经过数=${row.routes}`)
    if (row.capital) parts.push('首都')
    if (row.port) parts.push('港口')
    lines.push(`${row.name}：${parts.filter(Boolean).join('；')}`)
  }

  if (include('climate') && rows.length > 1) {
    const rain = rows.filter((row) => row.rain != null).sort((a, b) => (b.rain ?? 0) - (a.rain ?? 0))
    const temp = rows.filter((row) => row.temp != null).sort((a, b) => (b.temp ?? 0) - (a.temp ?? 0))
    if (rain.length > 1) lines.push(`城市间：${rain[0].name}最湿，${rain[rain.length - 1].name}最干。`)
    if (temp.length > 1) lines.push(`城市间：${temp[0].name}最暖，${temp[temp.length - 1].name}最冷。`)
  }

  if (include('population') && rows.length > 1) {
    const population = [...rows].sort((a, b) => b.people - a.people)
    lines.push(`城市规模：${population[0].name}最大，${population[population.length - 1].name}最小。`)
  }

  if (include('transport') && rows.length > 1) {
    const hubs = [...rows].sort((a, b) => b.routes - a.routes)
    lines.push(`路线经过：${hubs[0].name}最多(${hubs[0].routes})，${hubs[hubs.length - 1].name}最少(${hubs[hubs.length - 1].routes})。`)
  }

  const distances: Array<{ left: string; right: string; value: number }> = []
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      const left = rows[i], right = rows[j]
      if (left.x == null || left.y == null || right.x == null || right.y == null) continue
      distances.push({
        left: left.name,
        right: right.name,
        value: Math.hypot(right.x - left.x, right.y - left.y) * scale,
      })
    }
  }
  if ((include('transport') || focus === 'overview') && distances.length) {
    const nearest = [...distances].sort((a, b) => a.value - b.value)[0]
    const farthest = [...distances].sort((a, b) => b.value - a.value)[0]
    lines.push(`直线距离：最近 ${nearest.left}–${nearest.right}≈${round(nearest.value, 1)} ${unit}；最远 ${farthest.left}–${farthest.right}≈${round(farthest.value, 1)} ${unit}。这是直线距离，不冒充道路行程。`)
  }

  return lines.join('\n')
}
