import type { MapEyeMode, MapSnapshot } from '../lib/mapLab'

const DB_NAME = 'veyr-map-lab'
const DB_VERSION = 1
const WORLD_STORE = 'worlds'
const LORE_STORE = 'lore'
const ACTIVE_WORLD_KEY = 'veyr.map-lab.active-world.v1'
const ACTIVE_SCOPE_KEY = 'veyr.map-lab.active-scope.v1'
const worldCache = new Map<string, MapWorldRecord>()

export type MapWorldMeta = {
  worldId: string
  name: string
  exportMode: MapSnapshot['exportMode']
  importedAt: string
  exportedAt?: string
  eyeMode: MapEyeMode
  entityCount: number
}

export type MapWorldRecord = {
  worldId: string
  snapshot: MapSnapshot
  eyeMode: MapEyeMode
  updatedAt: string
}

export type MapLoreScope = 'canon' | `story:${string}`

export type MapLoreRecord = {
  id: string
  worldId: string
  entityKey: string
  scope: MapLoreScope
  content: string
  aliases: string[]
  updatedAt: string
}

const openDb = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(WORLD_STORE)) {
        db.createObjectStore(WORLD_STORE, { keyPath: 'worldId' })
      }
      if (!db.objectStoreNames.contains(LORE_STORE)) {
        const store = db.createObjectStore(LORE_STORE, { keyPath: 'id' })
        store.createIndex('worldId', 'worldId', { unique: false })
        store.createIndex('entity', ['worldId', 'entityKey'], { unique: false })
        store.createIndex('scope', ['worldId', 'scope'], { unique: false })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('打开地图本地存储失败'))
  })

const requestValue = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('地图本地存储操作失败'))
  })

const withStore = async <T>(
  storeName: string,
  mode: IDBTransactionMode,
  handler: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> => {
  const db = await openDb()
  try {
    const transaction = db.transaction(storeName, mode)
    const result = await requestValue(handler(transaction.objectStore(storeName)))
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error ?? new Error('地图本地存储事务失败'))
      transaction.onabort = () => reject(transaction.error ?? new Error('地图本地存储事务被中止'))
    })
    return result
  } finally {
    db.close()
  }
}

const loreId = (worldId: string, entityKey: string, scope: MapLoreScope) =>
  [worldId, entityKey, scope].join('::')

export const getActiveMapWorldId = () =>
  typeof window === 'undefined' ? null : window.localStorage.getItem(ACTIVE_WORLD_KEY)

export const setActiveMapWorldId = (worldId: string | null) => {
  if (typeof window === 'undefined') return
  if (worldId) window.localStorage.setItem(ACTIVE_WORLD_KEY, worldId)
  else window.localStorage.removeItem(ACTIVE_WORLD_KEY)
  window.dispatchEvent(new CustomEvent('veyr-map-world-changed', { detail: { worldId } }))
}

export const getActiveMapStoryScope = (): MapLoreScope => {
  if (typeof window === 'undefined') return 'canon'
  const value = window.localStorage.getItem(ACTIVE_SCOPE_KEY)
  return value?.startsWith('story:') ? value as MapLoreScope : 'canon'
}

export const setActiveMapStoryScope = (scope: MapLoreScope) => {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(ACTIVE_SCOPE_KEY, scope)
  window.dispatchEvent(new CustomEvent('veyr-map-scope-changed', { detail: { scope } }))
}

export const listMapWorlds = async (): Promise<MapWorldMeta[]> => {
  const rows = await withStore<MapWorldRecord[]>(WORLD_STORE, 'readonly', (store) => store.getAll())
  return rows
    .map((row) => ({
      worldId: row.worldId,
      name: row.snapshot.name,
      exportMode: row.snapshot.exportMode,
      importedAt: row.snapshot.importedAt,
      exportedAt: row.snapshot.sourceInfo.exportedAt,
      eyeMode: row.eyeMode,
      entityCount: row.snapshot.entities.length,
    }))
    .sort((a, b) => b.importedAt.localeCompare(a.importedAt))
}

export const loadMapWorld = async (worldId: string): Promise<MapWorldRecord | null> => {
  const cached = worldCache.get(worldId)
  if (cached) return cached
  const row = await withStore<MapWorldRecord | undefined>(WORLD_STORE, 'readonly', (store) => store.get(worldId))
  if (row) worldCache.set(worldId, row)
  return row ?? null
}

export const loadActiveMapWorld = async (): Promise<MapWorldRecord | null> => {
  const worldId = getActiveMapWorldId()
  if (!worldId) return null
  return loadMapWorld(worldId)
}

