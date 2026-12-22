export type DecorativeWidget =
  | {
      id: string
      type: 'text'
      text: string
      size?: '1x1' | '2x1'
    }
  | {
      id: string
      type: 'image'
      imageKey?: string
      imageDataUrl?: string
      fit?: 'cover' | 'contain'
      size?: '1x1' | '2x1'
    }
  | {
      id: string
      type: 'spacer'
      size?: '1x1' | '2x1'
    }

export type AppIconConfig =
  | {
      type: 'emoji'
      emoji: string
    }
  | {
      type: 'image'
      imageKey?: string
      imageDataUrl?: string
    }

export type HomeLayoutPageId = 'page1' | 'page2' | 'page3'

export type HomePageLayoutState = {
  iconOrder: string[]
  widgetOrder: string[]
  widgets: DecorativeWidget[]
  checkinSize?: '1x1' | '2x1'
  showEmptySlots?: boolean
  appIconConfigs?: Record<string, AppIconConfig>
}

export type HomeSettingsState = {
  layoutVersion?: number
  pageLayouts?: Record<HomeLayoutPageId, HomePageLayoutState>
  iconOrder: string[]
  widgetOrder: string[]
  widgets: DecorativeWidget[]
  checkinSize?: '1x1' | '2x1'
  showEmptySlots?: boolean
  iconTileBgColor?: string
  iconTileBgOpacity?: number
  pageOverlayColor?: string
  pageOverlayOpacity?: number
  homeBackgroundImageKey?: string | null
  homeBackgroundImageDataUrl?: string | null
  appIconConfigs?: Record<string, AppIconConfig>
}

const HOME_SETTINGS_STORAGE_KEY = 'veyr.home.settings.v2'
const LEGACY_HOME_SETTINGS_STORAGE_KEYS = [
  'hamster_widget_prefs_v1',
  'hamster_home_settings_v1',
  'hamster.home.layout.v1',
] as const
// IndexedDB name stays unchanged so existing image blobs remain readable.
const IMAGE_DB_NAME = 'hamster-home-db'
const IMAGE_STORE_NAME = 'home_assets'
const IMAGE_DB_VERSION = 2
const IMAGE_FALLBACK_STORAGE_KEY = 'veyr.home.assets.fallback.v1'
const LEGACY_IMAGE_FALLBACK_STORAGE_KEY = 'hamster_home_assets_fallback_v1'
const DATA_URL_PREFIX = 'data:image/'

export const VEYR_HOME_LAYOUT_VERSION = 11

const LEGACY_PAGE1_ORDERS = [
  ['chat', 'checkin', 'memory', 'snacks', 'syzygy', 'rp', 'settings', 'export'],
  ['chat', 'library', 'memory', 'images', 'rp', 'today', 'settings', 'export'],
]
const LEGACY_PAGE2_ORDERS = [
  ['search', 'memo', 'timeline', 'todo', 'wiki', 'novels', 'council', 'hamster-console'],
  ['forum', 'letters', 'memo', 'timeline', 'wiki', 'novels', 'council', 'hamster-wallet', 'hamster-console'],
  ['forum', 'letters', 'memo', 'timeline', 'todo', 'knowledge', 'wiki', 'novels', 'council', 'lounge', 'hamster-wallet', 'hamster-console'],
]
const LEGACY_PAGE3_ORDERS = [
  ['syzygy-feed', 'archive', 'events', 'diary', 'stash', 'travel', 'voss-advice'],
]

export const createDefaultHomePageLayouts = (): Record<HomeLayoutPageId, HomePageLayoutState> => ({
  page1: {
    iconOrder: ['chat', 'rp', 'watch', 'draw', 'library', 'memory', 'veyr-self', 'to-veyr', 'adult-play', 'cottage', 'improve', 'settings'],
    widgetOrder: [],
    widgets: [],
    checkinSize: '1x1',
    showEmptySlots: false,
    appIconConfigs: {},
  },
  page2: {
    iconOrder: ['search', 'prompts', 'memo', 'wiki', 'novels', 'maps', 'council', 'console', 'export'],
    widgetOrder: [],
    widgets: [],
    checkinSize: '1x1',
    showEmptySlots: false,
    appIconConfigs: {},
  },
  page3: {
    iconOrder: ['archive', 'events', 'diary', 'guide', 'voss-advice'],
    widgetOrder: [],
    widgets: [],
    checkinSize: '1x1',
    showEmptySlots: false,
    appIconConfigs: {},
  },
})

