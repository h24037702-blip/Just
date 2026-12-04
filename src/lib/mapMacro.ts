import type { MapEntity, MapScope, MapSnapshot } from './mapLab.ts'

type Row = Record<string, unknown>

type PackCell = {
  i?: number
  p?: [number, number]
  c?: number[]
  g?: number
  h?: number
  area?: number
  f?: number
  t?: number
  harbor?: number
  fl?: number
  r?: number
  biome?: number
  pop?: number
  culture?: number
  burg?: number
  state?: number
  religion?: number
  province?: number
  good?: number
  market?: number
  development?: number
  prosperity?: number
}

type GridCell = {
  i?: number
  temp?: number
  prec?: number
  h?: number
}

export type MapMacroFocus =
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

export type WeightedStats = {
  mean: number
  p10: number
  median: number
  p90: number
  min: number
  max: number
}

export type NamedShare = {
  id: number
  name: string
  share: number
  value: number
}

export type DirectionalSignal = {
  high?: string
  low?: string
  spread?: number
}

export type MapMacroSummary = {
  scopeLabel: string
  cellCount: number
  area: number
  areaUnit: string
  distanceUnit: string
  climate?: {
    precipitationMm?: WeightedStats
    temperatureC?: WeightedStats
    precipitationDirection?: DirectionalSignal
    temperatureDirection?: DirectionalSignal
    inhabitedPrecipitationMm?: number
    inhabitedTemperatureC?: number
  }
  terrain?: {
    elevationM?: WeightedStats
    elevationDirection?: DirectionalSignal
    roughnessM?: number
    coastAreaShare?: number
    riverAreaShare?: number
    biomes: NamedShare[]
    meanHabitability?: number
  }
  population?: {
    total: number
    rural: number
    urban: number
    urbanShare: number
    density: number
    topCities: Array<{ id: number; name: string; people: number; share: number }>
    top3Share: number
  }
  society?: {
    cultures: NamedShare[]
    religions: NamedShare[]
    cultureDiversity?: number
    religionDiversity?: number
    meanDevelopment?: number
    meanProsperity?: number
    populationDirection?: DirectionalSignal
    settlementClimateBias?: {
      precipitationMm?: number
      temperatureC?: number
    }
  }
  politics?: {
    states: string[]
    forms: Array<{ name: string; count: number }>
    activeWars: string[]
    alliances: number
    vassalages: number
    militaryTroops: number
    neighbors?: Array<{ name: string; relation: string }>
    territorialContinuity?: {
      components: number
      largestAreaShare: number
    }
    boundaryStructure?: {
      adjacencyEdges: number
      cultureMismatchShare?: number
      religionMismatchShare?: number
      meanElevationM?: number
    }
    finance?: {
      treasury: number
      collected: number
      pocketed: number
      corruption?: number
      salesTax?: number
      pollTax?: number
      marketFee?: number
    }
  }
  economy?: {
    markets: number
    grossBurgProduct: number
    resources: NamedShare[]
    production: NamedShare[]
    crossBorderTradeValue: number
    importsValue: number
    exportsValue: number
    tradeBalance: number
    tradePartners: Array<{ name: string; value: number }>
  }
  transport?: {
    ports: number
    routes: number
    routeLength: number
    routeGroups: Array<{ name: string; count: number }>
    rivers: number
    riverLength: number
    majorRivers: Array<{ name: string; discharge: number; length: number }>
    navigableRivers: number
    routeDensity: number
    riverDensity: number
  }
  story?: {
    markers: number
    zones: number
    journeys: number
    events: number
    ongoingEvents: string[]
    tags: Array<{ name: string; count: number }>
  }
  worldSettings?: {
    latitude?: { north: number; south: number; span: number }
    longitude?: { west: number; east: number; span: number }
    calendar?: { year: number; era: string; eraShort: string }
    climateAnchors?: {
      equatorC?: number
      northPoleC?: number
      southPoleC?: number
      precipitation?: number
      winds: number[]
    }
    eras: Array<{ level: number; name: string }>
    transports: Array<{ name: string; domain: string; speed: number; hoursPerDay?: number }>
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

export type BurgBatchSummary = {
  rows: Array<{
    id: number
    name: string
    state: string
    people?: number
    precipitationMm?: number
    temperatureC?: number
    elevationM?: number
    biome?: string
    capital: boolean
    port: boolean
    x?: number
    y?: number
  }>
  straightDistances: Array<{ from: string; to: string; distance: number; unit: string }>
}

const objectValue = (value: unknown): Row | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Row : null

const arrayValue = <T = unknown>(value: unknown): T[] => Array.isArray(value) ? value as T[] : []

const numberValue = (value: unknown): number | undefined => {
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

const textValue = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : ''

const rowsOf = (snapshot: MapSnapshot, field: string) =>
  arrayValue(snapshot.data.pack?.[field]).map(objectValue).filter((row): row is Row => Boolean(row))

const rowById = (snapshot: MapSnapshot, field: string, id: number | string | undefined): Row | null => {
  if (id === undefined) return null
  return rowsOf(snapshot, field).find((row) => String(row.i ?? row.id) === String(id)) ?? null
}

const packCells = (snapshot: MapSnapshot) => arrayValue<PackCell>(snapshot.data.pack?.cells)
const gridCells = (snapshot: MapSnapshot) => arrayValue<GridCell>(snapshot.data.grid?.cells)

const settingsNumber = (snapshot: MapSnapshot, key: string, fallback: number) => {
  const settings = objectValue(snapshot.data.settings)
  return numberValue(settings?.[key]) ?? fallback
}

const round = (value: number, digits = 1) => {
  const power = 10 ** digits
  return Math.round(value * power) / power
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)

const heightToMeters = (height: number, exponent: number) => {
  if (height >= 20) return (height - 18) ** exponent
  if (height > 0) return ((height - 20) / height) * 50
  return -990
}

const weightedMean = (rows: Array<{ value: number; weight: number }>) => {
  const valid = rows.filter((row) => Number.isFinite(row.value) && Number.isFinite(row.weight) && row.weight > 0)
  const totalWeight = valid.reduce((total, row) => total + row.weight, 0)
  return totalWeight
    ? valid.reduce((total, row) => total + row.value * row.weight, 0) / totalWeight
    : Number.NaN
}

const weightedQuantile = (
  rows: Array<{ value: number; weight: number }>,
  quantile: number,
) => {
  const sorted = rows
    .filter((row) => Number.isFinite(row.value) && Number.isFinite(row.weight) && row.weight > 0)
    .sort((left, right) => left.value - right.value)
  if (!sorted.length) return Number.NaN
  const total = sorted.reduce((acc, row) => acc + row.weight, 0)
  const target = Math.max(0, Math.min(1, quantile)) * total
  let cursor = 0
  for (const row of sorted) {
    cursor += row.weight
    if (cursor >= target) return row.value
  }
  return sorted[sorted.length - 1].value
}

const stats = (rows: Array<{ value: number; weight: number }>): WeightedStats | undefined => {
  const valid = rows.filter((row) => Number.isFinite(row.value) && Number.isFinite(row.weight) && row.weight > 0)
  if (!valid.length) return undefined
  return {
    mean: round(weightedMean(valid), 1),
    p10: round(weightedQuantile(valid, 0.1), 1),
    median: round(weightedQuantile(valid, 0.5), 1),
    p90: round(weightedQuantile(valid, 0.9), 1),
    min: round(Math.min(...valid.map((row) => row.value)), 1),
    max: round(Math.max(...valid.map((row) => row.value)), 1),
  }
}

const directionLabel = (xBand: number, yBand: number) => {
  const vertical = ['北', '中', '南'][yBand] ?? '中'
  const horizontal = ['西', '中', '东'][xBand] ?? '中'
  if (vertical === '中' && horizontal === '中') return '中央'
  if (vertical === '中') return horizontal
  if (horizontal === '中') return vertical
  return vertical + horizontal
}

const directional = (
  cells: PackCell[],
  getter: (cell: PackCell) => number | undefined,
): DirectionalSignal | undefined => {
  const usable = cells.filter((cell) => Array.isArray(cell.p) && getter(cell) !== undefined)
  if (!usable.length) return undefined
  const xs = usable.map((cell) => Number(cell.p?.[0]))
  const ys = usable.map((cell) => Number(cell.p?.[1]))
  const minX = Math.min(...xs), maxX = Math.max(...xs)
  const minY = Math.min(...ys), maxY = Math.max(...ys)
  const width = Math.max(1e-9, maxX - minX)
  const height = Math.max(1e-9, maxY - minY)
  const buckets = new Map<string, Array<{ value: number; weight: number }>>()

  for (const cell of usable) {
    const x = Number(cell.p?.[0]), y = Number(cell.p?.[1])
    const xBand = Math.min(2, Math.floor(((x - minX) / width) * 3))
    const yBand = Math.min(2, Math.floor(((y - minY) / height) * 3))
    const label = directionLabel(xBand, yBand)
    const bucket = buckets.get(label) ?? []
    bucket.push({
      value: getter(cell)!,
      weight: Math.max(0.0001, Number(cell.area ?? 1)),
    })
    buckets.set(label, bucket)
  }

  const ranked = [...buckets.entries()]
    .map(([label, values]) => ({ label, value: weightedMean(values) }))
    .filter((item) => Number.isFinite(item.value))
    .sort((left, right) => left.value - right.value)
  if (!ranked.length) return undefined
  return {
    low: ranked[0].label,
    high: ranked[ranked.length - 1].label,
    spread: round(ranked[ranked.length - 1].value - ranked[0].value, 1),
  }
}

const cellsForScope = (snapshot: MapSnapshot, scope: MapScope) => {
  const land = packCells(snapshot).filter((cell) => Number(cell.h ?? 0) >= 20)
  if (scope.kind === 'world') return land
  if (scope.kind === 'state') return land.filter((cell) => Number(cell.state) === scope.id)
  if (scope.kind === 'feature') return land.filter((cell) => Number(cell.f) === scope.id)
  const burgIds = new Set(scope.ids)
  return land.filter((cell) => burgIds.has(Number(cell.burg)))
}

const scopeLabel = (snapshot: MapSnapshot, scope: MapScope) => {
  if (scope.kind === 'world') return snapshot.name
  if (scope.kind === 'state') {
    const row = rowById(snapshot, 'states', scope.id)
    return textValue(row?.fullName) || textValue(row?.name) || `国家 #${scope.id}`
  }
  if (scope.kind === 'feature') {
    const row = rowById(snapshot, 'features', scope.id)
    return textValue(row?.name) || `大陆/地貌 #${scope.id}`
  }
  return scope.ids
    .map((id) => textValue(rowById(snapshot, 'burgs', id)?.name))
    .filter(Boolean)
    .join('、') || '所选城市'
}

const cellPeople = (snapshot: MapSnapshot, cell: PackCell) => {
  const rate = settingsNumber(snapshot, 'populationRate', 1)
  const urbanization = settingsNumber(snapshot, 'urbanization', 1)
  const rural = Math.max(0, Number(cell.pop ?? 0)) * rate
  const burg = Number(cell.burg ?? 0) ? rowById(snapshot, 'burgs', Number(cell.burg)) : null
  const urban = Math.max(0, numberValue(burg?.population) ?? 0) * rate * urbanization
  return { rural, urban, total: rural + urban }
}

const namedShares = (
  totals: Map<number, number>,
  rows: Row[],
  max = 5,
): NamedShare[] => {
  const total = sum([...totals.values()])
  if (!total) return []
  return [...totals.entries()]
    .filter(([id, value]) => id > 0 && value > 0)
    .sort((left, right) => right[1] - left[1])
    .slice(0, max)
    .map(([id, value]) => ({
      id,
      name: textValue(rows.find((row) => Number(row.i) === id)?.name) || `#${id}`,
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

const territorialContinuity = (
  cells: PackCell[],
): { components: number; largestAreaShare: number } => {
  if (!cells.length) return { components: 0, largestAreaShare: 0 }
  const byId = new Map(cells.map((cell) => [Number(cell.i), cell]))
  const unseen = new Set(byId.keys())
  const componentAreas: number[] = []

  while (unseen.size) {
    const first = unseen.values().next().value as number
    const queue = [first]
    unseen.delete(first)
    let area = 0
    while (queue.length) {
      const id = queue.pop()!
      const cell = byId.get(id)
      if (!cell) continue
      area += Math.max(0.0001, Number(cell.area ?? 1))
      for (const neighbor of arrayValue<number>(cell.c)) {
        if (!unseen.has(neighbor) || !byId.has(neighbor)) continue
        unseen.delete(neighbor)
        queue.push(neighbor)
      }
    }
    componentAreas.push(area)
  }

  const total = sum(componentAreas)
  return {
    components: componentAreas.length,
    largestAreaShare: total ? round(Math.max(...componentAreas) / total, 4) : 0,
  }
}

const boundaryStructure = (
  snapshot: MapSnapshot,
  cells: PackCell[],
  scope: MapScope,
) => {
  if (scope.kind !== 'state') return undefined
  const allCells = new Map(packCells(snapshot).map((cell) => [Number(cell.i), cell]))
  const exponent = settingsNumber(snapshot, 'heightExponent', 1.8)
  let adjacencyEdges = 0
  let cultureCompared = 0
  let cultureMismatch = 0
  let religionCompared = 0
  let religionMismatch = 0
  const elevations: number[] = []

  for (const cell of cells) {
    for (const neighborId of arrayValue<number>(cell.c)) {
      const neighbor = allCells.get(neighborId)
      if (!neighbor || Number(neighbor.h ?? 0) < 20 || Number(neighbor.state ?? 0) === scope.id) continue
      adjacencyEdges++
      const leftCulture = Number(cell.culture ?? 0)
      const rightCulture = Number(neighbor.culture ?? 0)
      if (leftCulture > 0 && rightCulture > 0) {
        cultureCompared++
        if (leftCulture !== rightCulture) cultureMismatch++
      }
      const leftReligion = Number(cell.religion ?? 0)
      const rightReligion = Number(neighbor.religion ?? 0)
      if (leftReligion > 0 && rightReligion > 0) {
        religionCompared++
        if (leftReligion !== rightReligion) religionMismatch++
      }
      elevations.push(heightToMeters(Number(cell.h ?? 20), exponent))
    }
  }

  return {
    adjacencyEdges,
    cultureMismatchShare: cultureCompared ? round(cultureMismatch / cultureCompared, 4) : undefined,
    religionMismatchShare: religionCompared ? round(religionMismatch / religionCompared, 4) : undefined,
    meanElevationM: elevations.length ? round(sum(elevations) / elevations.length, 0) : undefined,
  }
}

const scopeEntitySets = (snapshot: MapSnapshot, cells: PackCell[]) => {
  const cellIds = new Set(cells.map((cell) => Number(cell.i)))
  const stateIds = new Set(cells.map((cell) => Number(cell.state ?? 0)).filter((id) => id > 0))
  const burgs = rowsOf(snapshot, 'burgs').filter((burg) => cellIds.has(Number(burg.cell)))
  const burgIds = new Set(burgs.map((burg) => Number(burg.i)).filter((id) => id > 0))
  return { cellIds, stateIds, burgs, burgIds }
}

const topTags = (rows: Row[], max = 6) => {
  const counts = new Map<string, number>()
  for (const row of rows) {
    for (const rawTag of arrayValue(row.tags)) {
      const tag = textValue(rawTag)
      if (tag) counts.set(tag, (counts.get(tag) ?? 0) + 1)
    }
  }
  return [...counts.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, max)
    .map(([name, count]) => ({ name, count }))
}

const relationEventTouches = (event: Row, stateIds: Set<number>) => {
  const ids = [
    ...arrayValue<number>(event.attackers),
    ...arrayValue<number>(event.defenders),
    ...arrayValue<number>(event.states),
    numberValue(event.suzerain) ?? 0,
    numberValue(event.vassal) ?? 0,
  ].filter((id) => id > 0)
  return ids.some((id) => stateIds.has(id))
}

const sumMilitary = (states: Row[]) =>
  states.reduce((total, state) =>
    total + arrayValue<Row>(state.military).reduce((acc, regiment) => acc + Math.max(0, numberValue(regiment.t) ?? 0), 0),
  0)

const routeLengthOf = (route: Row) => {
  const stored = numberValue(route.length)
  if (stored !== undefined) return stored
  const points = arrayValue<unknown[]>(route.points)
  let length = 0
  for (let index = 1; index < points.length; index++) {
    const previous = points[index - 1]
    const current = points[index]
    const x0 = numberValue(previous?.[0]), y0 = numberValue(previous?.[1])
    const x1 = numberValue(current?.[0]), y1 = numberValue(current?.[1])
    if ([x0, y0, x1, y1].every((value) => value !== undefined)) {
      length += Math.hypot(x1! - x0!, y1! - y0!)
    }
  }
  return length
}

const routeTouches = (route: Row, cellIds: Set<number>) => {
  const direct = arrayValue<number>(route.cells)
  if (direct.some((cell) => cellIds.has(Number(cell)))) return true
  return arrayValue<unknown[]>(route.points).some((point) => cellIds.has(Number(point?.[2])))
}

const riverTouches = (river: Row, cellIds: Set<number>) =>
  arrayValue<number>(river.cells).some((cell) => cell >= 0 && cellIds.has(Number(cell)))

const readWorldSettings = (snapshot: MapSnapshot): NonNullable<MapMacroSummary['worldSettings']> => {
  const settings = objectValue(snapshot.data.settings)
  const options = objectValue(settings?.options)
  const map = objectValue(options?.map)
  const geography = objectValue(map?.geography)
  const coordinates = objectValue(geography?.coordinates) ?? objectValue(snapshot.data.mapCoordinates)
  const climate = objectValue(map?.climate)
  const temperature = objectValue(climate?.temperature)
  const lore = objectValue(map?.lore)
  const calendar = objectValue(lore?.calendar)

  const latN = numberValue(coordinates?.latN)
  const latS = numberValue(coordinates?.latS)
  const latT = numberValue(coordinates?.latT)
  const lonW = numberValue(coordinates?.lonW)
  const lonE = numberValue(coordinates?.lonE)
  const lonT = numberValue(coordinates?.lonT)

  const transports = arrayValue<Row>(map?.transports)
    .map((row) => ({
      name: textValue(row.name),
      domain: textValue(row.domain),
      speed: numberValue(row.speed) ?? 0,
      hoursPerDay: numberValue(row.hoursPerDay),
    }))
    .filter((row) => row.name)

  const military = objectValue(map?.military)
  const militaryUnits = arrayValue<Row>(military?.units)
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
    .filter((row) => row.name)

  const eras = arrayValue<Row>(map?.eras)
    .map((row) => ({ level: numberValue(row.level) ?? 0, name: textValue(row.name) }))
    .filter((row) => row.level > 0 && row.name)
    .sort((left, right) => left.level - right.level)

  return {
    ...(latN !== undefined || latS !== undefined
      ? {
          latitude: {
            north: latN ?? 0,
            south: latS ?? 0,
            span: latT ?? (latN !== undefined && latS !== undefined ? Math.abs(latN - latS) : 0),
          },
        }
      : {}),
    ...(lonW !== undefined || lonE !== undefined
      ? {
          longitude: {
            west: lonW ?? 0,
            east: lonE ?? 0,
            span: lonT ?? (lonW !== undefined && lonE !== undefined ? Math.abs(lonE - lonW) : 0),
          },
        }
      : {}),
    ...(calendar
      ? {
          calendar: {
            year: numberValue(calendar.year) ?? 0,
            era: textValue(calendar.era),
            eraShort: textValue(calendar.eraShort),
          },
        }
      : {}),
    ...(climate
      ? {
          climateAnchors: {
            equatorC: numberValue(temperature?.equator),
            northPoleC: numberValue(temperature?.northPole),
            southPoleC: numberValue(temperature?.southPole),
            precipitation: numberValue(climate.precipitation),
            winds: arrayValue<number>(climate.winds).filter(Number.isFinite),
          },
        }
      : {}),
    eras,
    transports,
    militaryUnits,
  }
}

const storyRowsInScope = (
  snapshot: MapSnapshot,
  cellIds: Set<number>,
  stateIds: Set<number>,
) => {
  const markers = rowsOf(snapshot, 'markers').filter((row) => cellIds.has(Number(row.cell)))
  const zones = rowsOf(snapshot, 'zones').filter((row) =>
    arrayValue<number>(row.cells).some((cell) => cellIds.has(Number(cell))),
  )
  const journeys = rowsOf(snapshot, 'journeys').filter((journey) =>
    arrayValue<Row>(journey.segments).some((segment) =>
      arrayValue<unknown[]>(segment.points).some((point) => cellIds.has(Number(point?.[2]))),
    ),
  )
  const events = rowsOf(snapshot, 'events').filter((event) => {
    if (relationEventTouches(event, stateIds)) return true
    const cell = numberValue(event.cell)
    return cell !== undefined && cellIds.has(cell)
  })
  return { markers, zones, journeys, events }
}

export const summarizeMapMacro = (
  snapshot: MapSnapshot,
  scope: MapScope,
): MapMacroSummary | null => {
  if (snapshot.exportMode !== 'full') return null
  const cells = cellsForScope(snapshot, scope)
  if (!cells.length) return null

  const grid = new Map(gridCells(snapshot).map((cell) => [Number(cell.i), cell]))
  const exponent = settingsNumber(snapshot, 'heightExponent', 1.8)
  const distanceScale = settingsNumber(snapshot, 'distanceScale', 1)
  const distanceUnit = textValue(objectValue(snapshot.data.settings)?.distanceUnit) || 'map units'
  const configuredAreaUnit = textValue(objectValue(snapshot.data.settings)?.areaUnit)
  const areaUnit = !configuredAreaUnit || configuredAreaUnit === 'square'
    ? (distanceUnit === 'map units' ? 'map units²' : `${distanceUnit}²`)
    : configuredAreaUnit
  const area = cells.reduce((total, cell) => total + Math.max(0, Number(cell.area ?? 0)) * distanceScale ** 2, 0)
  const { cellIds, stateIds, burgs, burgIds } = scopeEntitySets(snapshot, cells)

  const precipRows: Array<{ value: number; weight: number }> = []
  const tempRows: Array<{ value: number; weight: number }> = []
  const elevationRows: Array<{ value: number; weight: number }> = []
  const inhabitedPrecip: Array<{ value: number; weight: number }> = []
  const inhabitedTemp: Array<{ value: number; weight: number }> = []
  const cultureTotals = new Map<number, number>()
  const religionTotals = new Map<number, number>()
  const biomeAreas = new Map<number, number>()
  const resourceAreas = new Map<number, number>()
  const developmentRows: Array<{ value: number; weight: number }> = []
  const prosperityRows: Array<{ value: number; weight: number }> = []
  let rural = 0
  let urban = 0
  let coastArea = 0
  let riverArea = 0
  let habitabilityArea = 0
  let habitabilityWeighted = 0

  const biomes = rowsOf(snapshot, 'biomes')
  for (const cell of cells) {
    const weight = Math.max(0.0001, Number(cell.area ?? 1))
    const source = grid.get(Number(cell.g))
    const prec = numberValue(source?.prec)
    const temp = numberValue(source?.temp)
    const elevation = heightToMeters(Number(cell.h ?? 20), exponent)
    if (prec !== undefined) precipRows.push({ value: prec * 100, weight })
    if (temp !== undefined) tempRows.push({ value: temp, weight })
    elevationRows.push({ value: elevation, weight })

    const people = cellPeople(snapshot, cell)
    rural += people.rural
    urban += people.urban
    if (prec !== undefined && people.total > 0) inhabitedPrecip.push({ value: prec * 100, weight: people.total })
    if (temp !== undefined && people.total > 0) inhabitedTemp.push({ value: temp, weight: people.total })

    const culture = Number(cell.culture ?? 0)
    if (culture > 0) cultureTotals.set(culture, (cultureTotals.get(culture) ?? 0) + people.rural)
    const burg = Number(cell.burg ?? 0) ? rowById(snapshot, 'burgs', Number(cell.burg)) : null
    const burgCulture = Number(burg?.culture ?? culture)
    if (burgCulture > 0) cultureTotals.set(burgCulture, (cultureTotals.get(burgCulture) ?? 0) + people.urban)

    const religion = Number(cell.religion ?? 0)
    if (religion > 0) religionTotals.set(religion, (religionTotals.get(religion) ?? 0) + people.total)

    const biome = Number(cell.biome ?? 0)
    if (biome > 0) {
      biomeAreas.set(biome, (biomeAreas.get(biome) ?? 0) + weight)
      const biomeRow = biomes.find((row) => Number(row.i) === biome)
      const habitability = numberValue(biomeRow?.habitability)
      if (habitability !== undefined) {
        habitabilityArea += weight
        habitabilityWeighted += habitability * weight
      }
    }

    const good = Number(cell.good ?? 0)
    if (good > 0) resourceAreas.set(good, (resourceAreas.get(good) ?? 0) + weight)

    const development = numberValue(cell.development)
    if (development !== undefined && development > 0 && people.total > 0) {
      developmentRows.push({ value: development, weight: people.total })
    }
    const prosperity = numberValue(cell.prosperity)
    if (prosperity !== undefined && prosperity > 0 && people.total > 0) {
      prosperityRows.push({ value: prosperity, weight: people.total })
    }

    if (Number(cell.t) === 1) coastArea += weight
    if (Number(cell.r ?? 0) > 0) riverArea += weight
  }

  const roughnessEdges: Array<{ value: number; weight: number }> = []
  const byCell = new Map(cells.map((cell) => [Number(cell.i), cell]))
  for (const cell of cells) {
    const id = Number(cell.i)
    for (const neighborId of arrayValue<number>(cell.c)) {
      if (neighborId <= id) continue
      const neighbor = byCell.get(neighborId)
      if (!neighbor) continue
      const a = heightToMeters(Number(cell.h ?? 20), exponent)
      const b = heightToMeters(Number(neighbor.h ?? 20), exponent)
      roughnessEdges.push({
        value: Math.abs(a - b),
        weight: Math.max(0.0001, (Number(cell.area ?? 1) + Number(neighbor.area ?? 1)) / 2),
      })
    }
  }

  const totalPeople = rural + urban
  const burgPeople = burgs.map((burg) => {
    const people = Math.max(0, numberValue(burg.population) ?? 0)
      * settingsNumber(snapshot, 'populationRate', 1)
      * settingsNumber(snapshot, 'urbanization', 1)
    return { id: Number(burg.i), name: textValue(burg.name) || `#${burg.i}`, people }
  }).sort((left, right) => right.people - left.people)
  const topCities = burgPeople.slice(0, 5).map((row) => ({
    ...row,
    people: round(row.people, 0),
    share: totalPeople ? round(row.people / totalPeople, 4) : 0,
  }))
  const top3Share = totalPeople ? sum(burgPeople.slice(0, 3).map((row) => row.people)) / totalPeople : 0

  const stateRows = rowsOf(snapshot, 'states').filter((state) => stateIds.has(Number(state.i)))
  const forms = new Map<string, number>()
  for (const state of stateRows) {
    const form = textValue(state.formName) || textValue(state.form) || textValue(state.type) || '未知政体'
    forms.set(form, (forms.get(form) ?? 0) + 1)
  }

  const story = storyRowsInScope(snapshot, cellIds, stateIds)
  const activeWars = story.events
    .filter((event) => event.type === 'war' && !textValue(event.end))
    .map((event) => textValue(event.name) || `War #${event.i}`)
  const alliances = story.events.filter((event) => event.type === 'alliance').length
  const vassalages = story.events.filter((event) => event.type === 'vassalage').length

  let neighbors: Array<{ name: string; relation: string }> | undefined
  type PoliticsSummary = NonNullable<MapMacroSummary['politics']>
  let finance: PoliticsSummary['finance']
  if (scope.kind === 'state') {
    const state = rowById(snapshot, 'states', scope.id)
    const neighborIds = arrayValue<number>(state?.neighbors)
    const diplomacy = arrayValue<string>(state?.diplomacy)
    neighbors = neighborIds.map((id) => ({
      name: textValue(rowById(snapshot, 'states', id)?.name) || `#${id}`,
      relation: textValue(diplomacy[id]) || '未标注',
    }))
    const economy = objectValue(state?.economy)
    const budget = objectValue(economy?.budget)
    if (economy) {
      finance = {
        treasury: round(numberValue(economy.treasury) ?? 0, 1),
        collected: round(numberValue(economy.collected) ?? 0, 1),
        pocketed: round(numberValue(economy.pocketed) ?? 0, 1),
        corruption: numberValue(budget?.corruption),
        salesTax: numberValue(economy.salesTax),
        pollTax: numberValue(economy.pollTax),
        marketFee: numberValue(economy.marketFee),
      }
    }
  }

  const routes = rowsOf(snapshot, 'routes').filter((route) => routeTouches(route, cellIds))
  const routeGroups = new Map<string, number>()
  for (const route of routes) {
    const group = textValue(route.group) || '未分类'
    routeGroups.set(group, (routeGroups.get(group) ?? 0) + 1)
  }
  const rivers = rowsOf(snapshot, 'rivers').filter((river) => riverTouches(river, cellIds))
  const majorRivers = rivers
    .map((river) => ({
      name: [textValue(river.name), textValue(river.type)].filter(Boolean).join(' ') || `River #${river.i}`,
      discharge: numberValue(river.discharge) ?? 0,
      length: round((numberValue(river.length) ?? 0) * distanceScale, 1),
    }))
    .sort((left, right) => right.discharge - left.discharge || right.length - left.length)
    .slice(0, 5)

  const markets = rowsOf(snapshot, 'markets')
  const marketIds = new Set(
    markets
      .filter((market) => burgIds.has(Number(market.centerBurgId)))
      .map((market) => Number(market.i)),
  )
  const goods = rowsOf(snapshot, 'goods')
  const productionValue = new Map<number, number>()
  let grossBurgProduct = 0
  for (const burg of burgs) {
    grossBurgProduct += Math.max(0, numberValue(burg.product) ?? 0)
    for (const tuple of arrayValue<unknown[]>(burg.production)) {
      const goodId = numberValue(tuple?.[0])
      const units = numberValue(tuple?.[1])
      if (goodId === undefined || units === undefined) continue
      const good = goods.find((row) => Number(row.i) === goodId)
      const value = numberValue(good?.value) ?? 1
      productionValue.set(goodId, (productionValue.get(goodId) ?? 0) + units * value)
    }
  }

  let crossBorderTradeValue = 0
  let importsValue = 0
  let exportsValue = 0
  const partnerValues = new Map<number, number>()
  for (const deal of arrayValue<unknown[]>(snapshot.data.pack?.deals)) {
    const burgId = numberValue(deal?.[0])
    const marketId = numberValue(deal?.[1])
    const kind = numberValue(deal?.[3])
    const units = numberValue(deal?.[4])
    const price = numberValue(deal?.[5])
    if ([burgId, marketId, kind, units, price].some((value) => value === undefined)) continue
    const burg = rowById(snapshot, 'burgs', burgId)
    const market = rowById(snapshot, 'markets', marketId)
    const center = market ? rowById(snapshot, 'burgs', numberValue(market.centerBurgId)) : null
    const burgState = Number(burg?.state ?? 0)
    const marketState = Number(center?.state ?? 0)
    if (!burgState || !marketState || burgState === marketState) continue
    const burgInside = stateIds.has(burgState)
    const marketInside = stateIds.has(marketState)
    if (burgInside === marketInside) continue
    const value = Math.max(0, units! * price!)
    crossBorderTradeValue += value

    // Azgaar deal kind 0 is a burg selling to a market. Other moving kinds are goods from market to burg.
    const goodsMoveBurgToMarket = kind === 0
    const importToScope = goodsMoveBurgToMarket ? marketInside : burgInside
    if (importToScope) importsValue += value
    else exportsValue += value
    const partnerState = burgInside ? marketState : burgState
    partnerValues.set(partnerState, (partnerValues.get(partnerState) ?? 0) + value)
  }

  const storyTagged = [...story.markers, ...story.zones, ...story.journeys, ...story.events]
  const tags = topTags(storyTagged)

  const politics: NonNullable<MapMacroSummary['politics']> = {
    states: stateRows.map((state) => textValue(state.fullName) || textValue(state.name)).filter(Boolean),
    forms: [...forms.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((left, right) => right.count - left.count || left.name.localeCompare(right.name)),
    activeWars,
    alliances,
    vassalages,
    militaryTroops: round(sumMilitary(stateRows), 0),
    ...(neighbors ? { neighbors } : {}),
    ...(scope.kind === 'state' ? { territorialContinuity: territorialContinuity(cells) } : {}),
    ...(scope.kind === 'state' ? { boundaryStructure: boundaryStructure(snapshot, cells, scope) } : {}),
    ...(finance ? { finance } : {}),
  }

  return {
    scopeLabel: scopeLabel(snapshot, scope),
    cellCount: cells.length,
    area: round(area, 1),
    areaUnit,
    distanceUnit,
    climate: {
      precipitationMm: stats(precipRows),
      temperatureC: stats(tempRows),
      precipitationDirection: directional(cells, (cell) => {
        const value = numberValue(grid.get(Number(cell.g))?.prec)
        return value === undefined ? undefined : value * 100
      }),
      temperatureDirection: directional(cells, (cell) => numberValue(grid.get(Number(cell.g))?.temp)),
      inhabitedPrecipitationMm: inhabitedPrecip.length ? round(weightedMean(inhabitedPrecip), 0) : undefined,
      inhabitedTemperatureC: inhabitedTemp.length ? round(weightedMean(inhabitedTemp), 1) : undefined,
    },
    terrain: {
      elevationM: stats(elevationRows),
      elevationDirection: directional(cells, (cell) => heightToMeters(Number(cell.h ?? 20), exponent)),
      roughnessM: roughnessEdges.length ? round(weightedMean(roughnessEdges), 0) : undefined,
      coastAreaShare: round(coastArea / Math.max(0.0001, sum(cells.map((cell) => Math.max(0.0001, Number(cell.area ?? 1))))), 4),
      riverAreaShare: round(riverArea / Math.max(0.0001, sum(cells.map((cell) => Math.max(0.0001, Number(cell.area ?? 1))))), 4),
      biomes: namedShares(biomeAreas, biomes),
      meanHabitability: habitabilityArea ? round(habitabilityWeighted / habitabilityArea, 1) : undefined,
    },
    population: {
      total: round(totalPeople, 0),
      rural: round(rural, 0),
      urban: round(urban, 0),
      urbanShare: totalPeople ? round(urban / totalPeople, 4) : 0,
      density: area > 0 ? round(totalPeople / area, 2) : 0,
      topCities,
      top3Share: round(top3Share, 4),
    },
    society: {
      cultures: namedShares(cultureTotals, rowsOf(snapshot, 'cultures')),
      religions: namedShares(religionTotals, rowsOf(snapshot, 'religions')),
      cultureDiversity: shannonDiversity([...cultureTotals.values()]),
      religionDiversity: shannonDiversity([...religionTotals.values()]),
      meanDevelopment: developmentRows.length ? round(weightedMean(developmentRows), 1) : undefined,
      meanProsperity: prosperityRows.length ? round(weightedMean(prosperityRows), 1) : undefined,
      populationDirection: directional(cells, (cell) => cellPeople(snapshot, cell).total),
      settlementClimateBias: {
        precipitationMm: inhabitedPrecip.length && precipRows.length
          ? round(weightedMean(inhabitedPrecip) - weightedMean(precipRows), 0)
          : undefined,
        temperatureC: inhabitedTemp.length && tempRows.length
          ? round(weightedMean(inhabitedTemp) - weightedMean(tempRows), 1)
          : undefined,
      },
    },
    politics,
    economy: {
      markets: marketIds.size,
      grossBurgProduct: round(grossBurgProduct, 1),
      resources: namedShares(resourceAreas, goods),
      production: namedShares(productionValue, goods),
      crossBorderTradeValue: round(crossBorderTradeValue, 1),
      importsValue: round(importsValue, 1),
      exportsValue: round(exportsValue, 1),
      tradeBalance: round(exportsValue - importsValue, 1),
      tradePartners: [...partnerValues.entries()]
        .sort((left, right) => right[1] - left[1])
        .slice(0, 5)
        .map(([id, value]) => ({
          name: textValue(rowById(snapshot, 'states', id)?.name) || `#${id}`,
          value: round(value, 1),
        })),
    },
    transport: {
      ports: burgs.filter((burg) => Number(burg.port ?? 0) > 0).length,
      routes: routes.length,
      routeLength: round(sum(routes.map(routeLengthOf)) * distanceScale, 1),
      routeGroups: [...routeGroups.entries()]
        .map(([name, count]) => ({ name, count }))
        .sort((left, right) => right.count - left.count || left.name.localeCompare(right.name)),
      rivers: rivers.length,
      riverLength: round(sum(rivers.map((river) => numberValue(river.length) ?? 0)) * distanceScale, 1),
      majorRivers,
      navigableRivers: rivers.filter((river) => (numberValue(river.discharge) ?? 0) >= 100).length,
      routeDensity: area > 0 ? round((sum(routes.map(routeLengthOf)) * distanceScale) / area, 4) : 0,
      riverDensity: area > 0 ? round((sum(rivers.map((river) => numberValue(river.length) ?? 0)) * distanceScale) / area, 4) : 0,
    },
    story: {
      markers: story.markers.length,
      zones: story.zones.length,
      journeys: story.journeys.length,
      events: story.events.length,
      ongoingEvents: story.events
        .filter((event) => !textValue(event.end))
        .map((event) => textValue(event.name))
        .filter(Boolean)
        .slice(0, 6),
      tags,
    },
    worldSettings: readWorldSettings(snapshot),
  }
}

const pct = (value: number | undefined) => value === undefined ? '—' : `${round(value * 100, 1)}%`

const formatStats = (value: WeightedStats | undefined, unit: string) =>
  value
    ? `中位 ${value.median}${unit}；常见范围(P10–P90) ${value.p10}–${value.p90}${unit}；均值 ${value.mean}${unit}`
    : ''

const shareText = (rows: NamedShare[], max = 4) =>
  rows.slice(0, max).map((row) => `${row.name} ${pct(row.share)}`).join('、')

const formatClimate = (summary: MapMacroSummary) => {
  const climate = summary.climate
  if (!climate) return ''
  const lines: string[] = []
  if (climate.precipitationMm) {
    const d = climate.precipitationDirection
    lines.push(`降水：${formatStats(climate.precipitationMm, ' mm')}${d?.high && d?.low ? `；${d.high}较湿、${d.low}较干` : ''}${climate.inhabitedPrecipitationMm !== undefined ? `；人口加权约 ${climate.inhabitedPrecipitationMm} mm` : ''}。`)
  }
  if (climate.temperatureC) {
    const d = climate.temperatureDirection
    lines.push(`气温：${formatStats(climate.temperatureC, '°C')}${d?.high && d?.low ? `；${d.high}偏暖、${d.low}偏冷` : ''}${climate.inhabitedTemperatureC !== undefined ? `；人口加权约 ${climate.inhabitedTemperatureC}°C` : ''}。`)
  }
  return lines.join('\n')
}

const formatTerrain = (summary: MapMacroSummary) => {
  const terrain = summary.terrain
  if (!terrain) return ''
  const lines = [
    terrain.elevationM
      ? `地势：${formatStats(terrain.elevationM, ' m')}${terrain.elevationDirection?.high && terrain.elevationDirection?.low ? `；${terrain.elevationDirection.high}较高、${terrain.elevationDirection.low}较低` : ''}${terrain.roughnessM !== undefined ? `；平均相邻起伏约 ${terrain.roughnessM} m` : ''}。`
      : '',
    terrain.biomes.length ? `生态：主要 biome 为 ${shareText(terrain.biomes)}${terrain.meanHabitability !== undefined ? `；面积加权宜居度约 ${terrain.meanHabitability}` : ''}。` : '',
    `地表联系：海岸格面积约 ${pct(terrain.coastAreaShare)}，河道格面积约 ${pct(terrain.riverAreaShare)}。`,
  ]
  return lines.filter(Boolean).join('\n')
}

const formatPopulation = (summary: MapMacroSummary) => {
  const population = summary.population
  if (!population) return ''
  const top = population.topCities.slice(0, 5).map((city) => `${city.name} ${city.people}`).join('、')
  return [
    `人口：约 ${population.total}；农村 ${population.rural}、城市 ${population.urban}，城市化约 ${pct(population.urbanShare)}；密度约 ${population.density}/${summary.areaUnit}。`,
    top ? `主要城市：${top}；前三城合计约占总人口 ${pct(population.top3Share)}。` : '',
  ].filter(Boolean).join('\n')
}

const formatSociety = (summary: MapMacroSummary) => {
  const society = summary.society
  if (!society) return ''
  return [
    society.cultures.length ? `文化：${shareText(society.cultures)}；多样性指数 ${society.cultureDiversity ?? 0}。` : '',
    society.religions.length ? `宗教：${shareText(society.religions)}；多样性指数 ${society.religionDiversity ?? 0}。` : '',
    society.meanDevelopment !== undefined || society.meanProsperity !== undefined
      ? `社会指标：人口加权发展度 ${society.meanDevelopment ?? '—'}；繁荣度 ${society.meanProsperity ?? '—'}。`
      : '',
    society.populationDirection?.high
      ? `人口空间：${society.populationDirection.high}人口更集中，${society.populationDirection.low ?? '另一侧'}较稀。`
      : '',
    society.settlementClimateBias?.precipitationMm !== undefined || society.settlementClimateBias?.temperatureC !== undefined
      ? `聚居偏好：人口所在地相对国土面积平均${society.settlementClimateBias.precipitationMm !== undefined ? `降水 ${society.settlementClimateBias.precipitationMm >= 0 ? '+' : ''}${society.settlementClimateBias.precipitationMm} mm` : ''}${society.settlementClimateBias.precipitationMm !== undefined && society.settlementClimateBias.temperatureC !== undefined ? '，' : ''}${society.settlementClimateBias.temperatureC !== undefined ? `气温 ${society.settlementClimateBias.temperatureC >= 0 ? '+' : ''}${society.settlementClimateBias.temperatureC}°C` : ''}。`
      : '',
  ].filter(Boolean).join('\n')
}

const formatPolitics = (summary: MapMacroSummary) => {
  const politics = summary.politics
  if (!politics) return ''
  const forms = politics.forms.slice(0, 5).map((row) => `${row.name}×${row.count}`).join('、')
  const neighbors = politics.neighbors?.slice(0, 8).map((row) => `${row.name}(${row.relation})`).join('、')
  const finance = politics.finance
  return [
    `政治：范围内 ${politics.states.length} 个国家${forms ? `；政体/国号类型 ${forms}` : ''}；现役兵力约 ${politics.militaryTroops}。`,
    politics.activeWars.length ? `正在进行的战争：${politics.activeWars.join('、')}。` : '',
    politics.alliances || politics.vassalages ? `历史/当前关系事件：联盟 ${politics.alliances}，附庸 ${politics.vassalages}。` : '',
    neighbors ? `邻国：${neighbors}。` : '',
    politics.territorialContinuity
      ? `领土连续性：按 cell 邻接分为 ${politics.territorialContinuity.components} 块，最大连续块占 ${pct(politics.territorialContinuity.largestAreaShare)}。`
      : '',
    politics.boundaryStructure
      ? `边界结构：外部陆地边界邻接 ${politics.boundaryStructure.adjacencyEdges} 条 cell 边${politics.boundaryStructure.cultureMismatchShare !== undefined ? `；其中跨文化约 ${pct(politics.boundaryStructure.cultureMismatchShare)}` : ''}${politics.boundaryStructure.religionMismatchShare !== undefined ? `，跨宗教约 ${pct(politics.boundaryStructure.religionMismatchShare)}` : ''}${politics.boundaryStructure.meanElevationM !== undefined ? `；边界侧平均海拔约 ${politics.boundaryStructure.meanElevationM} m` : ''}。这是拓扑邻接指标，不冒充真实边界长度。`
      : '',
    finance
      ? `财政：国库 ${finance.treasury}，最近征收 ${finance.collected}，官员截留 ${finance.pocketed}${finance.corruption !== undefined ? `，预算腐败 ${finance.corruption}%` : ''}${finance.salesTax !== undefined ? `，销售税 ${pct(finance.salesTax)}` : ''}${finance.pollTax !== undefined ? `，人头税 ${pct(finance.pollTax)}` : ''}。`
      : '',
  ].filter(Boolean).join('\n')
}

const formatEconomy = (summary: MapMacroSummary) => {
  const economy = summary.economy
  if (!economy) return ''
  return [
    `经济：市场 ${economy.markets}；城市总产值 ${economy.grossBurgProduct}。`,
    economy.resources.length ? `资源分布：${shareText(economy.resources)}。` : '',
    economy.production.length ? `城市生产价值构成：${shareText(economy.production)}。` : '',
    economy.crossBorderTradeValue > 0
      ? `跨境交易额约 ${economy.crossBorderTradeValue}；进口 ${economy.importsValue}、出口 ${economy.exportsValue}、差额 ${economy.tradeBalance}${economy.tradePartners.length ? `；主要伙伴 ${economy.tradePartners.map((row) => `${row.name} ${row.value}`).join('、')}` : ''}。`
      : '',
  ].filter(Boolean).join('\n')
}

const formatTransport = (summary: MapMacroSummary) => {
  const transport = summary.transport
  if (!transport) return ''
  const groups = transport.routeGroups.slice(0, 5).map((row) => `${row.name}×${row.count}`).join('、')
  const rivers = transport.majorRivers.slice(0, 4).map((river) => `${river.name}(流量 ${river.discharge} m³/s)`).join('、')
  return [
    `交通：港口 ${transport.ports}；路线 ${transport.routes} 条，总长约 ${transport.routeLength}${summary.areaUnit.replace('²', '')}${groups ? `；类型 ${groups}` : ''}。`,
    `水系：河流 ${transport.rivers} 条，总长约 ${transport.riverLength} ${summary.distanceUnit}${rivers ? `；主要河流 ${rivers}` : ''}。`,
  ].join('\n')
}

const formatSetting = (summary: MapMacroSummary) => {
  const setting = summary.worldSettings
  if (!setting) return ''
  const lines: string[] = []
  if (setting.latitude || setting.longitude) {
    const latitude = setting.latitude
      ? `纬度约 ${setting.latitude.south}°～${setting.latitude.north}°（跨度 ${setting.latitude.span}°）`
      : ''
    const longitude = setting.longitude
      ? `经度约 ${setting.longitude.west}°～${setting.longitude.east}°（跨度 ${setting.longitude.span}°）`
      : ''
    lines.push(`地理位置：${[latitude, longitude].filter(Boolean).join('；')}。`)
  }
  if (setting.calendar && (setting.calendar.year || setting.calendar.era)) {
    lines.push(`纪年：${setting.calendar.year || '—'} ${setting.calendar.era || setting.calendar.eraShort || ''}。`)
  }
  if (setting.climateAnchors) {
    const climate = setting.climateAnchors
    const anchors = [
      climate.equatorC !== undefined ? `赤道 ${climate.equatorC}°C` : '',
      climate.northPoleC !== undefined ? `北极 ${climate.northPoleC}°C` : '',
      climate.southPoleC !== undefined ? `南极 ${climate.southPoleC}°C` : '',
      climate.precipitation !== undefined ? `全局降水系数 ${climate.precipitation}` : '',
    ].filter(Boolean)
    if (anchors.length) lines.push(`气候生成锚点：${anchors.join('；')}。`)
    if (climate.winds.length) {
      lines.push(`盛行风：六个纬度带角度为 ${climate.winds.join('°、')}°。这是 Azgaar 的生成参数，只有分析风带/雨影/航行时才应展开解释。`)
    }
  }
  if (setting.eras.length) {
    lines.push(`发展时代阈值：${setting.eras.map((row) => `${row.name}@${row.level}`).join('、')}。`)
  }
  if (setting.transports.length) {
    lines.push(`交通方式：${setting.transports.map((row) =>
      `${row.name}[${row.domain}] ${row.speed} km/h${row.hoursPerDay ? `×${row.hoursPerDay}h/日` : ''}`
    ).join('、')}。`)
  }
  if (setting.militaryUnits.length) {
    lines.push(`军事单位模板：${setting.militaryUnits.slice(0, 12).map((row) =>
      `${row.name}[${row.type}] 编制${row.crew}/攻${row.attack}/防${row.defense}/速${row.speed}/射程${row.range}/士气${row.morale}`
    ).join('；')}。`)
  }
  return lines.join('\n')
}

const formatStory = (summary: MapMacroSummary) => {
  const story = summary.story
  if (!story) return ''
  return [
    `故事结构：Marker ${story.markers}、Zone ${story.zones}、Journey ${story.journeys}、Event ${story.events}。`,
    story.ongoingEvents.length ? `仍在进行：${story.ongoingEvents.join('、')}。` : '',
    story.tags.length ? `常见标签：${story.tags.map((row) => `${row.name}×${row.count}`).join('、')}。` : '',
  ].filter(Boolean).join('\n')
}

export const detectMapMacroFocus = (text: string): Set<MapMacroFocus> => {
  const focus = new Set<MapMacroFocus>()
  if (/(?:降水|雨量|雨水|湿润|潮湿|干燥|气候|气温|温度|冷|热)/u.test(text)) focus.add('climate')
  if (/(?:地形|地势|海拔|山|高地|低地|平原|海岸|生态|生物群|biome|宜居)/iu.test(text)) focus.add('terrain')
  if (/(?:人口|密度|城市化|大城市|聚落规模|居民)/u.test(text)) focus.add('population')
  if (/(?:文化|宗教|信仰|发展度|文明|社会|多样性|繁荣)/u.test(text)) focus.add('society')
  if (/(?:政治|政体|边境|外交|战争|联盟|附庸|军队|兵力|邻国|敌国|盟国|国库|政府)/u.test(text)) focus.add('politics')
  if (/(?:经济|市场|商品|资源|贸易|进口|出口|税|财政|国库|产值)/u.test(text)) focus.add('economy')
  if (/(?:道路|路线|交通|港口|河流|水系|航行|旅行|赶路|行军|多远|距离)/u.test(text)) focus.add('transport')
  if (/(?:事件|历史|marker|标记|zone|journey|旅程|故事|遗迹|传说|剧情)/iu.test(text)) focus.add('story')
  if (/(?:纬度|经度|经纬|风向|盛行风|风带|雨影|纪年|年代|时代|科技水平|发展时代|交通方式|交通速度|骑马速度|航速|军事单位|兵种|射程|士气)/u.test(text)) focus.add('setting')
  if (
    !focus.size
    || /(?:总体|整体|全境|概况|总览|宏观|世界怎么样)/u.test(text)
    || /(?:这个|该)(?:大陆|国家).{0,8}(?:怎么样|概况|总览|总体|整体)/u.test(text)
  ) {
    focus.add('overview')
  }
  return focus
}

export const formatMapMacroForModel = (
  summary: MapMacroSummary,
  focus: Set<MapMacroFocus>,
) => {
  const requested = focus.size ? focus : new Set<MapMacroFocus>(['overview'])
  const blocks: string[] = [
    `【宏观地图摘要｜${summary.scopeLabel}】面积约 ${summary.area} ${summary.areaUnit}；统计 ${summary.cellCount} 个陆地 cell。`,
  ]
  const include = (name: MapMacroFocus) => requested.has('overview') || requested.has(name)
  if (include('climate')) blocks.push(formatClimate(summary))
  if (include('terrain')) blocks.push(formatTerrain(summary))
  if (include('population')) blocks.push(formatPopulation(summary))
  if (include('society')) blocks.push(formatSociety(summary))
  if (include('politics')) blocks.push(formatPolitics(summary))
  if (include('economy')) blocks.push(formatEconomy(summary))
  if (include('transport')) blocks.push(formatTransport(summary))
  if (include('story')) blocks.push(formatStory(summary))
  if (include('setting')) blocks.push(formatSetting(summary))
  blocks.push('这些结论由浏览器本地对 Azgaar Full JSON 先统计再压缩；原始格点、百分比数组和交易明细未进入模型上下文。')
  return blocks.filter((block) => block.trim()).join('\n')
}

const burgRow = (snapshot: MapSnapshot, entity: MapEntity) =>
  entity.type === 'burg' ? rowById(snapshot, 'burgs', Number(entity.id)) : null

export const summarizeBurgBatch = (
  snapshot: MapSnapshot,
  entities: MapEntity[],
): BurgBatchSummary => {
  if (snapshot.exportMode !== 'full') return { rows: [], straightDistances: [] }
  const grid = new Map(gridCells(snapshot).map((cell) => [Number(cell.i), cell]))
  const cells = new Map(packCells(snapshot).map((cell) => [Number(cell.i), cell]))
  const exponent = settingsNumber(snapshot, 'heightExponent', 1.8)
  const distanceScale = settingsNumber(snapshot, 'distanceScale', 1)
  const distanceUnit = textValue(objectValue(snapshot.data.settings)?.distanceUnit) || 'map units'
  const biomes = rowsOf(snapshot, 'biomes')

  const rows = entities
    .filter((entity) => entity.type === 'burg')
    .slice(0, 8)
    .map((entity) => {
      const burg = burgRow(snapshot, entity)!
      const cell = cells.get(Number(burg.cell))
      const source = cell ? grid.get(Number(cell.g)) : undefined
      const biome = cell ? biomes.find((row) => Number(row.i) === Number(cell.biome)) : null
      const state = rowById(snapshot, 'states', Number(burg.state))
      const rate = settingsNumber(snapshot, 'populationRate', 1)
      const urbanization = settingsNumber(snapshot, 'urbanization', 1)
      return {
        id: Number(entity.id),
        name: entity.name,
        state: textValue(state?.name),
        people: numberValue(burg.population) !== undefined
          ? round((numberValue(burg.population) ?? 0) * rate * urbanization, 0)
          : undefined,
        precipitationMm: numberValue(source?.prec) !== undefined ? round((numberValue(source?.prec) ?? 0) * 100, 0) : undefined,
        temperatureC: numberValue(source?.temp),
        elevationM: cell ? round(heightToMeters(Number(cell.h ?? 20), exponent), 0) : undefined,
        biome: textValue(biome?.name),
        capital: Number(burg.capital ?? 0) > 0,
        port: Number(burg.port ?? 0) > 0,
        x: numberValue(burg.x),
        y: numberValue(burg.y),
      }
    })

  const straightDistances: BurgBatchSummary['straightDistances'] = []
  if (rows.length >= 2 && rows.length <= 8) {
    for (let i = 0; i < rows.length; i++) {
      for (let j = i + 1; j < rows.length; j++) {
        const left = rows[i], right = rows[j]
        if ([left.x, left.y, right.x, right.y].some((value) => value === undefined)) continue
        straightDistances.push({
          from: left.name,
          to: right.name,
          distance: round(Math.hypot(right.x! - left.x!, right.y! - left.y!) * distanceScale, 1),
          unit: distanceUnit,
        })
      }
    }
  }

  return { rows, straightDistances }
}

export const formatBurgBatchForModel = (
  batch: BurgBatchSummary,
  focus: Set<MapMacroFocus>,
) => {
  if (!batch.rows.length) return ''
  const includeClimate = focus.has('overview') || focus.has('climate') || focus.has('terrain')
  const includePopulation = focus.has('overview') || focus.has('population') || focus.has('society')
  const includeTransport = focus.has('overview') || focus.has('transport')

  const lines = ['【多城市一次比较】']
  for (const row of batch.rows) {
    const parts = [
      row.state ? `国家=${row.state}` : '',
      includePopulation && row.people !== undefined ? `人口≈${row.people}` : '',
      includeClimate && row.precipitationMm !== undefined ? `降水≈${row.precipitationMm}mm` : '',
      includeClimate && row.temperatureC !== undefined ? `温度≈${row.temperatureC}°C` : '',
      includeClimate && row.elevationM !== undefined ? `海拔≈${row.elevationM}m` : '',
      includeClimate && row.biome ? `biome=${row.biome}` : '',
      row.capital ? '首都' : '',
      row.port ? '港口' : '',
    ].filter(Boolean)
    lines.push(`${row.name}：${parts.join('；')}`)
  }

  if (includeClimate && batch.rows.length > 1) {
    const byRain = batch.rows.filter((row) => row.precipitationMm !== undefined)
      .sort((left, right) => (right.precipitationMm ?? 0) - (left.precipitationMm ?? 0))
    const byTemp = batch.rows.filter((row) => row.temperatureC !== undefined)
      .sort((left, right) => (right.temperatureC ?? 0) - (left.temperatureC ?? 0))
    if (byRain.length > 1) lines.push(`城市间：${byRain[0].name}最湿，${byRain[byRain.length - 1].name}最干。`)
    if (byTemp.length > 1) lines.push(`城市间：${byTemp[0].name}最暖，${byTemp[byTemp.length - 1].name}最冷。`)
  }
  if (includePopulation && batch.rows.length > 1) {
    const byPeople = batch.rows.filter((row) => row.people !== undefined)
      .sort((left, right) => (right.people ?? 0) - (left.people ?? 0))
    if (byPeople.length > 1) lines.push(`城市规模：${byPeople[0].name}最大，${byPeople[byPeople.length - 1].name}最小。`)
  }
  if (includeTransport && batch.straightDistances.length) {
    const nearest = [...batch.straightDistances].sort((left, right) => left.distance - right.distance)[0]
    const farthest = [...batch.straightDistances].sort((left, right) => right.distance - left.distance)[0]
    lines.push(`直线距离：最近 ${nearest.from}–${nearest.to} ≈ ${nearest.distance} ${nearest.unit}；最远 ${farthest.from}–${farthest.to} ≈ ${farthest.distance} ${farthest.unit}。这是直线距离，不冒充道路行程。`)
  }
  return lines.join('\n')
}
