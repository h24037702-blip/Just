import type { McpToolCallResult, McpToolDefinition } from './mcpTools'
import type {
  MapAtlasBurgInput,
  MapAtlasMacroFocus,
} from './mapAtlasMacro'

const loadMapAtlasMacro = () => import('./mapAtlasMacro')

export type MapEyeMode = 'off' | 'auto' | 'explore'
export type MapEntityType =
  | 'feature'
  | 'state'
  | 'province'
  | 'burg'
  | 'culture'
  | 'religion'
  | 'river'
  | 'route'
  | 'marker'
  | 'zone'
  | 'journey'

type GenericRecord = Record<string, unknown>

export type MapEntityHit = {
  key: string
  type: MapEntityType
  id: string
  name: string
  aliases: string[]
}

export type MapVeyrBirth = {
  originKind: 'species' | 'culture'
  originName: string
  cityId: string
  cityName: string
  stateName: string | null
  rolledAt: string
  acceptedAt: string | null
}

export type MapVeyrPresence = {
  worldId: string
  sessionId: string
  cityId: string
  cityName: string
  movedAt: string
}

export type MapBurgOption = {
  id: string
  name: string
  stateName: string | null
  cultureName: string | null
}

export type MapWorldSummary = {
  id: string
  name: string
  sourceMapId: string | null
  seed: string | null
  importedAt: string
  exportedAt: string | null
  climateReady: boolean
  counts: Record<string, number>
  veyrBirthDraft: MapVeyrBirth | null
  veyrBirth: MapVeyrBirth | null
  semanticIndex: string
  semanticIndexUpdatedAt: string | null
  semanticIndexModel: string | null
}

type StoredWorld = MapWorldSummary & {
  aliases: Record<string, string[]>
  data: GenericRecord
}

type StoredLore = {
  key: string
  worldId: string
  entityKey: string
  scope: 'world' | 'session'
  scopeId: string
  content: string
  updatedAt: string
}

const DB_NAME = 'veyr-map-atlas'
const DB_VERSION = 1
const WORLD_STORE = 'worlds'
const LORE_STORE = 'lore'
const MODE_KEY = 'veyr.map-atlas.mode.v1'
const ACTIVE_WORLD_KEY = 'veyr.map-atlas.active-world.v1'
const SESSION_WORLD_BINDINGS_KEY = 'veyr.map-atlas.session-world.v1'
const VEYR_PRESENCE_KEY = 'veyr.map-atlas.veyr-presence.v1'
const WORLD_ROOT_ENTITY_KEY = 'world:root'
export const MAP_ATLAS_WRITE_TOOL_NAME = 'write_fantasy_map_lore'
export const MAP_ATLAS_TOOL_NAME = 'read_fantasy_map'

const ENTITY_COLLECTIONS: Array<[MapEntityType, string]> = [
  ['feature', 'features'],
  ['state', 'states'],
  ['province', 'provinces'],
  ['burg', 'burgs'],
  ['culture', 'cultures'],
  ['religion', 'religions'],
  ['river', 'rivers'],
  ['route', 'routes'],
  ['marker', 'markers'],
  ['zone', 'zones'],
  ['journey', 'journeys'],
]

const asRecord = (value: unknown): GenericRecord =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as GenericRecord : {}

const asArray = (value: unknown): unknown[] => Array.isArray(value) ? value : []

const readId = (row: GenericRecord): string => {
  const value = row.i ?? row.id ?? row.identifier
  return value == null ? '' : String(value)
}

const readName = (row: GenericRecord): string => {
  for (const key of ['name', 'label', 'title']) {
    const value = row[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return ''
}

const normalize = (value: string) =>
  value.normalize('NFKC').trim().toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '')

const entityKey = (type: MapEntityType, id: string) => `${type}:${id}`

const openDb = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(WORLD_STORE)) db.createObjectStore(WORLD_STORE, { keyPath: 'id' })
      if (!db.objectStoreNames.contains(LORE_STORE)) {
        const store = db.createObjectStore(LORE_STORE, { keyPath: 'key' })
        store.createIndex('worldId', 'worldId', { unique: false })
        store.createIndex('entityKey', ['worldId', 'entityKey'], { unique: false })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('打开地图本地库失败'))
  })

const withStore = async <T>(
  storeName: string,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> => {
  const db = await openDb()
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(storeName, mode)
    const request = run(transaction.objectStore(storeName))
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('地图本地库操作失败'))
    transaction.oncomplete = () => db.close()
    transaction.onerror = () => reject(transaction.error ?? new Error('地图本地库事务失败'))
  })
}

const getWorld = (id: string) => withStore<StoredWorld | undefined>(WORLD_STORE, 'readonly', (store) => store.get(id))
const putWorld = (world: StoredWorld) => withStore<IDBValidKey>(WORLD_STORE, 'readwrite', (store) => store.put(world))
const getAllWorlds = () => withStore<StoredWorld[]>(WORLD_STORE, 'readonly', (store) => store.getAll())

const toWorldSummary = (world: StoredWorld): MapWorldSummary => ({
  id: world.id,
  name: world.name,
  sourceMapId: world.sourceMapId,
  seed: world.seed,
  importedAt: world.importedAt,
  exportedAt: world.exportedAt,
  climateReady: world.climateReady,
  counts: world.counts,
  veyrBirthDraft: world.veyrBirthDraft ?? null,
  veyrBirth: world.veyrBirth ?? null,
  semanticIndex: world.semanticIndex ?? '',
  semanticIndexUpdatedAt: world.semanticIndexUpdatedAt ?? null,
  semanticIndexModel: world.semanticIndexModel ?? null,
})

export const loadMapWorlds = async (): Promise<MapWorldSummary[]> => {
  const worlds = await getAllWorlds()
  return worlds
    .map(toWorldSummary)
    .sort((a, b) => b.importedAt.localeCompare(a.importedAt))
}

export const getMapEyeMode = (): MapEyeMode => {
  if (typeof window === 'undefined') return 'off'
  try {
    const value = window.localStorage.getItem(MODE_KEY)
    return value === 'auto' || value === 'explore' ? value : 'off'
  } catch {
    return 'off'
  }
}

export const setMapEyeMode = (mode: MapEyeMode) => {
  try {
    window.localStorage.setItem(MODE_KEY, mode)
  } catch (error) {
    console.warn('保存地图观察模式失败；当前页面继续使用内存状态', error)
    return
  }
  window.dispatchEvent(new CustomEvent('veyr-map-atlas-changed'))
}

export const getActiveMapWorldId = () => {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage.getItem(ACTIVE_WORLD_KEY)
  } catch {
    return null
  }
}

export const setActiveMapWorldId = (worldId: string | null) => {
  try {
    if (worldId) window.localStorage.setItem(ACTIVE_WORLD_KEY, worldId)
    else window.localStorage.removeItem(ACTIVE_WORLD_KEY)
  } catch (error) {
    console.warn('保存当前地图世界失败；保持现有持久状态', error)
    return
  }
  window.dispatchEvent(new CustomEvent('veyr-map-atlas-changed'))
}

const readSessionWorldBindings = (): Record<string, string> => {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(SESSION_WORLD_BINDINGS_KEY)
    const parsed = raw ? JSON.parse(raw) as Record<string, unknown> : {}
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, string] =>
        Boolean(entry[0]) && typeof entry[1] === 'string' && Boolean(entry[1]),
      ),
    )
  } catch {
    return {}
  }
}