const DEFAULT_PAGE_LAYOUTS = createDefaultHomePageLayouts()

const sameOrder = (left: string[], right: string[]) =>
  left.length === right.length && left.every((value, index) => value === right[index])

const matchesAnyOrder = (value: string[], candidates: string[][]) =>
  candidates.some((candidate) => sameOrder(value, candidate))

const normalizeLegacyIconIds = (page: HomePageLayoutState): HomePageLayoutState => {
  const replacements: Record<string, string> = {
    'hamster-console': 'console',
    'hamster-wallet': 'wallet',
  }
  if (!page.iconOrder.some((iconId) => iconId in replacements)) return page
  const appIconConfigs = { ...(page.appIconConfigs ?? {}) }
  for (const [legacyId, nextId] of Object.entries(replacements)) {
    if (!appIconConfigs[nextId] && appIconConfigs[legacyId]) {
      appIconConfigs[nextId] = appIconConfigs[legacyId]
    }
  }
  return {
    ...page,
    iconOrder: page.iconOrder.map((iconId) => replacements[iconId] ?? iconId),
    appIconConfigs,
  }
}

const migrateLegacyVeyrIcons = (page: HomePageLayoutState): HomePageLayoutState => {
  const appIconConfigs = { ...(page.appIconConfigs ?? {}) }
  const stash = appIconConfigs.stash
  if (stash?.type === 'emoji' && stash.emoji === '🌰') {
    appIconConfigs.stash = { type: 'emoji', emoji: '🪶' }
  }
  return { ...page, appIconConfigs }
}

const migrateLegacyPageOrders = (
  pages: Record<HomeLayoutPageId, HomePageLayoutState>,
): Record<HomeLayoutPageId, HomePageLayoutState> => {
  const defaults = createDefaultHomePageLayouts()
  const migrated: Record<HomeLayoutPageId, HomePageLayoutState> = {
    page1: matchesAnyOrder(pages.page1.iconOrder, LEGACY_PAGE1_ORDERS)
      ? { ...pages.page1, iconOrder: [...defaults.page1.iconOrder] }
      : normalizeLegacyIconIds(pages.page1),
    page2: matchesAnyOrder(pages.page2.iconOrder, LEGACY_PAGE2_ORDERS)
      ? { ...pages.page2, iconOrder: [...defaults.page2.iconOrder] }
      : normalizeLegacyIconIds(pages.page2),
    page3: migrateLegacyVeyrIcons(
      matchesAnyOrder(pages.page3.iconOrder, LEGACY_PAGE3_ORDERS)
        ? { ...pages.page3, iconOrder: [...defaults.page3.iconOrder] }
        : normalizeLegacyIconIds(pages.page3),
    ),
  }
  const hasWatchRoom = Object.values(migrated).some((page) => page.iconOrder.includes('watch'))
  if (!hasWatchRoom) {
    const index = migrated.page1.iconOrder.indexOf('rp')
    const next = [...migrated.page1.iconOrder]
    next.splice(index >= 0 ? index + 1 : 0, 0, 'watch')
    migrated.page1 = { ...migrated.page1, iconOrder: next }
  }
  const hasVeyrSelf = Object.values(migrated).some((page) => page.iconOrder.includes('veyr-self'))
  if (!hasVeyrSelf) {
    const index = migrated.page1.iconOrder.indexOf('memory')
    const next = [...migrated.page1.iconOrder]
    next.splice(index >= 0 ? index + 1 : next.length, 0, 'veyr-self')
    migrated.page1 = { ...migrated.page1, iconOrder: next }
  }
  const hasToVeyr = Object.values(migrated).some((page) => page.iconOrder.includes('to-veyr'))
  if (!hasToVeyr) {
    const index = migrated.page1.iconOrder.indexOf('veyr-self')
    const next = [...migrated.page1.iconOrder]
    next.splice(index >= 0 ? index + 1 : next.length, 0, 'to-veyr')
    migrated.page1 = { ...migrated.page1, iconOrder: next }
  }
  const hasAdultPlay = Object.values(migrated).some((page) => page.iconOrder.includes('adult-play'))
  if (!hasAdultPlay) {
    const index = migrated.page1.iconOrder.indexOf('veyr-self')
    const next = [...migrated.page1.iconOrder]
    next.splice(index >= 0 ? index + 1 : next.length, 0, 'adult-play')
    migrated.page1 = { ...migrated.page1, iconOrder: next }
  }
  const hasGuide = Object.values(migrated).some((page) => page.iconOrder.includes('guide'))
  if (!hasGuide) {
    const index = migrated.page3.iconOrder.indexOf('voss-advice')
    const next = [...migrated.page3.iconOrder]
    next.splice(index >= 0 ? index : next.length, 0, 'guide')
    migrated.page3 = { ...migrated.page3, iconOrder: next }
  }
  const hasMaps = Object.values(migrated).some((page) => page.iconOrder.includes('maps'))
  if (!hasMaps) {
    const index = migrated.page2.iconOrder.indexOf('novels')
    const next = [...migrated.page2.iconOrder]
    next.splice(index >= 0 ? index + 1 : next.length, 0, 'maps')
    migrated.page2 = { ...migrated.page2, iconOrder: next }
  }
  return migrated
}


