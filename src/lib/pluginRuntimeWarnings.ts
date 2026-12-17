export const VEYR_PLUGIN_RUNTIME_WARNING_EVENT = 'veyr-plugin-runtime-warning'

export const emitPluginRuntimeWarnings = (warnings: string[] | string) => {
  if (typeof window === 'undefined') return
  const rows = (Array.isArray(warnings) ? warnings : [warnings])
    .map((item) => item.trim())
    .filter(Boolean)
  if (rows.length === 0) return
  window.dispatchEvent(new CustomEvent(VEYR_PLUGIN_RUNTIME_WARNING_EVENT, {
    detail: { warnings: rows },
  }))
}

export const decodePluginWarningHeader = (value: string | null): string[] => {
  if (!value?.trim()) return []
  try {
    const decoded = decodeURIComponent(value)
    const parsed = JSON.parse(decoded)
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      : []
  } catch {
    return []
  }
}