export const getMapWorldIdForSession = (sessionId?: string | null) => {
  if (sessionId) {
    const bound = readSessionWorldBindings()[sessionId]
    if (bound) return bound
  }
  return getActiveMapWorldId()
}

export const bindMapWorldToSession = (sessionId: string, worldId: string | null) => {
  const next = readSessionWorldBindings()
  if (worldId) next[sessionId] = worldId
  else delete next[sessionId]
  try {
    window.localStorage.setItem(SESSION_WORLD_BINDINGS_KEY, JSON.stringify(next))
  } catch (error) {
    console.warn('保存地图会话绑定失败；原绑定保持不变', error)
    return
  }
  window.dispatchEvent(new CustomEvent('veyr-map-atlas-changed'))
}

export const getBoundMapWorldId = (sessionId: string) =>
  readSessionWorldBindings()[sessionId] ?? null

type StoredVeyrPresence = {
  current: MapVeyrPresence | null
  history: MapVeyrPresence[]
}

const readVeyrPresenceStore = (): Record<string, StoredVeyrPresence> => {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(VEYR_PRESENCE_KEY)
    const parsed = raw ? JSON.parse(raw) as Record<string, StoredVeyrPresence> : {}
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

const veyrPresenceStoreKey = (worldId: string, sessionId: string) => `${worldId}::${sessionId}`

export const getMapVeyrPresence = (worldId: string, sessionId: string): StoredVeyrPresence => {
  const row = readVeyrPresenceStore()[veyrPresenceStoreKey(worldId, sessionId)]
  return {
    current: row?.current ?? null,
    history: Array.isArray(row?.history) ? row.history : [],
  }
}

export const setMapVeyrCurrentLocation = async (
  worldId: string,
  sessionId: string,
  cityId: string | null,
): Promise<MapVeyrPresence | null> => {
  if (!sessionId) return null
  const world = await getWorld(worldId)
  if (!world) throw new Error('当前幻想地图已经不存在。')
  const store = readVeyrPresenceStore()
  const key = veyrPresenceStoreKey(worldId, sessionId)
  const previous = store[key] ?? { current: null, history: [] }
  if (!cityId) {
    store[key] = { current: null, history: previous.history.slice(-24) }
    try {
      window.localStorage.setItem(VEYR_PRESENCE_KEY, JSON.stringify(store))
    } catch (error) {
      console.warn('保存地图位置失败；原位置保持不变', error)
      throw new Error('地图位置保存失败')
    }
    window.dispatchEvent(new CustomEvent('veyr-map-atlas-changed'))
    return null
  }
  const city = getEntityRows(world).find((item) => item.type === 'burg' && item.id === cityId)
  if (!city) throw new Error('没有找到这个城市。')
  const next: MapVeyrPresence = {
    worldId,
    sessionId,
    cityId: city.id,
    cityName: city.name,
    movedAt: new Date().toISOString(),
  }
  const unchanged = previous.current?.cityId === next.cityId
  store[key] = {
    current: next,
    history: unchanged
      ? previous.history.slice(-24)
      : [...previous.history, next].slice(-24),
  }
  try {
    window.localStorage.setItem(VEYR_PRESENCE_KEY, JSON.stringify(store))
  } catch (error) {
    console.warn('保存地图位置失败；原位置保持不变', error)
    throw new Error('地图位置保存失败')
  }
  window.dispatchEvent(new CustomEvent('veyr-map-atlas-changed'))
  return next
}

export const getWorldRootEntityKey = () => WORLD_ROOT_ENTITY_KEY

const packOf = (data: GenericRecord) => asRecord(data.pack)
const gridOf = (data: GenericRecord) => asRecord(data.grid)

const collection = (data: GenericRecord, name: string): GenericRecord[] =>
  asArray(packOf(data)[name]).map(asRecord).filter((row) => Object.keys(row).length > 0)

const getEntityRows = (world: StoredWorld): MapEntityHit[] => {
  const hits: MapEntityHit[] = []
  for (const [type, name] of ENTITY_COLLECTIONS) {
    for (const row of collection(world.data, name)) {
      const id = readId(row)
      const entityName = readName(row)
      if (!id || !entityName) continue
      const key = entityKey(type, id)
      hits.push({
        key,
        type,
        id,
        name: entityName,
        aliases: world.aliases[key] ?? [],
      })
    }
  }
  return hits
}

const countEntities = (data: GenericRecord) =>
  Object.fromEntries(
    ENTITY_COLLECTIONS.map(([type, name]) => [type, collection(data, name).length]),
  )

const validateAzgaarJson = (value: unknown): GenericRecord => {
  const data = asRecord(value)
  const pack = packOf(data)
  if (!Object.keys(pack).length || !Array.isArray(pack.burgs) || !Array.isArray(pack.states)) {
    throw new Error('这不是可识别的 Azgaar JSON。请从 Export → JSON 导出 Minimal 或 Full JSON。')
  }
  return data
}

const pickKeys = (row: GenericRecord, keys: string[]) => {
  const picked: GenericRecord = {}
  for (const key of keys) if (row[key] !== undefined) picked[key] = row[key]
  return picked
}

const compactAzgaarData = (source: GenericRecord): GenericRecord => {
  const sourcePack = packOf(source)
  const sourceGrid = gridOf(source)
  const compactPack: GenericRecord = {}

  for (const [, collectionName] of ENTITY_COLLECTIONS) {
    if (Array.isArray(sourcePack[collectionName])) compactPack[collectionName] = sourcePack[collectionName]
  }
  for (const name of ['biomes', 'goods', 'events', 'markets', 'deals', 'measurers', 'species', 'races']) {
    if (sourcePack[name] !== undefined) compactPack[name] = sourcePack[name]
  }

  if (Array.isArray(sourcePack.cells)) {
    compactPack.cells = sourcePack.cells.map(asRecord).map((cell) => pickKeys(cell, [
      'i', 'c', 'p', 'g', 'h', 'area', 'f', 't', 'haven', 'harbor',
      'biome', 'pop', 'culture', 'burg', 'routes', 'state', 'religion', 'province',
      'good', 'market', 'development', 'prosperity', 'r',
    ]))
  }

  const compactGridCells = Array.isArray(sourceGrid.cells)
    ? sourceGrid.cells.map(asRecord).map((cell) => pickKeys(cell, ['i', 'temp', 'prec']))
    : []

  return {
    info: source.info,
    settings: source.settings,
    mapCoordinates: source.mapCoordinates,
    pack: compactPack,
    ...(compactGridCells.length ? { grid: { cells: compactGridCells } } : {}),
  }
}

const sourceInfo = (data: GenericRecord) => asRecord(data.info)

const buildAliasesAfterReplace = (previous: StoredWorld, nextData: GenericRecord) => {
  const aliases: Record<string, string[]> = { ...previous.aliases }
  const previousRows = new Map(getEntityRows(previous).map((item) => [item.key, item]))
  const tempWorld: StoredWorld = { ...previous, data: nextData, aliases }
  for (const next of getEntityRows(tempWorld)) {
    const old = previousRows.get(next.key)
    if (!old || old.name === next.name) continue
    const values = new Set([...(aliases[next.key] ?? []), old.name, ...old.aliases])
    values.delete(next.name)
    aliases[next.key] = [...values]
  }
  return aliases
}

export const importAzgaarJsonFile = async (
  file: File,
  replaceWorldId?: string | null,
): Promise<MapWorldSummary> => {
  const sourceData = validateAzgaarJson(JSON.parse(await file.text()))
  const info = sourceInfo(sourceData)
  const data = compactAzgaarData(sourceData)
  const previous = replaceWorldId ? await getWorld(replaceWorldId) : undefined
  const id = previous?.id ?? globalThis.crypto?.randomUUID?.() ?? `world-${Date.now()}`
  const name = typeof info.mapName === 'string' && info.mapName.trim()
    ? info.mapName.trim()
    : file.name.replace(/\.json$/iu, '')
  const grid = gridOf(data)
  const climateReady = Array.isArray(asRecord(grid).cells) && Array.isArray(asRecord(packOf(data)).cells)
  const world: StoredWorld = {
    id,
    name,
    sourceMapId: info.mapId == null ? null : String(info.mapId),
    seed: info.seed == null ? null : String(info.seed),
    importedAt: new Date().toISOString(),
    exportedAt: typeof info.exportedAt === 'string' ? info.exportedAt : null,
    climateReady,
    counts: countEntities(data),
    veyrBirthDraft: previous?.veyrBirthDraft ?? null,
    veyrBirth: previous?.veyrBirth ?? null,
    semanticIndex: '',
    semanticIndexUpdatedAt: null,
    semanticIndexModel: null,
    aliases: previous ? buildAliasesAfterReplace(previous, data) : {},
    data,
  }
  await putWorld(world)
  setActiveMapWorldId(id)
  if (getMapEyeMode() === 'off') setMapEyeMode('auto')
  return toWorldSummary(world)
}

export const searchMapEntitiesForUi = async (query: string, limit = 24): Promise<MapEntityHit[]> => {
  const worldId = getActiveMapWorldId()
  if (!worldId) return []
  const world = await getWorld(worldId)
  if (!world) return []
  const needle = normalize(query)
  const rows = getEntityRows(world)
  if (!needle) return rows.slice(0, limit)
  return rows
    .map((row) => {
      const names = [row.name, ...row.aliases].map(normalize)
      const exact = names.some((name) => name === needle)
      const starts = names.some((name) => name.startsWith(needle))
      const contains = names.some((name) => name.includes(needle) || needle.includes(name))
      return { row, score: exact ? 3 : starts ? 2 : contains ? 1 : 0 }
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.row.name.localeCompare(b.row.name))
    .slice(0, limit)
    .map((item) => item.row)
}

const getLoreRows = async (worldId: string, entityKeyValue: string) => {
  const db = await openDb()
  return new Promise<StoredLore[]>((resolve, reject) => {
    const tx = db.transaction(LORE_STORE, 'readonly')
    const index = tx.objectStore(LORE_STORE).index('entityKey')
    const request = index.getAll(IDBKeyRange.only([worldId, entityKeyValue]))
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('读取地图设定失败'))
    tx.oncomplete = () => db.close()
  })
}

export const loadMapEntityLore = async (
  entityKeyValue: string,
  scope: 'world' | 'session' = 'world',
  scopeId = '',
  worldIdOverride?: string | null,
) => {
  const worldId = worldIdOverride ?? getActiveMapWorldId()
  if (!worldId) return ''
  const rows = await getLoreRows(worldId, entityKeyValue)
  return rows.find((row) => row.scope === scope && row.scopeId === scopeId)?.content ?? ''
}

export const saveMapEntityLore = async (
  entityKeyValue: string,
  content: string,
  scope: 'world' | 'session' = 'world',
  scopeId = '',
  worldIdOverride?: string | null,
) => {
  const worldId = worldIdOverride ?? getActiveMapWorldId()
  if (!worldId) throw new Error('先选择一个地图世界')
  const row: StoredLore = {
    key: `${worldId}|${entityKeyValue}|${scope}|${scopeId}`,
    worldId,
    entityKey: entityKeyValue,
    scope,
    scopeId,
    content: content.trim(),
    updatedAt: new Date().toISOString(),
  }
  await withStore<IDBValidKey>(LORE_STORE, 'readwrite', (store) => store.put(row))
  window.dispatchEvent(new CustomEvent('veyr-map-atlas-changed'))
}


export type MapLoreIndexItem = {
  entityKey: string
  entityName: string
  entityType: string
  scope: 'world' | 'session'
  scopeId: string
  content: string
  updatedAt: string
}

export const loadMapLoreIndex = async (
  worldIdOverride?: string | null,
  scope?: 'world' | 'session',
  scopeId?: string,
): Promise<MapLoreIndexItem[]> => {
  const worldId = worldIdOverride ?? getActiveMapWorldId()
  if (!worldId) return []
  const db = await openDb()
  const rows = await new Promise<StoredLore[]>((resolve, reject) => {
    const tx = db.transaction(LORE_STORE, 'readonly')
    const index = tx.objectStore(LORE_STORE).index('worldId')
    const request = index.getAll(IDBKeyRange.only(worldId))
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('读取地图设定索引失败'))
    tx.oncomplete = () => db.close()
  })
  const world = await getWorld(worldId)
  const entities = world ? new Map(getEntityRows(world).map((item) => [item.key, item])) : new Map<string, MapEntityHit>()
  return rows
    .filter((row) => (!scope || row.scope === scope) && (scopeId === undefined || row.scopeId === scopeId))
    .map((row) => {
      const entity = entities.get(row.entityKey)
      return {
        entityKey: row.entityKey,
        entityName: row.entityKey === WORLD_ROOT_ENTITY_KEY ? (world?.name ?? '整张世界') : (entity?.name ?? row.entityKey),
        entityType: row.entityKey === WORLD_ROOT_ENTITY_KEY ? 'world' : (entity?.type ?? 'unknown'),
        scope: row.scope,
        scopeId: row.scopeId,
        content: row.content,
        updatedAt: row.updatedAt,
      }
    })
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
}

