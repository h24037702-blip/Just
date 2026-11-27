import { createClient } from '@supabase/supabase-js'
import type { Database } from './database.types'

const rawSupabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

const normalizeSupabaseProjectUrl = (value: string | undefined): string | undefined => {
  const trimmed = value?.trim()
  if (!trimmed) return undefined
  try {
    const url = new URL(trimmed)
    return url.origin
  } catch {
    return trimmed.replace(/\/(?:rest|auth|storage|functions)\/v1\/?$/i, '').replace(/\/+$/, '')
  }
}

const supabaseUrl = normalizeSupabaseProjectUrl(rawSupabaseUrl)

export const supabasePublicConfig =
  supabaseUrl && supabaseAnonKey
    ? {
        url: supabaseUrl,
        publishableKey: supabaseAnonKey,
      }
    : null

export const supabase =
  supabaseUrl && supabaseAnonKey
    ? createClient<Database>(supabaseUrl, supabaseAnonKey, {
        auth: {
          detectSessionInUrl: true,
          persistSession: true,
        },
      })
    : null
