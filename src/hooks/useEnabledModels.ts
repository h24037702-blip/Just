import { createLatestRequestGate } from '../lib/latestRequestGate'
import { useEffect, useMemo, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { fetchEnabledModelsWithProviders, fetchLlmProviders } from '../storage/llmProviders'

export type EnabledModelOption = {
  id: string
  label: string
}

export const useEnabledModels = (user: User | null) => {
  const [enabledModelIds, setEnabledModelIds] = useState<string[]>([])
  const [enabledModelOptions, setEnabledModelOptions] = useState<EnabledModelOption[]>([])
  const [enabledModelRecords, setEnabledModelRecords] = useState<Awaited<ReturnType<typeof fetchEnabledModelsWithProviders>>>([])
  const [allEnabledModelRecords, setAllEnabledModelRecords] = useState<Awaited<ReturnType<typeof fetchEnabledModelsWithProviders>>>([])
  const [activeProviderBaseUrl, setActiveProviderBaseUrl] = useState('')
  const [defaultModelId, setDefaultModelId] = useState<string | null>(null)
  const [loadedOwnerId, setLoadedOwnerId] = useState<string | null>(null)
  const userId = user?.id ?? null

  useEffect(() => {
    let active = true
    const requests = createLatestRequestGate()
    if (!userId) {
      return () => {
        active = false
      }
    }

    const load = async () => {
      const isLatest = requests.begin()
      try {
        const [providers, rows] = await Promise.all([
          fetchLlmProviders(userId),
          fetchEnabledModelsWithProviders(userId),
        ])
        const activeProvider = providers.find((item) => item.active) ?? null
        if (!active || !isLatest()) return
        setLoadedOwnerId(userId)
        setActiveProviderBaseUrl(activeProvider?.baseUrl ?? '')
        setAllEnabledModelRecords(rows)
        if (!activeProvider) {
          setEnabledModelIds([])
          setEnabledModelOptions([])
          setEnabledModelRecords([])
          setDefaultModelId(null)
          return
        }

        const scoped = rows.filter((item) => item.providerId === activeProvider.id)
        const ids = scoped.map((item) => item.modelId)
        const options = scoped.map((item) => ({
          id: item.modelId,
          label: `${item.displayName || item.modelId} (via ${item.providerDisplayName})`,
        }))
        const defaultRow = scoped.find((item) => item.isDefault) ?? scoped[0] ?? null
        if (!active || !isLatest()) {
          return
        }
        setEnabledModelIds(ids)
        setEnabledModelOptions(options)
        setEnabledModelRecords(scoped)
        setDefaultModelId(defaultRow?.modelId ?? null)
      } catch (error) {
        if (!active || !isLatest()) {
          return
        }
        console.warn('读取已启用模型失败，保留最后已知模型状态', error)
      }
    }

    void load()
    const handleModelsChanged = () => { void load() }
    window.addEventListener('veyr-enabled-models-changed', handleModelsChanged)

    return () => {
      active = false
      requests.invalidate()
      window.removeEventListener('veyr-enabled-models-changed', handleModelsChanged)
    }
  }, [userId])

  const safeEnabledIds = useMemo(() => (userId && loadedOwnerId === userId ? enabledModelIds : []), [enabledModelIds, userId, loadedOwnerId])
  const safeEnabledOptions = useMemo(() => (userId && loadedOwnerId === userId ? enabledModelOptions : []), [enabledModelOptions, userId, loadedOwnerId])
  const safeEnabledRecords = useMemo(() => (userId && loadedOwnerId === userId ? enabledModelRecords : []), [enabledModelRecords, userId, loadedOwnerId])
  const safeAllEnabledRecords = useMemo(() => (userId && loadedOwnerId === userId ? allEnabledModelRecords : []), [allEnabledModelRecords, userId, loadedOwnerId])
  const safeDefaultModelId = userId && loadedOwnerId === userId ? defaultModelId : null

  return {
    activeProviderBaseUrl: userId && loadedOwnerId === userId ? activeProviderBaseUrl : '',
    enabledModelIds: safeEnabledIds,
    enabledModelOptions: safeEnabledOptions,
    enabledModelRecords: safeEnabledRecords,
    allEnabledModelRecords: safeAllEnabledRecords,
    defaultModelId: safeDefaultModelId,
  }
}