const findEntity = (world: StoredWorld, query: string): MapEntityHit | null => {
  const needle = normalize(query)
  if (!needle) return null
  const scored = getEntityRows(world)
    .map((row) => {
      const names = [row.name, ...row.aliases].map(normalize)
      const exact = names.some((name) => name === needle)
      const starts = names.some((name) => name.startsWith(needle))
      const contains = names.some((name) => name.includes(needle) || needle.includes(name))
      return { row, score: exact ? 3 : starts ? 2 : contains ? 1 : 0 }
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
  return scored[0]?.row ?? null
}

const rowForEntity = (world: StoredWorld, hit: MapEntityHit): GenericRecord | null => {
  const collectionName = ENTITY_COLLECTIONS.find(([type]) => type === hit.type)?.[1]
  if (!collectionName) return null
  return collection(world.data, collectionName).find((row) => readId(row) === hit.id) ?? null
}

const nameById = (world: StoredWorld, type: MapEntityType, idValue: unknown) => {
  if (idValue == null) return null
  const id = String(idValue)
  return getEntityRows(world).find((row) => row.type === type && row.id === id)?.name ?? null
}

const randomIndex = (length: number) => {
  if (length <= 1) return 0
  const values = new Uint32Array(1)
  globalThis.crypto?.getRandomValues?.(values)
  return values[0] % length
}

const auxiliaryNamedRows = (world: StoredWorld, names: string[]) => {
  const pack = packOf(world.data)
  for (const name of names) {
    const rows = asArray(pack[name]).map(asRecord).filter((row) => readName(row))
    if (rows.length) return rows
  }
  return [] as GenericRecord[]
}

export const loadMapBurgOptions = async (worldId: string): Promise<MapBurgOption[]> => {
  const world = await getWorld(worldId)
  if (!world) return []
  return collection(world.data, 'burgs')
    .filter((row) => readId(row) && readName(row))
    .map((row) => {
      const cell = asArray(packOf(world.data).cells).map(asRecord)
        .find((candidate) => String(candidate.i) === String(row.cell))
      return {
        id: readId(row),
        name: readName(row),
        stateName: nameById(world, 'state', row.state ?? cell?.state),
        cultureName: nameById(world, 'culture', row.culture ?? cell?.culture),
      }
    })
    .sort((left, right) => left.name.localeCompare(right.name))
}

export const rollMapVeyrBirth = async (worldId: string): Promise<MapVeyrBirth> => {
  const world = await getWorld(worldId)
  if (!world) throw new Error('当前幻想地图已经不存在。')
  const burgs = collection(world.data, 'burgs').filter((row) => readId(row) && readName(row))
  if (!burgs.length) throw new Error('这张地图没有可用于维尔诞生的城市。')
  const city = burgs[randomIndex(burgs.length)]
  const cityCell = asArray(packOf(world.data).cells).map(asRecord)
    .find((candidate) => String(candidate.i) === String(city.cell))
  const speciesRows = auxiliaryNamedRows(world, ['species', 'races'])
  const citySpeciesId = city.species ?? city.race ?? cityCell?.species ?? cityCell?.race
  const matchedSpecies = citySpeciesId == null
    ? null
    : speciesRows.find((row) => String(row.i ?? row.id) === String(citySpeciesId)) ?? null
  const species = matchedSpecies ?? (speciesRows.length ? speciesRows[randomIndex(speciesRows.length)] : null)
  const cultureName = nameById(world, 'culture', city.culture ?? cityCell?.culture)
    ?? getEntityRows(world).find((row) => row.type === 'culture')?.name
    ?? '未标注文化'
  const draft: MapVeyrBirth = {
    originKind: species ? 'species' : 'culture',
    originName: species ? readName(species) : cultureName,
    cityId: readId(city),
    cityName: readName(city),
    stateName: nameById(world, 'state', city.state ?? cityCell?.state),
    rolledAt: new Date().toISOString(),
    acceptedAt: null,
  }
  world.veyrBirthDraft = draft
  await putWorld(world)
  window.dispatchEvent(new CustomEvent('veyr-map-atlas-changed'))
  return draft
}

export const acceptMapVeyrBirth = async (worldId: string): Promise<MapVeyrBirth> => {
  const world = await getWorld(worldId)
  if (!world) throw new Error('当前幻想地图已经不存在。')
  if (!world.veyrBirthDraft) throw new Error('先骰一次维尔诞生。')
  const accepted = { ...world.veyrBirthDraft, acceptedAt: new Date().toISOString() }
  world.veyrBirth = accepted
  world.veyrBirthDraft = accepted
  await putWorld(world)
  window.dispatchEvent(new CustomEvent('veyr-map-atlas-changed'))
  return accepted
}

export const saveMapAtlasSemanticIndex = async (
  worldId: string,
  content: string,
  modelLabel: string,
) => {
  const world = await getWorld(worldId)
  if (!world) throw new Error('当前幻想地图已经不存在。')
  world.semanticIndex = content.trim()
  world.semanticIndexUpdatedAt = new Date().toISOString()
  world.semanticIndexModel = modelLabel.trim() || null
  await putWorld(world)
  window.dispatchEvent(new CustomEvent('veyr-map-atlas-changed'))
}

export const buildMapAtlasWorkerPacket = async (worldId: string): Promise<string> => {
  const world = await getWorld(worldId)
  if (!world) throw new Error('当前幻想地图已经不存在。')
  const rows = getEntityRows(world)
  const states = rows.filter((row) => row.type === 'state').map((row) => row.name)
  const cultures = rows.filter((row) => row.type === 'culture').map((row) => row.name)
  const religions = rows.filter((row) => row.type === 'religion').map((row) => row.name)
  const burgs = collection(world.data, 'burgs')
    .filter((row) => readName(row))
    .map((row) => ({
      name: readName(row),
      population: Number(row.population ?? 0) || 0,
      state: nameById(world, 'state', row.state),
      culture: nameById(world, 'culture', row.culture),
      port: Boolean(row.port),
      capital: Boolean(row.capital),
    }))
    .sort((left, right) => right.population - left.population)
    .slice(0, 30)
  let macro = ''
  if (world.climateReady) {
    const scope = resolveScopeCells(world, world.name)
    if (scope) {
      const { analyzeMapAtlasScope } = await loadMapAtlasMacro()
      macro = analyzeMapAtlasScope(world.data, scope.label, scope.cells, 'overview')
    }
  }
  return [
    `世界：${world.name}`,
    `规模：国家 ${states.length}；城市 ${world.counts.burg ?? 0}；河流 ${world.counts.river ?? 0}；道路 ${world.counts.route ?? 0}`,
    states.length ? `国家：${states.slice(0, 60).join('、')}` : '',
    cultures.length ? `文化：${cultures.slice(0, 60).join('、')}` : '',
    religions.length ? `宗教：${religions.slice(0, 40).join('、')}` : '',
    burgs.length
      ? `主要城市：\n${burgs.map((row) => `- ${row.name}｜国家=${row.state ?? '—'}｜文化=${row.culture ?? '—'}｜人口≈${Math.round(row.population)}${row.capital ? '｜首都' : ''}${row.port ? '｜港口' : ''}`).join('\n')}`
      : '',
    macro,
  ].filter(Boolean).join('\n')
}

const narratorContext = (world: StoredWorld, sessionId: string) => {
  const birth = world.veyrBirth
  if (!birth) return ''
  const presence = sessionId ? getMapVeyrPresence(world.id, sessionId).current : null
  const originLabel = birth.originKind === 'species' ? '种族' : '文化出身'
  return `维尔说书人：${originLabel}=${birth.originName}；出生城=${birth.cityName}${birth.stateName ? `（${birth.stateName}）` : ''}；当前位置=${presence?.cityName ?? '未指定'}；身份从 ${birth.acceptedAt ?? birth.rolledAt} 起生效。`
}

const COMPACT_TOOL_LABELS: Record<string, string> = {
  world: '世界',
  mode: '模式',
  matched: '命中',
  shared: '共同',
  states: '国家',
  cultures: '文化',
  religions: '宗教',
  continents: '大陆',
  counts: '数量',
  climateReady: 'Full',
  importedAt: '导入',
  results: '结果',
  scopes: '范围',
  anchors: '锚点',
  related: '关联',
  semanticIndex: '语义索引',
  veyrNarrator: '维尔',
}

const compactToolValue = (value: unknown, depth = 0): string => {
  if (value == null || value === '' || value === false) return ''
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) {
    const primitives = value.every((item) => item == null || ['string', 'number', 'boolean'].includes(typeof item))
    if (primitives) return value.filter((item) => item != null && item !== '').map(String).join('、')
    return value.map((item) => compactToolValue(item, depth + 1)).filter(Boolean).join('\n')
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .map(([key, raw]) => {
        const rendered = compactToolValue(raw, depth + 1)
        if (!rendered) return ''
        const label = COMPACT_TOOL_LABELS[key] ?? key
        const multiline = rendered.includes('\n')
        return multiline ? `${label}：\n${rendered}` : `${label}=${rendered}`
      })
      .filter(Boolean)
    return entries.join(depth > 0 ? '；' : '\n')
  }
  return ''
}

const compactEntity = async (world: StoredWorld, hit: MapEntityHit, sessionId: string) => {
  const row = rowForEntity(world, hit) ?? {}
  const result: Record<string, unknown> = {
    type: hit.type,
    id: hit.id,
    name: hit.name,
    ...(hit.aliases.length ? { aliases: hit.aliases } : {}),
    ...(typeof row.note === 'string' && row.note.trim() ? { mapNote: row.note.trim() } : {}),
    ...(Array.isArray(row.tags) && row.tags.length ? { mapTags: row.tags } : {}),
  }
  if (hit.type === 'burg') {
    const burgCell = asArray(packOf(world.data).cells)
      .map(asRecord)
      .find((cell) => String(cell.i) === String(row.cell))
    Object.assign(result, {
      state: nameById(world, 'state', row.state ?? burgCell?.state),
      province: nameById(world, 'province', burgCell?.province),
      culture: nameById(world, 'culture', row.culture ?? burgCell?.culture),
      religion: nameById(world, 'religion', burgCell?.religion),
      feature: nameById(world, 'feature', row.feature ?? burgCell?.f),
      population: row.population ?? null,
      capital: Boolean(row.capital),
      port: Boolean(row.port),
      citadel: Boolean(row.citadel),
      walls: Boolean(row.walls),
    })
  } else if (hit.type === 'state') {
    Object.assign(result, {
      form: row.formName ?? row.form ?? null,
      capital: nameById(world, 'burg', row.capital),
      culture: nameById(world, 'culture', row.culture),
      expansionism: row.expansionism ?? null,
      diplomacy: row.diplomacy ?? null,
    })
  } else if (hit.type === 'feature') {
    Object.assign(result, {
      subtype: row.subtype ?? null,
      land: row.land ?? null,
      area: row.area ?? null,
      cells: row.cells ?? null,
    })
  } else {
    for (const key of ['type', 'form', 'culture', 'religion', 'state', 'province', 'length', 'area', 'note', 'tags']) {
      if (row[key] != null) result[key] = row[key]
    }
  }
  const loreRows = await getLoreRows(world.id, hit.key)
  const worldLore = loreRows.find((item) => item.scope === 'world' && item.scopeId === '')?.content
  const sessionLore = loreRows.find((item) => item.scope === 'session' && item.scopeId === sessionId)?.content
  if (worldLore) result.worldLore = worldLore
  if (sessionLore) result.storyState = sessionLore
  return result
}

const percentile = (sorted: number[], p: number) => {
  if (!sorted.length) return null
  const index = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)))
  return sorted[index]
}

