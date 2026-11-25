// Shared fail-closed auth helpers for Edge Functions.
//
// Accepted credentials:
//   1. a configured sb_secret_ key in the apikey header — machine callers;
//   2. a real user JWT, re-verified against GoTrue via /auth/v1/user — the
//      web frontend. The gateway cannot verify ES256 tokens (see
//      supabase/config.toml), so functions must re-verify here.
//
// The public anon key is NOT an accepted credential: it ships inside the
// frontend bundle and must be treated as a public constant. GoTrue rejects
// it at /auth/v1/user because it carries no user claims.

import { isApprovedSupabaseSecretKey } from './supabase_secret.ts'

export const timingSafeEqual = (a: string, b: string): boolean => {
  const encoder = new TextEncoder()
  const aBytes = encoder.encode(a)
  const bBytes = encoder.encode(b)
  if (aBytes.length !== bBytes.length) return false
  let diff = 0
  for (let i = 0; i < aBytes.length; i += 1) diff |= aBytes[i] ^ bBytes[i]
  return diff === 0
}

export const getBearerToken = (req: Request): string | null => {
  const authHeader = req.headers.get('authorization')
  if (!authHeader) return null
  const token = authHeader.replace(/^Bearer\s+/i, '').trim()
  return token.length > 0 ? token : null
}

export const getVerifiedUserJwtId = async (req: Request): Promise<string | null> => {
  const authHeader = req.headers.get('authorization')
  if (!authHeader) return null
  const apikey = req.headers.get('apikey')?.trim() ?? ''
  if (!apikey) return null
  const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim() ?? ''
  if (!supabaseUrl) return null
  try {
    const authResponse = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/auth/v1/user`, {
      headers: { apikey, Authorization: authHeader },
      redirect: 'error',
    })
    if (!authResponse.ok) return null
    const payload = await authResponse.json() as { id?: unknown }
    return typeof payload?.id === 'string' && payload.id.trim() ? payload.id.trim() : null
  } catch {
    return null
  }
}

export const isVerifiedUserJwt = async (req: Request): Promise<boolean> =>
  Boolean(await getVerifiedUserJwtId(req))

// The approved Edge secret API key or a verified user JWT. Machine callers
// cannot authenticate with another project secret key (for example the Mac
// mini Runtime key) even though it is present in SUPABASE_SECRET_KEYS.
export const verifyAuth = async (req: Request): Promise<boolean> => {
  const apiKey = req.headers.get('apikey')?.trim()
  if (apiKey && isApprovedSupabaseSecretKey(apiKey)) return true

  const token = getBearerToken(req)
  if (!token) return false
  return await isVerifiedUserJwt(req)
}


// Owner-only Edge Functions may also be called by the project's approved
// machine secret. A browser JWT must resolve to the configured owner UUID;
// merely being a valid account is insufficient for owner data or owner-paid
// external APIs.
export const verifyOwnerOrMachine = async (req: Request, ownerUserId: string): Promise<boolean> => {
  const apiKey = req.headers.get('apikey')?.trim()
  if (apiKey && isApprovedSupabaseSecretKey(apiKey)) return true

  const verifiedUserId = await getVerifiedUserJwtId(req)
  return Boolean(verifiedUserId && timingSafeEqual(verifiedUserId, ownerUserId))
}

// Shared-secret header check for machine callers that hold no Supabase key
// (e.g. the iOS Shortcut reporting device status). Fails closed when either
// the header or the expected env value is missing.
export const verifySharedSecret = (req: Request, headerName: string, envName: string): boolean => {
  const provided = req.headers.get(headerName)?.trim()
  const expected = Deno.env.get(envName)?.trim()
  if (!provided || !expected) return false
  return timingSafeEqual(provided, expected)
}
