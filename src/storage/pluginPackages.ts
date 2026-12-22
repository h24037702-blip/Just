import { supabase } from '../supabase/client'
import type { Json } from '../supabase/database.types'
import {
  deleteExternalMcpServer,
  listExternalMcpServers,
  saveExternalMcpServer,
} from './externalMcpServers'
import {
  PLUGIN_PARSER_REVISION,
  parsePluginPackageBytes,
  parsePluginPackageFile,
  type PluginPackageIR,
  type PluginRuntimeConfig,
} from '../lib/pluginHost'
import type { SkillRuntimeCatalogItem } from '../lib/autonomousSkills'
import {
  isPluginSafeModeLocallyEnabled,
  recordPluginSecurityFindings,
  savePluginSafeMode,
} from './pluginSecurityEvents'

export const PLUGIN_PACKAGE_BUCKET = 'veyr-plugin-packages'

const toDatabaseJson = (value: unknown): NonNullable<Json> =>
  JSON.parse(JSON.stringify(value ?? {})) as NonNullable<Json>

export type PluginPackageRecord = {
  id: string
  userId: string
  name: string
  displayName: string
  version: string
  sourceFormat: PluginPackageIR['sourceFormat']
  packageHash: string
  storagePath: string
  manifest: Record<string, unknown>
  enabled: boolean
  installedAt: string
  updatedAt: string
  runtimeConfig: PluginRuntimeConfig & {
    linkedMcpServerIds?: Record<string, string>
  }
  compatibility: PluginPackageIR['compatibility']
}

const safeFilename = (value: string) =>
  value.replace(/[^A-Za-z0-9._-]+/gu, '_').replace(/^_+|_+$/gu, '').slice(0, 120) || 'plugin.bin'

const pluginMcpSlug = (hash: string, name: string, index: number) => {
  const tail = name.toLowerCase().replace(/[^a-z0-9_]+/gu, '_').replace(/^_+|_+$/gu, '').slice(0, 10)
  return `plg_${hash.slice(0, 6)}_${tail || index}`.slice(0, 24)
}

const normalizePackageRow = (
  row: {
    id: string
    user_id: string
    name: string
    display_name: string
    version: string
    source_format: string
    package_hash: string
    storage_path: string
    manifest_json: unknown
    enabled: boolean
    installed_at: string
    updated_at: string
  },
  runtime: {
    config: unknown
    compatibility: unknown
  } | undefined,
): PluginPackageRecord => ({
  id: row.id,
  userId: row.user_id,
  name: row.name,
  displayName: row.display_name,
  version: row.version,
  sourceFormat: row.source_format as PluginPackageIR['sourceFormat'],
  packageHash: row.package_hash,
  storagePath: row.storage_path,
  manifest: (runtimeRecord(row.manifest_json)),
  enabled: row.enabled,
  installedAt: row.installed_at,
  updatedAt: row.updated_at,
  runtimeConfig: runtimeRecord(runtime?.config) as unknown as PluginPackageRecord['runtimeConfig'],
  compatibility: runtimeRecord(runtime?.compatibility) as unknown as PluginPackageIR['compatibility'],
})

const runtimeRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}

const listPluginPackagesRaw = async (): Promise<PluginPackageRecord[]> => {
  if (!supabase) return []
  const { data: packages, error } = await supabase
    .from('veyr_plugin_packages')
    .select('id,user_id,name,display_name,version,source_format,package_hash,storage_path,manifest_json,enabled,installed_at,updated_at')
    .order('installed_at', { ascending: false })
  if (error) throw error
  if (!packages?.length) return []
  const ids = packages.map((item) => item.id)
  const { data: configs, error: configError } = await supabase
    .from('veyr_plugin_runtime_configs')
    .select('plugin_id,config,compatibility')
    .in('plugin_id', ids)
  if (configError) throw configError
  const configById = new Map((configs ?? []).map((item) => [item.plugin_id, item]))
  return packages.map((row) => normalizePackageRow(row, configById.get(row.id)))
}