const mean = (values: number[]) =>
  values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null

const climateForCells = (world: StoredWorld, cells: GenericRecord[]) => {
  const gridCells = asArray(gridOf(world.data).cells).map(asRecord)
  const gridById = new Map(gridCells.map((cell) => [String(cell.i), cell]))
  const samples = cells
    .map((cell) => gridById.get(String(cell.g)))
    .filter((cell): cell is GenericRecord => Boolean(cell))
  const precipitation = samples.map((cell) => Number(cell.prec) * 100).filter(Number.isFinite)
  const temperature = samples.map((cell) => Number(cell.temp)).filter(Number.isFinite)
  if (!precipitation.length && !temperature.length) return null

  const packCells = cells.filter((cell) => Array.isArray(cell.p))
  const xs = packCells.map((cell) => Number((cell.p as unknown[])[0])).filter(Number.isFinite)
  const ys = packCells.map((cell) => Number((cell.p as unknown[])[1])).filter(Number.isFinite)
  const midX = mean(xs) ?? 0
  const midY = mean(ys) ?? 0
  const directional = new Map<string, number[]>()
  for (const cell of packCells) {
    const p = cell.p as unknown[]
    const x = Number(p[0]), y = Number(p[1])
    const gridCell = gridById.get(String(cell.g))
    const prec = Number(gridCell?.prec) * 100
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(prec)) continue
    const horizontal = x < midX ? 'west' : 'east'
    const vertical = y < midY ? 'north' : 'south'
    const key = `${vertical}-${horizontal}`
    const values = directional.get(key) ?? []
    values.push(prec)
    directional.set(key, values)
  }
  const directionMeans = [...directional.entries()]
    .map(([direction, values]) => ({ direction, mean: mean(values) ?? 0, samples: values.length }))
    .filter((item) => item.samples >= 2)
    .sort((a, b) => b.mean - a.mean)

  const minX = xs.length ? Math.min(...xs) : 0
  const maxX = xs.length ? Math.max(...xs) : 0
  const minY = ys.length ? Math.min(...ys) : 0
  const maxY = ys.length ? Math.max(...ys) : 0
  const spanX = Math.max(1, maxX - minX)
  const spanY = Math.max(1, maxY - minY)
  const rowNames = ['north', 'central', 'south'] as const
  const colNames = ['west', 'central', 'east'] as const
  const sectors = new Map<string, number[]>()
  for (const cell of packCells) {
    const p = cell.p as unknown[]
    const x = Number(p[0]), y = Number(p[1])
    const gridCell = gridById.get(String(cell.g))
    const prec = Number(gridCell?.prec) * 100
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(prec)) continue
    const col = Math.min(2, Math.max(0, Math.floor(((x - minX) / spanX) * 3)))
    const row = Math.min(2, Math.max(0, Math.floor(((y - minY) / spanY) * 3)))
    const key = rowNames[row] === 'central' && colNames[col] === 'central'
      ? 'center'
      : rowNames[row] === 'central'
        ? colNames[col]
        : colNames[col] === 'central'
          ? rowNames[row]
          : `${rowNames[row]}-${colNames[col]}`
    const values = sectors.get(key) ?? []
    values.push(prec)
    sectors.set(key, values)
  }
  const sectorMeans = [...sectors.entries()]
    .map(([sector, values]) => ({ sector, mean: Math.round((mean(values) ?? 0) * 10) / 10, samples: values.length }))
    .filter((item) => item.samples >= 2)
    .sort((a, b) => b.mean - a.mean)

  const pSorted = [...precipitation].sort((a, b) => a - b)
  const tSorted = [...temperature].sort((a, b) => a - b)
  const biomeCounts = new Map<string, number>()
  const biomeRows = collection(world.data, 'biomes')
  for (const cell of cells) {
    const id = Number(cell.biome)
    const biomeName = readName(biomeRows.find((row) => Number(row.i) === id) ?? {})
      || (id >= 0 ? `biome-${id}` : '')
    if (biomeName) biomeCounts.set(biomeName, (biomeCounts.get(biomeName) ?? 0) + 1)
  }

  return {
    sampleCells: samples.length,
    precipitation: precipitation.length ? {
      scale: 'annual precipitation in millimetres (Azgaar grid.prec × 100)',
      mean: Math.round((mean(precipitation) ?? 0) * 10) / 10,
      q25: percentile(pSorted, 0.25),
      median: percentile(pSorted, 0.5),
      q75: percentile(pSorted, 0.75),
      min: pSorted[0],
      max: pSorted[pSorted.length - 1],
      wettestDirection: directionMeans[0]?.direction ?? null,
      driestDirection: directionMeans[directionMeans.length - 1]?.direction ?? null,
      spatialPattern: sectorMeans.length ? {
        grid3x3: Object.fromEntries(sectorMeans.map((item) => [item.sector, item.mean])),
        wettestSectors: sectorMeans.slice(0, 3),
        driestSectors: [...sectorMeans].reverse().slice(0, 3),
        contrast: Math.round(((sectorMeans[0]?.mean ?? 0) - (sectorMeans[sectorMeans.length - 1]?.mean ?? 0)) * 10) / 10,
      } : null,
    } : null,
    temperature: temperature.length ? {
      mean: Math.round((mean(temperature) ?? 0) * 10) / 10,
      q25: percentile(tSorted, 0.25),
      median: percentile(tSorted, 0.5),
      q75: percentile(tSorted, 0.75),
      min: tSorted[0],
      max: tSorted[tSorted.length - 1],
    } : null,
    dominantBiomes: [...biomeCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([name, count]) => ({ name, cells: count })),
  }
}

