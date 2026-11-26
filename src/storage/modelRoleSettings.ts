import { supabase } from '../supabase/client'

export type ModelRole = 'vision' | 'summarizer' | 'memory_extract'

export type ModelRoleSetting = {
  role: ModelRole
  providerId: string | null
  modelId: string
}

// Release schema may be ahead of generated types; keep this compatibility cast isolated here.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = () => supabase as any

export const fetchModelRoleSetting = async (
  userId: string,
  role: ModelRole,
): Promise<ModelRoleSetting> => {
  if (!supabase) return { role, providerId: null, modelId: '' }
  const { data, error } = await db()
    .from('veyr_model_role_settings')
    .select('role,provider_id,model_id')
    .eq('user_id', userId)
    .eq('role', role)
    .maybeSingle()
  if (error) throw error
  return {
    role,
    providerId: typeof data?.provider_id === 'string' ? data.provider_id : null,
    modelId: typeof data?.model_id === 'string' ? data.model_id : '',
  }
}

export const saveModelRoleSetting = async (
  userId: string,
  setting: ModelRoleSetting,
): Promise<ModelRoleSetting> => {
  if (!supabase) throw new Error('Supabase client unavailable')
  const payload = {
    user_id: userId,
    role: setting.role,
    provider_id: setting.providerId || null,
    model_id: setting.modelId.trim(),
    updated_at: new Date().toISOString(),
  }
  const { data, error } = await db()
    .from('veyr_model_role_settings')
    .upsert(payload, { onConflict: 'user_id,role' })
    .select('role,provider_id,model_id')
    .single()
  if (error) throw error
  return {
    role: setting.role,
    providerId: typeof data?.provider_id === 'string' ? data.provider_id : null,
    modelId: typeof data?.model_id === 'string' ? data.model_id : '',
  }
}