const refreshStoredPluginRuntime = async (plugin: PluginPackageRecord): Promise<void> => {
  if (!supabase) return
  const download = await supabase.storage.from(PLUGIN_PACKAGE_BUCKET).download(plugin.storagePath)
  if (download.error) throw download.error
  const bytes = new Uint8Array(await download.data.arrayBuffer())
  const filename = plugin.storagePath.split('/').at(-1) || `${plugin.name}.zip`
  const ir = await parsePluginPackageBytes(filename, bytes)
  const runtimeConfig: PluginPackageRecord['runtimeConfig'] = {
    ...ir.runtimeConfig,
    activation: plugin.runtimeConfig.activation ?? ir.runtimeConfig.activation,
    linkedMcpServerIds: plugin.runtimeConfig.linkedMcpServerIds ?? {},
  }
  const now = new Date().toISOString()
  const packageUpdate = await supabase
    .from('veyr_plugin_packages')
    .update({
      name: ir.name,
      display_name: ir.displayName,
      version: ir.packageVersion,
      source_format: ir.sourceFormat,
      manifest_json: toDatabaseJson(ir.manifest),
      updated_at: now,
    })
    .eq('id', plugin.id)
    .eq('user_id', plugin.userId)
  if (packageUpdate.error) throw packageUpdate.error
  const configUpdate = await supabase
    .from('veyr_plugin_runtime_configs')
    .update({
      config: toDatabaseJson(runtimeConfig),
      compatibility: toDatabaseJson(ir.compatibility),
      updated_at: now,
    })
    .eq('plugin_id', plugin.id)
    .eq('user_id', plugin.userId)
  if (configUpdate.error) throw configUpdate.error
  await recordPluginSecurityFindings({
    userId: plugin.userId,
    pluginId: plugin.id,
    pluginName: ir.displayName,
    phase: 'update',
    findings: ir.security.findings,
  }).catch((error) => {
    console.warn('[plugin-host] security findings log degraded', error)
  })
}

const pluginNeedsParserRefresh = (plugin: PluginPackageRecord) =>
  (plugin.runtimeConfig.parserRevision ?? 0) < PLUGIN_PARSER_REVISION

export const reparsePluginPackage = async (
  plugin: PluginPackageRecord,
): Promise<PluginPackageRecord> => {
  await refreshStoredPluginRuntime(plugin)
  const refreshed = (await listPluginPackagesRaw()).find((row) => row.id === plugin.id)
  if (!refreshed) throw new Error('插件已经重新解析，但刷新结果失败。')
  return refreshed
}

export const listPluginPackages = async (): Promise<PluginPackageRecord[]> => {
  const rows = await listPluginPackagesRaw()
  return rows.map((plugin) => {
    if (!pluginNeedsParserRefresh(plugin)) return plugin
    const priorItems = plugin.compatibility.items ?? []
    return {
      ...plugin,
      compatibility: {
        ...plugin.compatibility,
        items: [
          ...priorItems.filter((item) => item.id !== 'parser-upgrade-needed'),
          {
            id: 'parser-upgrade-needed',
            label: 'Parser upgrade',
            sourcePath: null,
            status: 'adapted' as const,
            detail: '解析器版本已更新；当前继续使用已保存配置。请在插件设置中点击“重新解析”后刷新兼容报告。',
          },
        ],
      },
    }
  })
}