const resolveScopeCells = (world: StoredWorld, target?: string): { label: string; cells: GenericRecord[] } | null => {
  const cells = asArray(packOf(world.data).cells).map(asRecord)
  if (!cells.length) return null
  if (!target || normalize(target) === 'world' || normalize(target) === normalize(world.name)) {
    return { label: world.name, cells: cells.filter((cell) => Number(cell.h) >= 20) }
  }
  const hit = findEntity(world, target)
  if (!hit) return null
  if (hit.type === 'state') {
    return { label: hit.name, cells: cells.filter((cell) => String(cell.state) === hit.id && Number(cell.h) >= 20) }
  }
  if (hit.type === 'feature') {
    return { label: hit.name, cells: cells.filter((cell) => String(cell.f) === hit.id && Number(cell.h) >= 20) }
  }
  if (hit.type === 'burg') {
    const center = cells.find((cell) => String(cell.burg) === hit.id)
    if (!center) return { label: hit.name, cells: [] }
    const ids = new Set<string>([String(center.i), ...asArray(center.c).map(String)])
    for (const cell of cells) {
      if (ids.has(String(cell.i))) {
        for (const neighbor of asArray(cell.c)) ids.add(String(neighbor))
      }
    }
    return { label: `${hit.name}及近邻`, cells: cells.filter((cell) => ids.has(String(cell.i)) && Number(cell.h) >= 20) }
  }
  return null
}

