import { supabase } from '../supabase/client'
import type { PluginSecurityFinding, PluginSecuritySeverity } from '../lib/pluginSecurity'

export type PluginSecurityPhase = 'import' | 'install' | 'runtime' | 'network' | 'update' | 'safe_mode'

export type PluginSecurityEvent = {
  id: string
  userId: string
  pluginId: string | null
  pluginName: string
  phase: PluginSecurityPhase
  severity: PluginSecuritySeverity
  ruleId: string
  sourcePath: string | null
  domain: string | null
  detail: string
  createdAt: string
}

const SAFE_MODE_STORAGE_KEY = 'veyr.plugin-safe-mode.v1'

let safeModeMemory: boolean | null = null
let safeModeLoadedUserId: string | null = null
let safeModeCanonicalLoaded = false
let safeModeLoadPromise: Promise<boolean> | null = null

export const isPluginSafeModeLocallyEnabled = () => {
  if (safeModeMemory !== null) return safeModeMemory
  if (typeof window === 'undefined') return false
  try {
    safeModeMemory = window.localStorage.getItem(SAFE_MODE_STORAGE_KEY) === '1'
    return safeModeMemory
  } catch {
    return false
  }
}

const storeLocalSafeMode = (enabled: boolean) => {
  safeModeMemory = enabled
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(SAFE_MODE_STORAGE_KEY, enabled ? '1' : '0')
  } catch {
    // In-memory state still protects this runtime when browser storage is denied.
  }
}

export const ensurePluginSafeModeLoaded = async (userId: string): Promise<boolean> => {
  if (!userId) return isPluginSafeModeLocallyEnabled()
  if (safeModeLoadedUserId === userId && safeModeCanonicalLoaded && safeModeMemory !== null) {
    return safeModeMemory
  }
  if (safeModeLoadPromise && safeModeLoadedUserId === userId) return safeModeLoadPromise

  if (safeModeLoadedUserId !== userId) {
    safeModeMemory = null
    safeModeCanonicalLoaded = false
  }
  safeModeLoadedUserId = userId
  safeModeLoadPromise = loadPluginSafeMode(userId)
    .catch((error) => {
      // Unknown canonical state must fail closed for this runtime, but remains retryable.
      safeModeMemory = true
      safeModeCanonicalLoaded = false
      throw error
    })
    .finally(() => {
      safeModeLoadPromise = null
    })
  return safeModeLoadPromise
}

export const loadPluginSafeMode = async (userId: string): Promise<boolean> => {
  if (!supabase) return isPluginSafeModeLocallyEnabled()
  const { data, error } = await supabase
    .from('user_settings')
    .select('plugin_safe_mode')
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw error
  const enabled = data?.plugin_safe_mode === true
  safeModeLoadedUserId = userId
  safeModeCanonicalLoaded = true
  storeLocalSafeMode(enabled)
  return enabled
}

const insertSecurityRows = async (
  rows: Array<{
    user_id: string
    plugin_id: string | null
    plugin_name: string
    phase: PluginSecurityPhase
    severity: PluginSecuritySeverity
    rule_id: string
    source_path: string | null
    domain: string | null
    detail: string
  }>,
) => {
  if (!supabase || rows.length === 0) return
  const { error } = await supabase
    .from('veyr_plugin_security_events')
    .insert(rows.slice(0, 128))
  if (error) throw error
}

export const savePluginSafeMode = async (
  userId: string,
  enabled: boolean,
): Promise<void> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  const { error } = await supabase
    .from('user_settings')
    .update({ plugin_safe_mode: enabled, updated_at: new Date().toISOString() })
    .eq('user_id', userId)
  if (error) throw error
  safeModeLoadedUserId = userId
  safeModeCanonicalLoaded = true
  storeLocalSafeMode(enabled)
  await insertSecurityRows([{
    user_id: userId,
    plugin_id: null,
    plugin_name: '',
    phase: 'safe_mode',
    severity: 'info',
    rule_id: enabled ? 'safe-mode-enabled' : 'safe-mode-disabled',
    source_path: null,
    domain: null,
    detail: enabled ? '插件安全模式已打开；第三方插件运行时暂时跳过。' : '插件安全模式已关闭；恢复按原配置运行。',
  }]).catch((logError) => {
    console.warn('[plugin-host] safe-mode security log degraded', logError)
  })
}

export const recordPluginSecurityFindings = async (args: {
  userId: string
  pluginId: string | null
  pluginName: string
  phase: PluginSecurityPhase
  findings: PluginSecurityFinding[]
}) => {
  const rows = args.findings.map((item) => ({
    user_id: args.userId,
    plugin_id: args.pluginId,
    plugin_name: args.pluginName.slice(0, 160),
    phase: args.phase,
    severity: item.severity,
    rule_id: item.ruleId.slice(0, 120),
    source_path: item.sourcePath?.slice(0, 1200) || null,
    domain: item.domain?.slice(0, 253) || null,
    detail: item.detail.slice(0, 4000),
  }))
  await insertSecurityRows(rows)
}

export const recordPluginSecurityEvent = async (args: {
  userId: string
  pluginId?: string | null
  pluginName?: string
  phase: PluginSecurityPhase
  severity: PluginSecuritySeverity
  ruleId: string
  sourcePath?: string | null
  domain?: string | null
  detail: string
}) => {
  await insertSecurityRows([{
    user_id: args.userId,
    plugin_id: args.pluginId ?? null,
    plugin_name: (args.pluginName ?? '').slice(0, 160),
    phase: args.phase,
    severity: args.severity,
    rule_id: args.ruleId.slice(0, 120),
    source_path: args.sourcePath?.slice(0, 1200) ?? null,
    domain: args.domain?.slice(0, 253) ?? null,
    detail: args.detail.slice(0, 4000),
  }])
}

export const listPluginSecurityEvents = async (
  userId: string,
  limit = 100,
): Promise<PluginSecurityEvent[]> => {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('veyr_plugin_security_events')
    .select('id,user_id,plugin_id,plugin_name,phase,severity,rule_id,source_path,domain,detail,created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(Math.max(1, Math.min(300, Math.floor(limit))))
  if (error) throw error
  return (data ?? []).map((row) => ({
    id: row.id,
    userId: row.user_id,
    pluginId: row.plugin_id,
    pluginName: row.plugin_name,
    phase: row.phase as PluginSecurityPhase,
    severity: row.severity as PluginSecuritySeverity,
    ruleId: row.rule_id,
    sourcePath: row.source_path,
    domain: row.domain,
    detail: row.detail,
    createdAt: row.created_at,
  }))
}