const registerRemoteMcpServers = async (
  ir: PluginPackageIR,
): Promise<Record<string, string>> => {
  const linked: Record<string, string> = {}
  for (let index = 0; index < ir.runtimeConfig.mcpServers.length; index += 1) {
    const server = ir.runtimeConfig.mcpServers[index]
    if (server.transport !== 'streamable_http' || server.status !== 'supported' || !server.endpointUrl) continue
    try {
      const saved = await saveExternalMcpServer({
        name: `${ir.displayName} · ${server.name}`.slice(0, 80),
        slug: pluginMcpSlug(ir.packageHash, server.name, index),
        endpointUrl: server.endpointUrl,
        enabled: false,
      })
      linked[server.id] = saved.id
    } catch (error) {
      console.warn('[plugin-host] remote MCP registration failed; package remains installable', {
        server: server.name,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }
  return linked
}

export const installPluginPackage = async (
  userId: string,
  file: File,
): Promise<PluginPackageRecord> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  if (!userId) throw new Error('缺少插件所有者')
  const ir = await parsePluginPackageFile(file)
  const existing = await supabase
    .from('veyr_plugin_packages')
    .select('id')
    .eq('package_hash', ir.packageHash)
    .maybeSingle()
  if (existing.error) throw existing.error
  if (existing.data) {
    const existingId = existing.data.id
    const current = (await listPluginPackages()).find((row) => row.id === existingId)
    if (!current) throw new Error('找到已安装插件，但读取旧运行配置失败。')
    const refreshedRuntimeConfig: PluginPackageRecord['runtimeConfig'] = {
      ...ir.runtimeConfig,
      activation: current.runtimeConfig.activation ?? ir.runtimeConfig.activation,
      linkedMcpServerIds: current.runtimeConfig.linkedMcpServerIds ?? {},
    }
    const packageUpdate = await supabase
      .from('veyr_plugin_packages')
      .update({
        name: ir.name,
        display_name: ir.displayName,
        version: ir.packageVersion,
        source_format: ir.sourceFormat,
        manifest_json: toDatabaseJson(ir.manifest),
        updated_at: new Date().toISOString(),
      })
      .eq('id', current.id)
      .eq('user_id', userId)
    if (packageUpdate.error) throw packageUpdate.error
    const configUpdate = await supabase
      .from('veyr_plugin_runtime_configs')
      .update({
        config: toDatabaseJson(refreshedRuntimeConfig),
        compatibility: toDatabaseJson(ir.compatibility),
        updated_at: new Date().toISOString(),
      })
      .eq('plugin_id', current.id)
      .eq('user_id', userId)
    if (configUpdate.error) throw configUpdate.error
    await recordPluginSecurityFindings({
      userId,
      pluginId: current.id,
      pluginName: ir.displayName,
      phase: 'import',
      findings: ir.security.findings,
    }).catch((error) => {
      console.warn('[plugin-host] security findings log degraded', error)
    })
    const rows = await listPluginPackages()
    const refreshed = rows.find((row) => row.id === current.id)
    if (!refreshed) throw new Error('插件已重新解析，但刷新列表失败。')
    return refreshed
  }

  const storagePath = `${userId}/${ir.packageHash}/${safeFilename(file.name)}`
  const upload = await supabase.storage
    .from(PLUGIN_PACKAGE_BUCKET)
    .upload(storagePath, file, {
      cacheControl: '3600',
      contentType: file.type || 'application/octet-stream',
      upsert: false,
    })
  if (upload.error) throw upload.error

  let packageId: string | null = null
  let newlyLinkedMcpServerIds: string[] = []
  try {
    const inserted = await supabase
      .from('veyr_plugin_packages')
      .insert({
        user_id: userId,
        name: ir.name,
        display_name: ir.displayName,
        version: ir.packageVersion,
        source_format: ir.sourceFormat,
        package_hash: ir.packageHash,
        storage_path: storagePath,
        manifest_json: toDatabaseJson(ir.manifest),
        enabled: false,
      })
      .select('id')
      .single()
    if (inserted.error) throw inserted.error
    packageId = inserted.data.id

    const linkedMcpServerIds = await registerRemoteMcpServers(ir)
    newlyLinkedMcpServerIds = Object.values(linkedMcpServerIds)
    const runtimeConfig: PluginPackageRecord['runtimeConfig'] = {
      ...ir.runtimeConfig,
      linkedMcpServerIds,
    }
    const configInsert = await supabase
      .from('veyr_plugin_runtime_configs')
      .insert({
        plugin_id: packageId,
        user_id: userId,
        config: toDatabaseJson(runtimeConfig),
        compatibility: toDatabaseJson(ir.compatibility),
      })
    if (configInsert.error) throw configInsert.error
  } catch (error) {
    for (const serverId of newlyLinkedMcpServerIds) {
      try {
        await deleteExternalMcpServer(serverId)
      } catch (cleanupError) {
        console.warn('[plugin-host] install rollback left an inert linked MCP entry', {
          serverId,
          error: cleanupError instanceof Error ? cleanupError.message : String(cleanupError),
        })
      }
    }
    if (packageId) {
      await supabase.from('veyr_plugin_packages').delete().eq('id', packageId).eq('user_id', userId)
    }
    await supabase.storage.from(PLUGIN_PACKAGE_BUCKET).remove([storagePath])
    throw error
  }

  await recordPluginSecurityFindings({
    userId,
    pluginId: packageId,
    pluginName: ir.displayName,
    phase: 'import',
    findings: ir.security.findings,
  }).catch((error) => {
    console.warn('[plugin-host] security findings log degraded', error)
  })
  const rows = await listPluginPackages()
  const installed = rows.find((row) => row.id === packageId)
  if (!installed) throw new Error('插件已写入，但重新读取安装结果失败')
  return installed
}

export const setLinkedMcpEnabled = async (
  plugin: PluginPackageRecord,
  enabled: boolean,
) => {
  const ids = new Set(Object.values(plugin.runtimeConfig.linkedMcpServerIds ?? {}))
  if (ids.size === 0) return
  const servers = await listExternalMcpServers()
  const linkedServers = servers.filter((server) => ids.has(server.id))

  if (enabled && linkedServers.length !== ids.size) {
    const missingCount = ids.size - linkedServers.length
    throw new Error(`插件「${plugin.displayName}」有 ${missingCount} 个关联 MCP 已缺失；保持插件停用，重新解析或修复关联后再启用。`)
  }

  const pending = linkedServers
    .filter((server) => server.enabled !== enabled)
    .map((server) => saveExternalMcpServer({
      id: server.id,
      name: server.name,
      slug: server.slug,
      endpointUrl: server.endpointUrl,
      enabled,
    }))
  const results = await Promise.allSettled(pending)
  const failures = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected')
  if (failures.length > 0) {
    const detail = failures
      .map((result) => result.reason instanceof Error ? result.reason.message : String(result.reason))
      .join('；')
    throw new Error(`关联 MCP 状态同步失败（${failures.length} 项）：${detail}`)
  }
}

const updatePluginEnabledFlag = async (
  plugin: PluginPackageRecord,
  enabled: boolean,
): Promise<void> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  const { error } = await supabase
    .from('veyr_plugin_packages')
    .update({ enabled, updated_at: new Date().toISOString() })
    .eq('id', plugin.id)
    .eq('user_id', plugin.userId)
  if (error) throw error
}

export const setPluginEnabled = async (
  plugin: PluginPackageRecord,
  enabled: boolean,
): Promise<void> => {
  if (!enabled) {
    // Fail closed: linked MCPs must be off before the package can claim to be disabled.
    await setLinkedMcpEnabled(plugin, false)
    await updatePluginEnabledFlag(plugin, false)
    return
  }

  await updatePluginEnabledFlag(plugin, true)
  try {
    await setLinkedMcpEnabled(plugin, !isPluginSafeModeLocallyEnabled())
  } catch (mcpError) {
    const rollbackErrors: string[] = []
    try {
      await updatePluginEnabledFlag(plugin, false)
    } catch (rollbackError) {
      rollbackErrors.push(`插件状态回滚失败：${rollbackError instanceof Error ? rollbackError.message : String(rollbackError)}`)
    }
    try {
      await setLinkedMcpEnabled(plugin, false)
    } catch (rollbackError) {
      rollbackErrors.push(`关联 MCP 回滚失败：${rollbackError instanceof Error ? rollbackError.message : String(rollbackError)}`)
    }
    const original = mcpError instanceof Error ? mcpError.message : String(mcpError)
    throw new Error([
      `启用插件失败：${original}`,
      ...rollbackErrors,
    ].join('；'))
  }
}

export const setPluginSafeMode = async (
  userId: string,
  plugins: PluginPackageRecord[],
  enabled: boolean,
): Promise<void> => {
  if (enabled) {
    // Drop the local/runtime gate first, then close every linked MCP.
    await savePluginSafeMode(userId, true)
    const results = await Promise.allSettled(
      plugins.map((plugin) => setLinkedMcpEnabled(plugin, false)),
    )
    const failures = results
      .map((result, index) => ({ result, plugin: plugins[index] }))
      .filter((item): item is { result: PromiseRejectedResult; plugin: PluginPackageRecord } =>
        item.result.status === 'rejected')
    if (failures.length > 0) {
      const detail = failures
        .map(({ result, plugin }) =>
          `${plugin.displayName}：${result.reason instanceof Error ? result.reason.message : String(result.reason)}`)
        .join('；')
      throw new Error(`紧急暂停已经开启，但有 ${failures.length} 个插件的关联 MCP 未确认关闭：${detail}`)
    }
    return
  }

  // Keep safe mode active until every linked MCP is restored to its package state.
  const results = await Promise.allSettled(
    plugins.map((plugin) => setLinkedMcpEnabled(plugin, plugin.enabled)),
  )
  const failures = results
    .map((result, index) => ({ result, plugin: plugins[index] }))
    .filter((item): item is { result: PromiseRejectedResult; plugin: PluginPackageRecord } =>
      item.result.status === 'rejected')
  if (failures.length > 0) {
    const detail = failures
      .map(({ result, plugin }) =>
        `${plugin.displayName}：${result.reason instanceof Error ? result.reason.message : String(result.reason)}`)
      .join('；')
    throw new Error(`仍保持紧急暂停；有 ${failures.length} 个插件的关联 MCP 恢复失败：${detail}`)
  }
  await savePluginSafeMode(userId, false)
}

export const updatePluginActivation = async (
  plugin: PluginPackageRecord,
  activation: PluginRuntimeConfig['activation'],
): Promise<void> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  const nextConfig = {
    ...plugin.runtimeConfig,
    activation: {
      mode: activation.mode,
      keywords: [...new Set(activation.keywords.map((value) => value.trim()).filter(Boolean))].slice(0, 32),
    },
  }
  const { error } = await supabase
    .from('veyr_plugin_runtime_configs')
    .update({ config: toDatabaseJson(nextConfig), updated_at: new Date().toISOString() })
    .eq('plugin_id', plugin.id)
    .eq('user_id', plugin.userId)
  if (error) throw error
}