const scopeSummary = async (world: StoredWorld, target: string, sessionId: string) => {
  const hit = findEntity(world, target)
  const scope = resolveScopeCells(world, target)

  // Minimal JSON intentionally has no pack/grid cells. Keep political/entity scope useful
  // and add physical/climate detail automatically when a Full JSON snapshot replaces it.
  if (!scope) {
    const normalizedTarget = normalize(target)
    const isWholeWorld = !target || normalizedTarget === 'world' || normalizedTarget === normalize(world.name)
    const stateHit = hit?.type === 'state' ? hit : null
    if (!isWholeWorld && !stateHit) {
      return { target, error: '这个范围需要 Full JSON 才能可靠确定边界；城市/国家实体本身仍可用 read/compare 读取。' }
    }

    const stateIds = stateHit ? new Set([stateHit.id]) : new Set(
      getEntityRows(world).filter((item) => item.type === 'state').map((item) => item.id),
    )
    const burgRows = collection(world.data, 'burgs')
      .filter((row) => !stateHit || stateIds.has(String(row.state)))
      .sort((a, b) => Number(b.population ?? 0) - Number(a.population ?? 0))
    const cultureCounts = new Map<string, number>()
    const religionCounts = new Map<string, number>()
    for (const row of burgRows) {
      const culture = String(row.culture ?? '0')
      const religion = String(row.religion ?? '0')
      if (culture !== '0') cultureCounts.set(culture, (cultureCounts.get(culture) ?? 0) + 1)
      if (religion !== '0') religionCounts.set(religion, (religionCounts.get(religion) ?? 0) + 1)
    }
    const namedCounts = (counts: Map<string, number>, type: MapEntityType) =>
      [...counts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([id, burgCount]) => ({ name: nameById(world, type, id) ?? `${type}-${id}`, burgs: burgCount }))

    const rootWorldLore = await loadMapEntityLore(WORLD_ROOT_ENTITY_KEY, 'world', '', world.id)
    const rootStoryState = await loadMapEntityLore(WORLD_ROOT_ENTITY_KEY, 'session', sessionId, world.id)
    const anchor = stateHit
      ? await compactEntity(world, stateHit, sessionId)
      : {
          type: 'world',
          name: world.name,
          ...(rootWorldLore ? { worldLore: rootWorldLore } : {}),
          ...(rootStoryState ? { storyState: rootStoryState } : {}),
        }

    return {
      scope: stateHit?.name ?? world.name,
      anchor,
      detailLevel: 'minimal-entity',
      stateCount: stateIds.size,
      states: [...stateIds].slice(0, 40).map((id) => nameById(world, 'state', id)).filter(Boolean),
      burgCount: burgRows.length,
      majorBurgs: burgRows.slice(0, 12).map((row) => ({
        name: readName(row),
        population: row.population ?? null,
        capital: Boolean(row.capital),
        port: Boolean(row.port),
        state: nameById(world, 'state', row.state),
      })),
      dominantCultures: namedCounts(cultureCounts, 'culture'),
      dominantReligions: namedCounts(religionCounts, 'religion'),
      climate: null,
      climateNote: 'Minimal JSON 没有逐格气候；替换为同一世界的 Full JSON 后会自动增加气候与空间分布，Veyr lore 保留。',
    }
  }

  const cells = scope.cells
  const idsFor = (key: string) => new Set(
    cells.map((cell) => String(cell[key] ?? '0')).filter((id) => id !== '0' && id !== ''),
  )
  const stateIds = idsFor('state')
  const burgIds = idsFor('burg')
  const riverIds = idsFor('r')
  const routeIds = new Set<string>()
  for (const cell of cells) {
    for (const value of asArray(cell.routes)) {
      const id = typeof value === 'object' && value !== null
        ? String((value as GenericRecord).route ?? (value as GenericRecord).i ?? '')
        : String(value ?? '')
      if (id && id !== '0') routeIds.add(id)
    }
  }

  const countBy = (key: string) => {
    const counts = new Map<string, number>()
    for (const cell of cells) {
      const id = String(cell[key] ?? '0')
      if (!id || id === '0') continue
      counts.set(id, (counts.get(id) ?? 0) + 1)
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1])
  }

  const namedDistribution = (key: string, type: MapEntityType, max = 8) =>
    countBy(key).slice(0, max).map(([id, cellCount]) => ({
      name: nameById(world, type, id) ?? `${type}-${id}`,
      cells: cellCount,
    }))

  const burgRows = collection(world.data, 'burgs')
    .filter((row) => burgIds.has(readId(row)))
    .sort((a, b) => Number(b.population ?? 0) - Number(a.population ?? 0))
    .slice(0, 12)
    .map((row) => ({
      name: readName(row),
      population: row.population ?? null,
      capital: Boolean(row.capital),
      port: Boolean(row.port),
      state: nameById(world, 'state', row.state),
    }))

  const rootWorldLore = await loadMapEntityLore(WORLD_ROOT_ENTITY_KEY, 'world', '', world.id)
  const rootStoryState = await loadMapEntityLore(WORLD_ROOT_ENTITY_KEY, 'session', sessionId, world.id)
  const anchor = hit
    ? await compactEntity(world, hit, sessionId)
    : {
        type: 'world',
        name: world.name,
        ...(rootWorldLore ? { worldLore: rootWorldLore } : {}),
        ...(rootStoryState ? { storyState: rootStoryState } : {}),
      }
  return {
    scope: scope.label,
    anchor,
    detailLevel: 'full-spatial',
    landCells: cells.length,
    states: [...stateIds].slice(0, 40).map((id) => nameById(world, 'state', id)).filter(Boolean),
    stateCount: stateIds.size,
    burgCount: burgIds.size,
    majorBurgs: burgRows,
    dominantCultures: namedDistribution('culture', 'culture'),
    dominantReligions: namedDistribution('religion', 'religion'),
    riverCount: riverIds.size,
    routeCount: routeIds.size,
    climate: world.climateReady ? climateForCells(world, cells) : null,
  }
}