const mergeEntityAliases = (
  previous: MapSnapshot | null,
  next: MapSnapshot,
): MapSnapshot => {
  if (!previous) return next
  const previousByKey = new Map(previous.entities.map((entity) => [entity.key, entity]))
  return {
    ...next,
    entities: next.entities.map((entity) => {
      const old = previousByKey.get(entity.key)
      if (!old) return entity
      const aliases = new Set([...entity.aliases, ...old.aliases])
      if (old.name && old.name !== entity.name) aliases.add(old.name)
      return { ...entity, aliases: [...aliases].filter((name) => name && name !== entity.name) }
    }),
  }
}

export const saveMapWorld = async (
  snapshot: MapSnapshot,
  options?: {
    replaceWorldId?: string | null
    eyeMode?: MapEyeMode
  },
): Promise<MapWorldRecord> => {
  const targetId = options?.replaceWorldId ?? snapshot.worldId
  const previous = await loadMapWorld(targetId)
  const merged = mergeEntityAliases(previous?.snapshot ?? null, {
    ...snapshot,
    worldId: targetId,
  })
  const record: MapWorldRecord = {
    worldId: targetId,
    snapshot: merged,
    eyeMode: options?.eyeMode ?? previous?.eyeMode ?? 'auto',
    updatedAt: new Date().toISOString(),
  }
  await withStore<IDBValidKey>(WORLD_STORE, 'readwrite', (store) => store.put(record))
  worldCache.set(targetId, record)
  setActiveMapWorldId(targetId)
  return record
}

export const setMapEyeMode = async (worldId: string, eyeMode: MapEyeMode) => {
  const current = await loadMapWorld(worldId)
  if (!current) throw new Error('找不到当前地图。')
  const next: MapWorldRecord = { ...current, eyeMode, updatedAt: new Date().toISOString() }
  await withStore<IDBValidKey>(WORLD_STORE, 'readwrite', (store) => store.put(next))
  worldCache.set(worldId, next)
  window.dispatchEvent(new CustomEvent('veyr-map-world-changed', { detail: { worldId } }))
}

export const deleteMapWorld = async (worldId: string) => {
  await withStore<undefined>(WORLD_STORE, 'readwrite', (store) => store.delete(worldId))
  worldCache.delete(worldId)
  const lore = await listWorldLore(worldId)
  if (lore.length) {
    const db = await openDb()
    try {
      const transaction = db.transaction(LORE_STORE, 'readwrite')
      const store = transaction.objectStore(LORE_STORE)
      lore.forEach((row) => store.delete(row.id))
      await new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve()
        transaction.onerror = () => reject(transaction.error ?? new Error('删除世界记忆失败'))
      })
    } finally {
      db.close()
    }
  }
  if (getActiveMapWorldId() === worldId) setActiveMapWorldId(null)
}

export const readMapLore = async (
  worldId: string,
  entityKey: string,
  scope: MapLoreScope,
): Promise<MapLoreRecord | null> => {
  const row = await withStore<MapLoreRecord | undefined>(
    LORE_STORE,
    'readonly',
    (store) => store.get(loreId(worldId, entityKey, scope)),
  )
  return row ?? null
}

export const saveMapLore = async (input: {
  worldId: string
  entityKey: string
  scope: MapLoreScope
  content: string
  aliases?: string[]
}): Promise<MapLoreRecord> => {
  const record: MapLoreRecord = {
    id: loreId(input.worldId, input.entityKey, input.scope),
    worldId: input.worldId,
    entityKey: input.entityKey,
    scope: input.scope,
    content: input.content.trim(),
    aliases: [...new Set(input.aliases ?? [])],
    updatedAt: new Date().toISOString(),
  }
  if (!record.content) {
    await withStore<undefined>(LORE_STORE, 'readwrite', (store) => store.delete(record.id))
    return record
  }
  await withStore<IDBValidKey>(LORE_STORE, 'readwrite', (store) => store.put(record))
  window.dispatchEvent(new CustomEvent('veyr-map-lore-changed', {
    detail: { worldId: input.worldId, entityKey: input.entityKey, scope: input.scope },
  }))
  return record
}

export const listWorldLore = async (worldId: string): Promise<MapLoreRecord[]> => {
  const db = await openDb()
  try {
    const transaction = db.transaction(LORE_STORE, 'readonly')
    const index = transaction.objectStore(LORE_STORE).index('worldId')
    return await requestValue(index.getAll(worldId))
  } finally {
    db.close()
  }
}

export const loadLoreForEntities = async (
  worldId: string,
  entityKeys: string[],
  storyScope: MapLoreScope,
): Promise<MapLoreRecord[]> => {
  if (!entityKeys.length) return []
  const wanted = new Set(entityKeys)
  const rows = await listWorldLore(worldId)
  return rows.filter((row) =>
    wanted.has(row.entityKey)
    && (row.scope === 'canon' || (storyScope !== 'canon' && row.scope === storyScope)),
  )
}