export const deletePluginPackage = async (
  plugin: PluginPackageRecord,
): Promise<void> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')

  // A failed delete must leave a visible, retryable package instead of an orphan live MCP.
  if (plugin.enabled) {
    await setPluginEnabled(plugin, false)
  } else {
    await setLinkedMcpEnabled(plugin, false)
  }

  const linkedIds = new Set(Object.values(plugin.runtimeConfig.linkedMcpServerIds ?? {}))
  if (linkedIds.size > 0) {
    const servers = await listExternalMcpServers()
    const linkedServers = servers.filter((server) => linkedIds.has(server.id))
    const results = await Promise.allSettled(
      linkedServers.map((server) => deleteExternalMcpServer(server.id)),
    )
    const failures = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected')
    if (failures.length > 0) {
      const detail = failures
        .map((result) => result.reason instanceof Error ? result.reason.message : String(result.reason))
        .join('；')
      throw new Error(`插件已停用，但有 ${failures.length} 个关联 MCP 删除失败；插件记录仍保留，可直接重试删除：${detail}`)
    }
  }

  const { error } = await supabase
    .from('veyr_plugin_packages')
    .delete()
    .eq('id', plugin.id)
    .eq('user_id', plugin.userId)
  if (error) throw error
  const removal = await supabase.storage.from(PLUGIN_PACKAGE_BUCKET).remove([plugin.storagePath])
  if (removal.error) {
    console.warn('[plugin-host] package metadata deleted but raw Storage cleanup failed', removal.error)
  }
}

