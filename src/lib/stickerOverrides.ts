export const STICKER_OVERRIDE_STORAGE_KEY = 'veyr.sticker-overrides.v1'

export type StickerOverrideMap = Record<string, string>

export const readStickerOverrides = (): StickerOverrideMap => {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(STICKER_OVERRIDE_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object') return {}
    return Object.fromEntries(
      Object.entries(parsed)
        .filter((entry): entry is [string, string] =>
          typeof entry[0] === 'string'
          && typeof entry[1] === 'string'
          && entry[1].trim().length > 0,
        ),
    )
  } catch {
    return {}
  }
}

export const getStickerOverrideAssetId = (stickerId: string): string | null =>
  readStickerOverrides()[stickerId] ?? null

export const setStickerOverrideAssetId = (stickerId: string, assetId: string) => {
  if (typeof window === 'undefined') return
  const next = { ...readStickerOverrides(), [stickerId]: assetId }
  try {
    window.localStorage.setItem(STICKER_OVERRIDE_STORAGE_KEY, JSON.stringify(next))
  } catch (error) {
    console.warn('保存表情包覆盖失败；原表情包设置保持不变', error)
    return
  }
  window.dispatchEvent(new CustomEvent('veyr:sticker-overrides-changed'))
}

export const clearStickerOverrideAssetId = (stickerId: string) => {
  if (typeof window === 'undefined') return
  const next = { ...readStickerOverrides() }
  delete next[stickerId]
  try {
    window.localStorage.setItem(STICKER_OVERRIDE_STORAGE_KEY, JSON.stringify(next))
  } catch (error) {
    console.warn('清除表情包覆盖失败；原表情包设置保持不变', error)
    return
  }
  window.dispatchEvent(new CustomEvent('veyr:sticker-overrides-changed'))
}
