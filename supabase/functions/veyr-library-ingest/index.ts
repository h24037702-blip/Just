import { serve } from 'https://deno.land/std@0.208.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { isAllowedBrowserOrigin, PRIMARY_BROWSER_ORIGIN } from '../_shared/cors.ts'
import { deleteLibraryObject, getDefaultLibraryStorageProvider, headLibraryObject, writeLibraryObject, type LibraryStorageProvider } from '../_shared/library_storage.ts'

const corsBase = {
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin',
}

const withCors = (request: Request, response: Response): Response => {
  const headers = new Headers(response.headers)
  const origin = request.headers.get('origin')
  headers.set('Access-Control-Allow-Origin', origin && isAllowedBrowserOrigin(origin) ? origin : PRIMARY_BROWSER_ORIGIN)
  for (const [key, value] of Object.entries(corsBase)) headers.set(key, value)
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

const json = (payload: unknown, status = 200) => new Response(JSON.stringify(payload), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', ...corsBase },
})

const basename = (key: string): string => {
  const value = key.replace(/\\/g, '/').replace(/\/+$/, '')
  return value.slice(value.lastIndexOf('/') + 1).trim()
}

const libraryStorageObjectName = (displayFileName: string): string => {
  const match = displayFileName.trim().toLowerCase().match(/\.([a-z0-9]{1,12})$/u)
  return `source${match ? `.${match[1]}` : ''}`
}

const normalizedProvider = (raw: unknown): LibraryStorageProvider | undefined => {
  if (raw == null || raw === '') return undefined
  const value = String(raw).trim().toLowerCase()
  if (value === 'r2' || value === 'supabase') return value
  throw new Error('invalid storage provider')
}