export const downloadPluginPackage = async (plugin: PluginPackageRecord) => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  const result = await supabase.storage.from(PLUGIN_PACKAGE_BUCKET).download(plugin.storagePath)
  if (result.error) throw result.error
  return result.data
}


const pluginActivationMatches = (
  plugin: PluginPackageRecord,
  turnText: string,
) => {
  const activation = plugin.runtimeConfig.activation
  if (!activation || activation.mode !== 'keywords') return true
  const haystack = turnText.toLocaleLowerCase()
  const keywords = activation.keywords
    .map((value) => value.trim().toLocaleLowerCase())
    .filter(Boolean)
  return keywords.length > 0 && keywords.some((keyword) => haystack.includes(keyword))
}

export type TriggeredPluginClientRuntime = {
  skillCatalog: SkillRuntimeCatalogItem[]
  hookEvents: string[]
}

export const resolveTriggeredPluginClientRuntime = async (
  turnText: string,
): Promise<TriggeredPluginClientRuntime> => {
  if (isPluginSafeModeLocallyEnabled()) {
    return { skillCatalog: [], hookEvents: [] }
  }
  const plugins = await listPluginPackages()
  const catalog = new Map<string, SkillRuntimeCatalogItem>()
  const hookEvents = new Set<string>()
  for (const plugin of plugins) {
    if (!plugin.enabled || !pluginActivationMatches(plugin, turnText)) continue
    for (const skill of plugin.runtimeConfig.skills ?? []) {
      const runtimeName = typeof skill.runtimeName === 'string' ? skill.runtimeName.trim().toLowerCase() : ''
      if (!/^skill_[a-z0-9_]+$/u.test(runtimeName)) continue
      catalog.set(runtimeName, {
        name: runtimeName,
        description: skill.description.slice(0, 240),
        version: 1,
        required: false,
      })
    }
    for (const hook of plugin.runtimeConfig.hooks ?? []) {
      if (hook.status === 'unsupported') continue
      if (typeof hook.event === 'string' && hook.event) hookEvents.add(hook.event)
    }
  }
  return {
    skillCatalog: [...catalog.values()],
    hookEvents: [...hookEvents],
  }
}