let schemaUpgradeLogged = false
let activeImageDbVersion = IMAGE_DB_VERSION
const imageCache = new Map<string, string>()

const getFallbackAssetMap = (): Record<string, string> => {
  try {
    const current = localStorage.getItem(IMAGE_FALLBACK_STORAGE_KEY)
    const legacy = localStorage.getItem(LEGACY_IMAGE_FALLBACK_STORAGE_KEY)
    const raw = current ?? legacy
    if (!raw) {
      return {}
    }
    if (!current && legacy) {
      localStorage.setItem(IMAGE_FALLBACK_STORAGE_KEY, legacy)
    }
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object') {
      return parsed as Record<string, string>
    }
  } catch (error) {
    console.warn('读取本地图片回退缓存失败', error)
  }
  return {}
}

const setFallbackAssetMap = (map: Record<string, string>) => {
  localStorage.setItem(IMAGE_FALLBACK_STORAGE_KEY, JSON.stringify(map))
}

const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result)
      } else {
        reject(new Error('读取 Blob 数据失败'))
      }
    }
    reader.onerror = () => reject(reader.error ?? new Error('读取 Blob 数据失败'))
    reader.readAsDataURL(blob)
  })

const dataUrlToBlob = async (dataUrl: string): Promise<Blob> => {
  const response = await fetch(dataUrl)
  return response.blob()
}

const isImageDataUrl = (value: unknown): value is string =>
  typeof value === 'string' && value.startsWith(DATA_URL_PREFIX)

const removeImageBlobFallback = (key: string) => {
  const map = getFallbackAssetMap()
  if (!(key in map)) {
    return
  }
  delete map[key]
  setFallbackAssetMap(map)
}

const saveImageDataUrlFallback = (dataUrl: string, key: string) => {
  const map = getFallbackAssetMap()
  map[key] = dataUrl
  setFallbackAssetMap(map)
}

const loadImageDataUrlFallback = (key: string): string | null => {
  const map = getFallbackAssetMap()
  const dataUrl = map[key]
  return isImageDataUrl(dataUrl) ? dataUrl : null
}

const ensureImageStore = (db: IDBDatabase) => {
  if (!db.objectStoreNames.contains(IMAGE_STORE_NAME)) {
    db.createObjectStore(IMAGE_STORE_NAME)
  }
}