serve(async (request) => {
  if (request.method === 'OPTIONS') return withCors(request, new Response(null, { status: 204 }))
  if (request.method !== 'POST') return withCors(request, json({ error: 'method not allowed' }, 405))

  const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim()
  const authorization = request.headers.get('authorization')
  const apikey = request.headers.get('apikey')?.trim()
  if (!supabaseUrl) return withCors(request, json({ error: 'Supabase environment is not configured' }, 500))
  if (!authorization || !apikey) return withCors(request, json({ error: 'missing authentication' }, 401))

  const client = createClient(supabaseUrl, apikey, {
    global: { headers: { Authorization: authorization, apikey } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: { user }, error: authError } = await client.auth.getUser()
  if (authError || !user?.id) return withCors(request, json({ error: 'invalid session' }, 401))

  try {
    const body = await request.json() as {
      op?: 'register' | 'promote_chat_asset' | 'delete_file'
      key?: string
      provider?: LibraryStorageProvider
      bucket?: string
      fileName?: string
      sizeBytes?: number | null
      sha256?: string | null
      metadata?: Record<string, unknown>
      chatAssetId?: string
      fileId?: string
    }

    if (body.op === 'promote_chat_asset') {
      const chatAssetId = String(body.chatAssetId || '').trim()
      if (!chatAssetId) throw new Error('missing chat asset id')

      const { data: existing, error: existingError } = await client
        .from('veyr_library_files')
        .select('id,parse_status')
        .eq('user_id', user.id)
        .eq('source_chat_asset_id', chatAssetId)
        .maybeSingle()
      if (existingError) throw existingError
      if (existing?.id) {
        const { data: activeJob, error: jobError } = await client
          .from('veyr_parse_jobs')
          .select('id,status')
          .eq('user_id', user.id)
          .eq('file_id', existing.id)
          .in('status', ['queued', 'running', 'paused', 'failed'])
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle()
        if (jobError) throw jobError
        return withCors(request, json({ ok: true, file_id: existing.id, parse_job_id: activeJob?.id ?? null, parse_status: existing.parse_status, existing: true }))
      }

      const { data: asset, error: assetError } = await client
        .from('veyr_chat_assets')
        .select('id,user_id,session_id,origin_message_id,kind,source,filename,mime_type,size_bytes,storage_path')
        .eq('id', chatAssetId)
        .eq('user_id', user.id)
        .maybeSingle()
      if (assetError) throw assetError
      if (!asset) return withCors(request, json({ error: 'chat asset not found' }, 404))
      if (asset.kind !== 'file') return withCors(request, json({ error: 'only file chat assets can be promoted to the document Library' }, 422))

      const { data: sourceBlob, error: downloadError } = await client.storage
        .from('veyr-chat-assets')
        .download(asset.storage_path)
      if (downloadError || !sourceBlob) throw downloadError || new Error('failed to read chat asset')

      const provider = getDefaultLibraryStorageProvider()
      const targetKey = `chat-assets/${asset.id}/${libraryStorageObjectName(asset.filename)}`
      const written = await writeLibraryObject({
        userId: user.id,
        key: targetKey,
        provider,
        body: sourceBlob,
        contentType: asset.mime_type || sourceBlob.type || 'application/octet-stream',
        upsert: true,
      })
      const head = await headLibraryObject({ userId: user.id, key: written.key, provider })
      if (!head) throw new Error('promoted Library object is missing')

      const metadata = {
        source: 'chat_asset',
        chat_asset_id: asset.id,
        chat_asset_source: asset.source,
        origin_session_id: asset.session_id,
        origin_message_id: asset.origin_message_id,
      }
      const { data: registered, error: registerError } = await client.rpc('veyr_register_library_file', {
        p_storage_provider: provider,
        p_storage_bucket: 'veyr-library',
        p_storage_path: head.key,
        p_file_name: asset.filename,
        p_mime_type: asset.mime_type,
        p_size_bytes: head.size ?? asset.size_bytes,
        p_etag: head.etag,
        p_source_modified_at: head.lastModified,
        p_sha256: null,
        p_metadata: metadata,
      })
      if (registerError) throw registerError
      const row = Array.isArray(registered) ? registered[0] : registered
      if (!row?.file_id) throw new Error('Library registration did not return file id')
      const { error: linkError } = await client
        .from('veyr_library_files')
        .update({ source_chat_asset_id: asset.id })
        .eq('id', row.file_id)
        .eq('user_id', user.id)
      if (linkError) throw linkError
      return withCors(request, json({ ok: true, ...row, source_chat_asset_id: asset.id, existing: false }))
    }

    if (body.op === 'delete_file') {
      const fileId = String(body.fileId || '').trim()
      if (!fileId) throw new Error('missing file id')
      const { data: deleted, error: deleteError } = await client.rpc('veyr_delete_library_file_record', { p_file_id: fileId })
      if (deleteError) throw deleteError
      const row = Array.isArray(deleted) ? deleted[0] : deleted
      if (!row?.storage_path) throw new Error('Library delete did not return storage coordinates')
      let storageWarning: string | null = null
      try {
        await deleteLibraryObject({
          userId: user.id,
          key: row.storage_path,
          provider: normalizedProvider(row.storage_provider),
          bucket: row.storage_bucket || 'veyr-library',
        })
      } catch (cleanupError) {
        storageWarning = cleanupError instanceof Error ? cleanupError.message : String(cleanupError)
      }
      return withCors(request, json({ ok: true, file_id: fileId, storage_cleanup_warning: storageWarning }))
    }

    const key = String(body.key || '').trim()
    if (!key) throw new Error('missing object key')
    const provider = normalizedProvider(body.provider)
    const bucket = String(body.bucket || 'veyr-library').trim() || 'veyr-library'
    const head = await headLibraryObject({ userId: user.id, key, provider, bucket })
    if (!head) return withCors(request, json({ error: 'object not found' }, 404))

    const fileName = String(body.fileName || basename(key)).trim()
    if (!fileName) throw new Error('missing file name')

    const clientReportedSize = typeof body.sizeBytes === 'number' && Number.isFinite(body.sizeBytes) && body.sizeBytes >= 0
      ? Math.floor(body.sizeBytes)
      : null
    const { data, error } = await client.rpc('veyr_register_library_file', {
      p_storage_provider: provider || (Deno.env.get('VEYR_LIBRARY_R2_URL')?.trim() ? 'r2' : 'supabase'),
      p_storage_bucket: bucket,
      p_storage_path: head.key,
      p_file_name: fileName,
      p_mime_type: head.contentType,
      p_size_bytes: head.size ?? clientReportedSize,
      p_etag: head.etag,
      p_source_modified_at: head.lastModified,
      p_sha256: body.sha256 || null,
      p_metadata: body.metadata || {},
    })
    if (error) throw error

    const row = Array.isArray(data) ? data[0] : data
    return withCors(request, json({ ok: true, ...row }))
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const status = /^(missing object key|missing file name|missing chat asset id|missing file id|invalid storage provider)$/u.test(message) ? 400 : 500
    return withCors(request, json({ error: message }, status))
  }
})