export const listTriggeredPluginSkillCatalog = async (
  turnText: string,
): Promise<SkillRuntimeCatalogItem[]> =>
  (await resolveTriggeredPluginClientRuntime(turnText)).skillCatalog

export const readPluginSkillTemplate = async (
  runtimeName: string,
): Promise<{
  name: string
  description: string
  version: number
  content: string
} | null> => {
  if (isPluginSafeModeLocallyEnabled()) return null
  const normalized = runtimeName.trim().toLowerCase()
  if (!/^skill_plugin_[a-z0-9_]+$/u.test(normalized)) return null
  const plugins = await listPluginPackages()
  for (const plugin of plugins) {
    if (!plugin.enabled) continue
    const skillMeta = (plugin.runtimeConfig.skills ?? []).find(
      (skill) => skill.runtimeName?.trim().toLowerCase() === normalized,
    )
    if (!skillMeta) continue
    const blob = await downloadPluginPackage(plugin)
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const filename = plugin.storagePath.split('/').at(-1) || `${plugin.name}.zip`
    const ir = await parsePluginPackageBytes(filename, bytes)
    const skill = ir.skills.find((item) => item.runtimeName === normalized)
    if (!skill) {
      throw new Error(`插件 Skill 已登记但原包中无法重新解析：${normalized}`)
    }
    return {
      name: normalized,
      description: skill.description,
      version: 1,
      content: skill.content,
    }
  }
  return null
}
