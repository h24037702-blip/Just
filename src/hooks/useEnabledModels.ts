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
        const providers = await fetchLlmProviders(user.id)
        const activeProvider = providers.find((item) => item.active) ?? null
        if (!activeProvider) {
          if (!active) return
          setEnabledModelIds([])
          setEnabledModelOptions([])
          setEnabledModelRecords([])
          setDefaultModelId(null)
          return
        }

        const rows = await fetchEnabledModelsWithProviders(user.id)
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
      } catch {
        if (!active) {
          return
        }
        setEnabledModelIds([])
        setEnabledModelOptions([])
        setDefaultModelId(null)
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
  const safeDefaultModelId = user ? defaultModelId : null

  return {
    enabledModelIds: safeEnabledIds,
    enabledModelOptions: safeEnabledOptions,
    enabledModelRecords: safeEnabledRecords,
    defaultModelId: safeDefaultModelId,
  }
}