const continentHits = (world: StoredWorld) =>
  collection(world.data, 'features')
    .filter((row) => row.land === true && row.subtype === 'continent')
    .map((row) => findEntity(world, readName(row)))
    .filter((item): item is MapEntityHit => Boolean(item))

const overview = (world: StoredWorld, sessionId: string) => ({
  world: world.name,
  importedAt: world.importedAt,
  climateReady: world.climateReady,
  counts: world.counts,
  continents: continentHits(world).map((item) => item.name),
  states: getEntityRows(world).filter((item) => item.type === 'state').slice(0, 24).map((item) => item.name),
  ...(world.semanticIndex ? { semanticIndex: world.semanticIndex } : {}),
  ...(narratorContext(world, sessionId) ? { veyrNarrator: narratorContext(world, sessionId) } : {}),
})

const discoverRelated = async (world: StoredWorld, targets: MapEntityHit[], sessionId: string, limit: number) => {
  const all = getEntityRows(world)
  const targetRows = targets.map((hit) => ({ hit, row: rowForEntity(world, hit) ?? {} }))
  const scores = new Map<string, number>()
  for (const candidate of all) {
    if (targets.some((target) => target.key === candidate.key)) continue
    const row = rowForEntity(world, candidate) ?? {}
    let score = 0
    for (const target of targetRows) {
      if (row.state != null && row.state === target.row.state) score += 4
      if (row.province != null && row.province === target.row.province) score += 3
      if (row.culture != null && row.culture === target.row.culture) score += 2
      if (row.religion != null && row.religion === target.row.religion) score += 2
    }
    if (score > 0 && (candidate.type === 'marker' || candidate.type === 'river' || candidate.type === 'route')) {
      score += 1
    }
    if (score > 0) scores.set(candidate.key, score)
  }
  const picked = [...scores.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([key]) => all.find((item) => item.key === key))
    .filter((item): item is MapEntityHit => Boolean(item))
  return Promise.all(picked.map((hit) => compactEntity(world, hit, sessionId)))
}

export const shouldExposeMapAtlasTool = async (text: string, sessionId?: string): Promise<boolean> => {
  const mode = getMapEyeMode()
  if (mode === 'off') return false
  const worldId = getMapWorldIdForSession(sessionId)
  if (!worldId) return false
  if (mode === 'explore') return true
  if (/(?:地图|大陆|国家|哪国|各国|城市|城镇|村|港口|边境|路线|道路|河流|山脉|地形|气候|降水|雨量|温度|湿润|干燥|人口|城市化|文化|宗教|贸易|市场|经济|财政|国库|军队|兵力|旅行|行军|逃|附近|多远|经过)/u.test(text)) {
    return true
  }
  const world = await getWorld(worldId)
  if (!world) return false
  const normalizedText = normalize(text)
  return getEntityRows(world).some((row) =>
    [row.name, ...row.aliases].some((name) => {
      const token = normalize(name)
      return token.length >= 2 && normalizedText.includes(token)
    }),
  )
}

export const createMapAtlasTool = (): McpToolDefinition => ({
  type: 'function',
  function: {
    name: MAP_ATLAS_TOOL_NAME,
    description: '读取当前 Veyr 本地幻想地图。可一次读取或比较最多 8 个实体；analyze 会在浏览器本地先统计气候/地形/人口/社会/政治经济/交通/故事数据，只把压缩结论送回模型；rank 可在世界或大陆内逐国本地计算排名。地图只读，优先批量查询。',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['overview', 'scope', 'read', 'compare', 'climate', 'analyze', 'rank', 'discover'],
          description: 'overview 看目录；scope 读取范围实体摘要；read/compare 批量实体；climate 详细气候；analyze 本地宏观统计；rank 范围内逐国排名；discover 找叙事关联。',
        },
        targets: {
          type: 'array',
          items: { type: 'string' },
          maxItems: 8,
          description: '实体名数组，一次最多 8 个。climate 可用世界名、国家名、大陆名或城市名。',
        },
        focus: {
          type: 'string',
          enum: ['overview', 'climate', 'terrain', 'population', 'society', 'politics', 'economy', 'transport', 'story', 'setting'],
          description: 'analyze/rank/compare 的关注面。省略时为 overview；问降水只选 climate，避免无关宏观数据进入上下文。',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 12,
          description: 'discover 最多返回多少个关联实体。',
        },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
})

export const callMapAtlasTool = async (
  argumentsText: string,
  sessionId: string,
): Promise<McpToolCallResult> => {
  try {
    const worldId = getMapWorldIdForSession(sessionId)
    if (!worldId) return { ok: false, text: '当前没有启用的幻想地图。' }
    const world = await getWorld(worldId)
    if (!world) return { ok: false, text: '当前幻想地图已经不存在，请在地图工作台重新选择。' }
    const parsed = argumentsText.trim() ? JSON.parse(argumentsText) as { action?: unknown; targets?: unknown; focus?: unknown; limit?: unknown } : {}
    const action = typeof parsed.action === 'string' ? parsed.action : ''
    const allowedFocus = new Set<MapAtlasMacroFocus>([
      'overview', 'climate', 'terrain', 'population', 'society',
      'politics', 'economy', 'transport', 'story', 'setting',
    ])
    const focus = typeof parsed.focus === 'string' && allowedFocus.has(parsed.focus as MapAtlasMacroFocus)
      ? parsed.focus as MapAtlasMacroFocus
      : 'overview'
    const targets = Array.isArray(parsed.targets)
      ? parsed.targets.filter((item): item is string => typeof item === 'string' && Boolean(item.trim())).slice(0, 8)
      : []
    const limit = Math.min(12, Math.max(1, Number(parsed.limit) || (getMapEyeMode() === 'explore' ? 6 : 4)))

    if (action === 'overview') {
      const worldLore = await loadMapEntityLore(WORLD_ROOT_ENTITY_KEY, 'world', '', world.id)
      const storyState = await loadMapEntityLore(WORLD_ROOT_ENTITY_KEY, 'session', sessionId, world.id)
      return {
        ok: true,
        text: compactToolValue({
          ...overview(world, sessionId),
          ...(worldLore ? { worldLore } : {}),
          ...(storyState ? { storyState } : {}),
        }),
      }
    }

    if (action === 'scope') {
      const wanted = targets.length ? targets : [world.name]
      const scopes = await Promise.all(wanted.map((target) => scopeSummary(world, target, sessionId)))
      return { ok: true, text: compactToolValue({ world: world.name, scopes, veyrNarrator: narratorContext(world, sessionId) }) }
    }

    if (action === 'analyze' || action === 'rank') {
      if (!world.climateReady) {
        return {
          ok: false,
          text: '宏观本地统计需要 Azgaar Full JSON 的 pack.cells / grid.cells。当前 Minimal JSON 仍可使用 read/compare/scope；用“替换地图”更新 Full JSON 时已有 lore 与别名会保留。',
        }
      }
      const { analyzeMapAtlasScope, rankMapAtlasStates } = await loadMapAtlasMacro()
      const wanted = (targets.length ? targets : [world.name]).slice(0, action === 'rank' ? 3 : 4)
      const blocks = wanted.map((target) => {
        const scope = resolveScopeCells(world, target)
        if (!scope) return `【${target}】没有找到可计算的世界/国家/大陆/城市近邻范围。`
        return action === 'rank'
          ? `【${scope.label}】\n${rankMapAtlasStates(world.data, scope.cells, focus)}`
          : analyzeMapAtlasScope(world.data, scope.label, scope.cells, focus)
      })
      return { ok: true, text: blocks.filter(Boolean).join('\n\n') }
    }

    if (action === 'climate') {
      if (!world.climateReady) {
        return {
          ok: false,
          text: '这份地图是 Minimal JSON，缺少 pack.cells / grid.cells，能读国家城市设定，但不能计算降水与温度。请在 Azgaar 导出 Full JSON 后用“替换地图”更新，已有 Veyr lore 不会被清掉。',
        }
      }
      const wanted = targets.length ? targets : [world.name]
      const results = wanted.map((target) => {
        const scope = resolveScopeCells(world, target)
        return scope ? { target, scope: scope.label, climate: climateForCells(world, scope.cells) } : { target, error: '未找到可计算的世界/国家/大陆/城市范围' }
      })
      return { ok: true, text: compactToolValue({ world: world.name, results, veyrNarrator: narratorContext(world, sessionId) }) }
    }

    const hits = targets
      .map((target) => findEntity(world, target))
      .filter((item): item is MapEntityHit => Boolean(item))
      .filter((item, index, list) => list.findIndex((other) => other.key === item.key) === index)
      .slice(0, 8)

    if (!hits.length) {
      return { ok: false, text: '没有命中地图实体。可以先用 overview 看国家/大陆，或换用地图中的真实名称。' }
    }

    const cards = await Promise.all(hits.map((hit) => compactEntity(world, hit, sessionId)))
    if (action === 'read' || action === 'compare') {
      const base = compactToolValue({
        world: world.name,
        matched: cards,
        shared: hits.length > 1 ? {
          states: [...new Set(cards.map((card) => card.state).filter(Boolean))],
          cultures: [...new Set(cards.map((card) => card.culture).filter(Boolean))],
          religions: [...new Set(cards.map((card) => card.religion).filter(Boolean))],
        } : undefined,
        veyrNarrator: narratorContext(world, sessionId),
      })
      if (action === 'compare') {
        const burgInputs: MapAtlasBurgInput[] = hits
          .filter((hit) => hit.type === 'burg')
          .map((hit) => ({ id: hit.id, name: hit.name, row: rowForEntity(world, hit) ?? {} }))
        const localComparison = burgInputs.length >= 2
          ? (await loadMapAtlasMacro()).compareMapAtlasBurgs(world.data, burgInputs, focus)
          : ''
        return { ok: true, text: [base, localComparison].filter(Boolean).join('\n\n') }
      }
      return { ok: true, text: base }
    }

    if (action === 'discover') {
      const related = await discoverRelated(world, hits, sessionId, limit)
      return { ok: true, text: compactToolValue({ world: world.name, anchors: cards, related, veyrNarrator: narratorContext(world, sessionId) }) }
    }

    return { ok: false, text: '未知地图操作。' }
  } catch (error) {
    return { ok: false, text: error instanceof Error ? error.message : String(error) }
  }
}