const openImageDb = (version = activeImageDbVersion): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(IMAGE_DB_NAME, version)
    request.onupgradeneeded = () => {
      const db = request.result
      ensureImageStore(db)
      if (!schemaUpgradeLogged) {
        schemaUpgradeLogged = true
        console.info('Home 本地图片缓存结构已升级')
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('打开 IndexedDB 失败'))
  })

const withImageStore = async <T>(
  mode: IDBTransactionMode,
  handler: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> => {
  const runTransaction = async (allowRepairRetry: boolean): Promise<T> => {
    const db = await openImageDb()

    if (!db.objectStoreNames.contains(IMAGE_STORE_NAME)) {
      db.close()
      if (allowRepairRetry) {
        activeImageDbVersion += 1
        const repairedDb = await openImageDb(activeImageDbVersion)
        repairedDb.close()
        return runTransaction(false)
      }
      throw new Error(`IndexedDB 缺少对象仓库: ${IMAGE_STORE_NAME}`)
    }

    return new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(IMAGE_STORE_NAME, mode)
      const store = transaction.objectStore(IMAGE_STORE_NAME)
      const request = handler(store)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error ?? new Error('IndexedDB 操作失败'))
      transaction.oncomplete = () => db.close()
      transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB 事务失败'))
    })
  }

  try {
    return await runTransaction(true)
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') {
      activeImageDbVersion += 1
      const repairedDb = await openImageDb(activeImageDbVersion)
      repairedDb.close()
      return runTransaction(false)
    }
    throw error
  }
}

const parseHomeSettings = (raw: string | null): HomeSettingsState | null => {
  if (!raw) {
    return null
  }
  try {
    const parsed = JSON.parse(raw) as HomeSettingsState
    const normalizedWidgets = Array.isArray(parsed.widgets)
      ? parsed.widgets.reduce<DecorativeWidget[]>((accumulator, widget) => {
          if (!widget || typeof widget !== 'object' || typeof widget.id !== 'string') {
            return accumulator
          }

          if (widget.type === 'text') {
            accumulator.push({
              ...widget,
              size: widget.size ?? '1x1',
            })
            return accumulator
          }

          if (widget.type === 'image') {
            accumulator.push({
              ...widget,
              size: widget.size ?? '1x1',
            })
            return accumulator
          }

          if (widget.type === 'spacer') {
            accumulator.push({
              ...widget,
              size: widget.size ?? '1x1',
            })
          }

          return accumulator
        }, [])
      : []

    const normalizePageLayout = (
      candidate: Partial<HomePageLayoutState> | undefined,
      fallback: HomePageLayoutState,
    ): HomePageLayoutState => ({
      iconOrder: (Array.isArray(candidate?.iconOrder) ? candidate.iconOrder : fallback.iconOrder)
        .filter((iconId) => iconId !== 'travel'),
      widgetOrder: Array.isArray(candidate?.widgetOrder) ? candidate.widgetOrder : fallback.widgetOrder,
      widgets: Array.isArray(candidate?.widgets)
        ? candidate.widgets.reduce<DecorativeWidget[]>((accumulator, widget) => {
            if (!widget || typeof widget !== 'object' || typeof widget.id !== 'string') {
              return accumulator
            }
            if (widget.type === 'text' || widget.type === 'image' || widget.type === 'spacer') {
              accumulator.push({ ...widget, size: widget.size ?? '1x1' })
            }
            return accumulator
          }, [])
        : fallback.widgets,
      checkinSize: candidate?.checkinSize ?? fallback.checkinSize ?? '1x1',
      showEmptySlots: candidate?.showEmptySlots ?? fallback.showEmptySlots ?? false,
      appIconConfigs:
        candidate?.appIconConfigs && typeof candidate.appIconConfigs === 'object'
          ? candidate.appIconConfigs
          : fallback.appIconConfigs,
    })

    const rawPageLayouts = parsed.pageLayouts
    const normalizedPageLayouts: Record<HomeLayoutPageId, HomePageLayoutState> = {
      page1: normalizePageLayout(
        rawPageLayouts?.page1 ?? {
          iconOrder: parsed.iconOrder,
          widgetOrder: parsed.widgetOrder,
          widgets: normalizedWidgets,
          checkinSize: parsed.checkinSize,
          showEmptySlots: parsed.showEmptySlots,
          appIconConfigs: parsed.appIconConfigs,
        },
        DEFAULT_PAGE_LAYOUTS.page1,
      ),
      page2: normalizePageLayout(rawPageLayouts?.page2, DEFAULT_PAGE_LAYOUTS.page2),
      page3: normalizePageLayout(rawPageLayouts?.page3, DEFAULT_PAGE_LAYOUTS.page3),
    }

    const pageLayouts = (parsed.layoutVersion ?? 0) < VEYR_HOME_LAYOUT_VERSION
      ? migrateLegacyPageOrders(normalizedPageLayouts)
      : normalizedPageLayouts

    const needsVeyrVisualMigration = (parsed.layoutVersion ?? 0) < VEYR_HOME_LAYOUT_VERSION
    return {
      ...parsed,
      layoutVersion: VEYR_HOME_LAYOUT_VERSION,
      widgetOrder: Array.isArray(parsed.widgetOrder) ? parsed.widgetOrder : [],
      widgets: normalizedWidgets,
      checkinSize: parsed.checkinSize ?? '1x1',
      iconTileBgColor: needsVeyrVisualMigration && (!parsed.iconTileBgColor || parsed.iconTileBgColor.toLowerCase() === '#ffffff')
        ? '#32362f'
        : parsed.iconTileBgColor,
      pageOverlayColor: needsVeyrVisualMigration && (!parsed.pageOverlayColor || parsed.pageOverlayColor.toLowerCase() === '#ffffff')
        ? '#1d1c26'
        : parsed.pageOverlayColor,
      pageLayouts,
    }
  } catch (error) {
    console.warn('解析 Home 配置失败', error)
    return null
  }
}

