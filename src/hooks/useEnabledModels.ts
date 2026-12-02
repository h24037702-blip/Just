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
  const [defaultModelId, setDefaultModelId] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    if (!user) {
      return () => {
        active = false
      }
    }

    const load = async () => {
      try {
        const [providers, rows] = await Promise.all([
          fetchLlmProviders(user.id),
          fetchEnabledModelsWithProviders(user.id),
        ])
        const activeProvider = providers.find((item) => item.active) ?? null
        if (!active) return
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
        if (!active) {
          return
        }
        setEnabledModelIds(ids)
        setEnabledModelOptions(options)
        setEnabledModelRecords(scoped)
        setDefaultModelId(defaultRow?.modelId ?? null)
      } catch (error) {
        if (!active) {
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
      window.removeEventListener('veyr-enabled-models-changed', handleModelsChanged)
    }
  }, [user])

  const safeEnabledIds = useMemo(() => (user ? enabledModelIds : []), [enabledModelIds, user])
  const safeEnabledOptions = useMemo(() => (user ? enabledModelOptions : []), [enabledModelOptions, user])
  const safeEnabledRecords = useMemo(() => (user ? enabledModelRecords : []), [enabledModelRecords, user])
  const safeAllEnabledRecords = useMemo(() => (user ? allEnabledModelRecords : []), [allEnabledModelRecords, user])
  const safeDefaultModelId = user ? defaultModelId : null

  return {
    enabledModelIds: safeEnabledIds,
    enabledModelOptions: safeEnabledOptions,
    enabledModelRecords: safeEnabledRecords,
    allEnabledModelRecords: safeAllEnabledRecords,
    defaultModelId: safeDefaultModelId,
  }
}
