import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.110.8'
import { requireUuidEnv } from './owner.ts'

// All About Book 独立 Supabase 实例（AAB_*）的跨项目访问：
// service role 直连，工具内一律用 AAB_USER_ID 圈定数据归属。
export const AAB_USER_ID = requireUuidEnv('AAB_USER_ID')

// AAB has its own external schema; erase only the generated schema generic at this boundary.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AabSupabaseClient = SupabaseClient<any, 'public', 'public', any, any>

let aabClient: AabSupabaseClient | null = null

export function getAabClient() {
  if (aabClient) return aabClient
  const url = Deno.env.get('AAB_SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('AAB_SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !serviceRoleKey) {
    throw new Error('AAB_SUPABASE_URL or AAB_SUPABASE_SERVICE_ROLE_KEY not configured')
  }
  aabClient = createClient(url, serviceRoleKey) as AabSupabaseClient
  return aabClient
}
