import { supabase } from '../supabase/client'

export type CostInspectorRow = {
  day: string | null
  module: string | null
  provider: string | null
  model: string | null
  success: boolean | null
  calls: number
  promptTokens: number
  completionTokens: number
  cachedTokens: number
  cacheWriteTokens: number
  uncachedInputTokens: number
  costUsd: number
  toolRounds: number
  requestPayloadBytes: number
  historyBytes: number
  systemPromptBytes: number
  toolSchemaBytes: number
  retrievalBytes: number
  cacheHitRatio: number
  averageContextBuildMs: number | null
  averageProviderTtftMs: number | null
  averageTotalLatencyMs: number | null
}
export const fetchCostInspector = async (): Promise<CostInspectorRow[]> => {
  if (!supabase) return []
  const from = new Date()
  from.setDate(from.getDate() - 30)
  const { data, error } = await supabase
    .from('llm_usage_daily')
    .select('day,module,provider,model,success,calls,prompt_tokens,completion_tokens,cached_tokens,cache_write_tokens,cost_usd,tool_rounds,request_payload_bytes,history_bytes,system_prompt_bytes,tool_schema_bytes,retrieval_bytes,avg_context_build_ms,avg_provider_ttft_ms,avg_total_latency_ms')
    .gte('day', from.toISOString().slice(0, 10))
    .order('day', { ascending: false })
    .limit(300)
  if (error) throw error
  return (data ?? []).map((row) => {
    const prompt = Number(row.prompt_tokens ?? 0)
    const cached = Number(row.cached_tokens ?? 0)
    return {
      day: row.day,
      module: row.module,
      provider: row.provider,
      model: row.model,
      success: row.success,
      calls: Number(row.calls ?? 0),
      promptTokens: prompt,
      completionTokens: Number(row.completion_tokens ?? 0),
      cachedTokens: cached,
      cacheWriteTokens: Number(row.cache_write_tokens ?? 0),
      uncachedInputTokens: Math.max(0, prompt - cached),
      costUsd: Number(row.cost_usd ?? 0),
      toolRounds: Number(row.tool_rounds ?? 0),
      requestPayloadBytes: Number(row.request_payload_bytes ?? 0),
      historyBytes: Number(row.history_bytes ?? 0),
      systemPromptBytes: Number(row.system_prompt_bytes ?? 0),
      toolSchemaBytes: Number(row.tool_schema_bytes ?? 0),
      retrievalBytes: Number(row.retrieval_bytes ?? 0),
      cacheHitRatio: prompt > 0 ? cached / prompt : 0,
      averageContextBuildMs: row.avg_context_build_ms === null ? null : Number(row.avg_context_build_ms),
      averageProviderTtftMs: row.avg_provider_ttft_ms === null ? null : Number(row.avg_provider_ttft_ms),
      averageTotalLatencyMs: row.avg_total_latency_ms === null ? null : Number(row.avg_total_latency_ms),
    }
  })
}