export const loadHomeSettings = (): HomeSettingsState | null => {
  try {
    const current = parseHomeSettings(localStorage.getItem(HOME_SETTINGS_STORAGE_KEY))
    if (current) {
      return current
    }

    for (const legacyKey of LEGACY_HOME_SETTINGS_STORAGE_KEYS) {
      const legacy = parseHomeSettings(localStorage.getItem(legacyKey))
      if (!legacy) continue
      try {
        localStorage.setItem(HOME_SETTINGS_STORAGE_KEY, JSON.stringify(legacy))
      } catch {
        // The migrated layout remains usable for this render even if persistence is denied.
      }
      return legacy
    }
  } catch (error) {
    console.warn('读取 Home 配置失败；使用默认布局', error)
  }
  return null
}

const stripInlineWidgetImage = (widget: DecorativeWidget): DecorativeWidget =>
  widget.type === 'image'
    ? { ...widget, imageDataUrl: undefined }
    : widget

const stripInlineIconImage = (config: AppIconConfig): AppIconConfig =>
  config.type === 'image'
    ? { type: 'image', imageKey: config.imageKey }
    : config

const stripInlineIconMap = (configs: Record<string, AppIconConfig> | undefined) =>
  configs
    ? Object.fromEntries(
        Object.entries(configs).map(([id, config]) => [id, stripInlineIconImage(config)]),
      )
    : undefined