export const shouldExposeMapLoreWriteTool = (text: string, sessionId?: string) => {
  if (!getMapWorldIdForSession(sessionId)) return false
  return /(?:记到|写进|存到|保存到|加入|设为|定为).{0,10}(?:地图|世界正典|正典|当前剧情线|剧情线|地图记忆)|(?:记住|保存).{0,14}(?:这个城市|这个国家|这个世界|这张地图|地图设定|剧情状态|刚才(?:确定|定下)的设定)/u.test(text)
}

export const createMapLoreWriteTool = (): McpToolDefinition => ({
  type: 'function',
  function: {
    name: MAP_ATLAS_WRITE_TOOL_NAME,
    description: '仅在用户明确要求“记到地图 / 设为世界正典 / 记到当前剧情线”等情况下，把已经确认的设定写入当前会话绑定的幻想地图。不要把推测、备选方案或未确认内容写成正典。支持一次最多 8 条。',
    parameters: {
      type: 'object',
      properties: {
        entries: {
          type: 'array',
          maxItems: 8,
          items: {
            type: 'object',
            properties: {
              target: {
                type: 'string',
                description: '地图中的实体名；整张世界可写 world、世界名或“整张世界”。',
              },
              scope: {
                type: 'string',
                enum: ['world', 'session'],
                description: 'world=所有使用该地图的会话共享的世界正典；session=仅当前聊天/剧情线可见的剧情状态。',
              },
              content: {
                type: 'string',
                description: '要保存的已确认设定，简洁但保留关键事实。',
              },
              mode: {
                type: 'string',
                enum: ['append', 'replace'],
                description: '默认 append；只有用户明确要求覆盖旧设定时才用 replace。',
              },
            },
            required: ['target', 'scope', 'content'],
            additionalProperties: false,
          },
        },
      },
      required: ['entries'],
      additionalProperties: false,
    },
  },
})

export const callMapLoreWriteTool = async (
  argumentsText: string,
  sessionId: string,
): Promise<McpToolCallResult> => {
  try {
    const worldId = getMapWorldIdForSession(sessionId)
    if (!worldId) return { ok: false, text: '当前聊天没有可用的幻想地图。请先在地图工作台选择或绑定地图。' }
    const world = await getWorld(worldId)
    if (!world) return { ok: false, text: '当前聊天绑定的幻想地图已经不存在。' }
    const parsed = argumentsText.trim()
      ? JSON.parse(argumentsText) as { entries?: unknown }
      : {}
    const entries = Array.isArray(parsed.entries) ? parsed.entries.slice(0, 8) : []
    if (!entries.length) return { ok: false, text: '没有要保存的地图设定。' }

    const results: Array<Record<string, unknown>> = []
    for (const raw of entries) {
      const entry = asRecord(raw)
      const target = typeof entry.target === 'string' ? entry.target.trim() : ''
      const contentValue = typeof entry.content === 'string' ? entry.content.trim() : ''
      const scope = entry.scope === 'session' ? 'session' : 'world'
      const mode = entry.mode === 'replace' ? 'replace' : 'append'
      if (!target || !contentValue) {
        results.push({ target: target || null, ok: false, error: 'target/content 不能为空' })
        continue
      }

      const normalizedTarget = normalize(target)
      const isWorld = normalizedTarget === 'world'
        || normalizedTarget === '整张世界'
        || normalizedTarget === normalize(world.name)
      const hit = isWorld ? null : findEntity(world, target)
      if (!isWorld && !hit) {
        results.push({ target, ok: false, error: '未找到地图实体' })
        continue
      }

      const key = isWorld ? WORLD_ROOT_ENTITY_KEY : hit!.key
      const scopeId = scope === 'session' ? sessionId : ''
      const existing = await loadMapEntityLore(key, scope, scopeId, world.id)
      const next = mode === 'replace'
        ? contentValue
        : existing && !existing.includes(contentValue)
          ? `${existing.trim()}\n\n${contentValue}`
          : existing || contentValue
      await saveMapEntityLore(key, next, scope, scopeId, world.id)
      results.push({
        target: isWorld ? world.name : hit!.name,
        entityKey: key,
        scope,
        mode,
        ok: true,
      })
    }

    const saved = results.filter((row) => row.ok).length
    return {
      ok: saved > 0,
      text: JSON.stringify({
        world: world.name,
        saved,
        results,
        instruction: '这些内容已经写入本地地图记忆；后续读取对应实体时会自动叠加世界正典与当前会话剧情状态。',
      }),
    }
  } catch (error) {
    return { ok: false, text: error instanceof Error ? error.message : String(error) }
  }
}