export const saveHomeSettings = (state: HomeSettingsState) => {
  const pageLayouts = state.pageLayouts ?? DEFAULT_PAGE_LAYOUTS
  const nextState: HomeSettingsState = {
    ...state,
    homeBackgroundImageDataUrl: undefined,
    appIconConfigs: stripInlineIconMap(state.appIconConfigs),
    layoutVersion: VEYR_HOME_LAYOUT_VERSION,
    widgets: state.widgets.map((widget) => ({
      ...stripInlineWidgetImage(widget),
      size: widget.size ?? '1x1',
    })),
    checkinSize: state.checkinSize ?? '1x1',
    pageLayouts: {
      page1: {
        ...pageLayouts.page1,
        widgets: pageLayouts.page1.widgets.map((widget) => ({
          ...stripInlineWidgetImage(widget),
          size: widget.size ?? '1x1',
        })),
        appIconConfigs: stripInlineIconMap(pageLayouts.page1.appIconConfigs),
        checkinSize: pageLayouts.page1.checkinSize ?? '1x1',
      },
      page2: {
        ...pageLayouts.page2,
        widgets: pageLayouts.page2.widgets.map((widget) => ({
          ...stripInlineWidgetImage(widget),
          size: widget.size ?? '1x1',
        })),
        appIconConfigs: stripInlineIconMap(pageLayouts.page2.appIconConfigs),
        checkinSize: pageLayouts.page2.checkinSize ?? '1x1',
      },
      page3: {
        ...pageLayouts.page3,
        widgets: pageLayouts.page3.widgets.map((widget) => ({
          ...stripInlineWidgetImage(widget),
          size: widget.size ?? '1x1',
        })),
        appIconConfigs: stripInlineIconMap(pageLayouts.page3.appIconConfigs),
        checkinSize: pageLayouts.page3.checkinSize ?? '1x1',
      },
    },
  }
  try {
    localStorage.setItem(HOME_SETTINGS_STORAGE_KEY, JSON.stringify(nextState))
  } catch (error) {
    console.warn('保存 Home 配置失败；保留当前页面内存状态', error)
    return
  }
  window.dispatchEvent(new Event('veyr-home-settings-changed'))
  // Legacy event keeps old open tabs/extensions in sync during migration.
  window.dispatchEvent(new Event('hamster-home-settings-changed'))
}

export const loadHomeLayout = (): HomeSettingsState | null => {
  return loadHomeSettings()
}

export const saveHomeLayout = (state: HomeSettingsState) => {
  saveHomeSettings(state)
}

export const createImageKey = () =>
  globalThis.crypto?.randomUUID?.() ?? `image-${Date.now()}-${Math.random().toString(16).slice(2)}`

export const saveImageBlob = async (blob: Blob, key = createImageKey()): Promise<string> => {
  return saveImageDataUrl(await blobToDataUrl(blob), key)
}

export const saveImageDataUrl = async (dataUrl: string, key: string = createImageKey()): Promise<string> => {
  if (!isImageDataUrl(dataUrl)) {
    throw new Error('仅支持 data:image/ 开头的 DataURL')
  }
  try {
    await withImageStore('readwrite', (store) => store.put(dataUrl, key))
  } catch (error) {
    console.warn('IndexedDB 保存图片失败，已回退到 localStorage', error)
    saveImageDataUrlFallback(dataUrl, key)
  }
  imageCache.set(key, dataUrl)
  return key
}

export const loadImageBlob = async (key: string): Promise<Blob | null> => {
  const dataUrl = await loadImageDataUrl(key)
  if (!dataUrl) {
    return null
  }
  return dataUrlToBlob(dataUrl)
}

export const loadImageDataUrl = async (key: string): Promise<string | null> => {
  const cached = imageCache.get(key)
  if (cached) {
    return cached
  }

  try {
    const result = await withImageStore<Blob | string | undefined>('readonly', (store) => store.get(key))
    if (!result) {
      return null
    }

    if (isImageDataUrl(result)) {
      imageCache.set(key, result)
      return result
    }

    if (result instanceof Blob) {
      const migratedDataUrl = await blobToDataUrl(result)
      await saveImageDataUrl(migratedDataUrl, key)
      return migratedDataUrl
    }

    return null
  } catch (error) {
    console.warn('IndexedDB 读取图片失败，尝试 localStorage 回退缓存', error)
    const fallback = loadImageDataUrlFallback(key)
    if (fallback) {
      imageCache.set(key, fallback)
      return fallback
    }
    return null
  }
}

export const removeImageBlob = async (key: string): Promise<void> => {
  return removeImageData(key)
}

export const removeImageData = async (key: string): Promise<void> => {
  try {
    await withImageStore('readwrite', (store) => store.delete(key))
  } catch (error) {
    console.warn('IndexedDB 删除图片失败，清理 localStorage 回退缓存', error)
  } finally {
    removeImageBlobFallback(key)
    imageCache.delete(key)
  }
}
