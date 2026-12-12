import { supabase } from '../supabase/client'

export type ChatAsset = {
  id: string
  userId: string
  sessionId: string | null
  originMessageId: string | null
  kind: 'image' | 'file'
  source: 'upload' | 'generated'
  filename: string
  mimeType: string
  sizeBytes: number | null
  storagePath: string
  thumbnailPath: string | null
  width: number | null
  height: number | null
  prompt: string | null
  providerId: string | null
  modelId: string | null
  parentAssetIds: string[]
  contentHash: string | null
  visualDigest: string | null
  visualDigestContentHash: string | null
  visualDigestModel: string | null
  visualDigestUpdatedAt: string | null
  visualVisibleUntilTurn: number
  createdAt: string
}

const BUCKET = 'veyr-chat-assets'
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024
const THUMB_MAX_EDGE = 512
const signedUrlCache = new Map<string, { url: string; expiresAt: number }>()
const assetCache = new Map<string, ChatAsset>()

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = () => supabase as any

const mapAsset = (row: Record<string, unknown>): ChatAsset => ({
  id: String(row.id ?? ''),
  userId: String(row.user_id ?? ''),
  sessionId: typeof row.session_id === 'string' ? row.session_id : null,
  originMessageId: typeof row.origin_message_id === 'string' ? row.origin_message_id : null,
  kind: row.kind === 'image' ? 'image' : 'file',
  source: row.source === 'generated' ? 'generated' : 'upload',
  filename: String(row.filename ?? 'attachment'),
  mimeType: String(row.mime_type ?? 'application/octet-stream'),
  sizeBytes: typeof row.size_bytes === 'number' ? row.size_bytes : null,
  storagePath: String(row.storage_path ?? ''),
  thumbnailPath: typeof row.thumbnail_path === 'string' ? row.thumbnail_path : null,
  width: typeof row.width === 'number' ? row.width : null,
  height: typeof row.height === 'number' ? row.height : null,
  prompt: typeof row.prompt === 'string' ? row.prompt : null,
  providerId: typeof row.provider_id === 'string' ? row.provider_id : null,
  modelId: typeof row.model_id === 'string' ? row.model_id : null,
  parentAssetIds: Array.isArray(row.parent_asset_ids) ? row.parent_asset_ids.map(String) : [],
  contentHash: typeof row.content_hash === 'string' ? row.content_hash : null,
  visualDigest: typeof row.visual_digest === 'string' ? row.visual_digest : null,
  visualDigestContentHash: typeof row.visual_digest_content_hash === 'string' ? row.visual_digest_content_hash : null,
  visualDigestModel: typeof row.visual_digest_model === 'string' ? row.visual_digest_model : null,
  visualDigestUpdatedAt: typeof row.visual_digest_updated_at === 'string' ? row.visual_digest_updated_at : null,
  visualVisibleUntilTurn: typeof row.visual_visible_until_turn === 'number' ? row.visual_visible_until_turn : 0,
  createdAt: String(row.created_at ?? ''),
})

const sanitizeFilename = (name: string) => {
  const trimmed = name.trim() || 'attachment'
  const invalidFilenameCharacters = '\\/:*?"<>|'
  return Array.from(trimmed, (character) => {
    const codePoint = character.codePointAt(0) ?? 0
    return codePoint < 32 || invalidFilenameCharacters.includes(character) ? '_' : character
  }).join('').slice(0, 180)
}

const safeStorageExtension = (name: string) => {
  const match = name.trim().toLowerCase().match(/\.([a-z0-9]{1,12})$/u)
  return match ? `.${match[1]}` : ''
}

const chatAssetStorageObjectName = (displayFilename: string) =>
  `source${safeStorageExtension(displayFilename)}`


const readImageDimensions = (file: File): Promise<{ width: number; height: number }> =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const dimensions = { width: img.naturalWidth, height: img.naturalHeight }
      URL.revokeObjectURL(url)
      resolve(dimensions)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('无法读取图片尺寸'))
    }
    img.src = url
  })

const makeImageThumbnail = async (file: Blob): Promise<{ blob: Blob; sourceWidth: number; sourceHeight: number } | null> => {
  if (file.type && !file.type.startsWith('image/')) return null
  try {
    const bitmap = await createImageBitmap(file)
    const sourceWidth = bitmap.width
    const sourceHeight = bitmap.height
    const scale = Math.min(1, THUMB_MAX_EDGE / Math.max(sourceWidth, sourceHeight))
    const width = Math.max(1, Math.round(sourceWidth * scale))
    const height = Math.max(1, Math.round(sourceHeight * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) {
      bitmap.close()
      return null
    }
    context.drawImage(bitmap, 0, 0, width, height)
    bitmap.close()
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.78))
    return blob ? { blob, sourceWidth, sourceHeight } : null
  } catch (error) {
    console.warn('生成附件缩略图失败，将只保存原图', error)
    return null
  }
}


const isMissingContentHashColumn = (error: unknown) => {
  if (!error || typeof error !== 'object') return false
  const record = error as Record<string, unknown>
  const text = [record.message, record.details, record.hint, record.code]
    .filter((value): value is string => typeof value === 'string')
    .join(' ')
  return /content_hash|column.*not found|schema cache/i.test(text)
}

const sha256Blob = async (blob: Blob) => {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export const uploadChatAsset = async (userId: string, sessionId: string | null, file: File): Promise<ChatAsset> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  if (file.size <= 0) throw new Error('文件为空')
  if (file.size > MAX_UPLOAD_BYTES) throw new Error('附件不能超过 25MB')

  const assetId = crypto.randomUUID()
  const filename = sanitizeFilename(file.name)
  const kind: 'image' | 'file' = file.type.startsWith('image/') ? 'image' : 'file'
  const dimensions = kind === 'image' ? await readImageDimensions(file).catch(() => null) : null

  let contentHash: string | null = null
  let contentHashSupported = kind === 'image'
  let reusableAsset: ChatAsset | null = null

  if (kind === 'image') {
    contentHash = await sha256Blob(file)
    const { data: existingData, error: existingError } = await db().from('veyr_chat_assets')
      .select('*')
      .eq('user_id', userId)
      .eq('kind', 'image')
      .eq('source', 'upload')
      .eq('content_hash', contentHash)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (existingError) {
      if (isMissingContentHashColumn(existingError)) {
        contentHashSupported = false
      } else {
        throw existingError
      }
    } else if (existingData) {
      reusableAsset = mapAsset(existingData as Record<string, unknown>)
    }
  }

  if (reusableAsset && contentHashSupported) {
    const { data, error } = await db().from('veyr_chat_assets').insert({
      id: assetId,
      user_id: userId,
      session_id: sessionId,
      kind,
      source: 'upload',
      filename,
      mime_type: file.type || reusableAsset.mimeType || 'application/octet-stream',
      size_bytes: file.size,
      storage_path: reusableAsset.storagePath,
      thumbnail_path: reusableAsset.thumbnailPath,
      width: dimensions?.width ?? reusableAsset.width,
      height: dimensions?.height ?? reusableAsset.height,
      content_hash: contentHash,
    }).select('*').single()
    if (error || !data) throw error ?? new Error('登记复用附件失败')
    const asset = mapAsset(data as Record<string, unknown>)
    assetCache.set(asset.id, asset)
    return asset
  }

  const storageScope = sessionId ?? 'library'
  const storagePath = `${userId}/${storageScope}/${assetId}/${chatAssetStorageObjectName(filename)}`
  const { error: uploadError } = await supabase.storage.from(BUCKET).upload(storagePath, file, {
    contentType: file.type || 'application/octet-stream',
    upsert: false,
  })
  if (uploadError) throw uploadError

  let thumbnailPath: string | null = null
  if (kind === 'image') {
    const thumbnail = await makeImageThumbnail(file)
    if (thumbnail) {
      thumbnailPath = `${userId}/${storageScope}/${assetId}/thumb.webp`
      const { error: thumbError } = await supabase.storage.from(BUCKET).upload(thumbnailPath, thumbnail.blob, {
        contentType: 'image/webp',
        upsert: false,
      })
      if (thumbError) {
        console.warn('上传缩略图失败，将使用原图懒加载', thumbError)
        thumbnailPath = null
      }
    }
  }

  const insertPayload: Record<string, unknown> = {
    id: assetId,
    user_id: userId,
    session_id: sessionId,
    kind,
    source: 'upload',
    filename,
    mime_type: file.type || 'application/octet-stream',
    size_bytes: file.size,
    storage_path: storagePath,
    thumbnail_path: thumbnailPath,
    width: dimensions?.width ?? null,
    height: dimensions?.height ?? null,
  }
  if (contentHash && contentHashSupported) insertPayload.content_hash = contentHash

  const { data, error } = await db().from('veyr_chat_assets').insert(insertPayload).select('*').single()
  if (error || !data) {
    await supabase.storage.from(BUCKET).remove([storagePath, ...(thumbnailPath ? [thumbnailPath] : [])])
    throw error ?? new Error('登记附件失败')
  }
  const asset = mapAsset(data as Record<string, unknown>)
  assetCache.set(asset.id, asset)
  return asset
}

export const uploadImageLibraryAsset = async (file: File): Promise<ChatAsset> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  if (!file.type.startsWith('image/')) throw new Error('请选择图片文件')
  if (file.size <= 0) throw new Error('文件为空')
  if (file.size > MAX_UPLOAD_BYTES) throw new Error('图片不能超过 25MB')

  const { data: authData, error: authError } = await supabase.auth.getUser()
  if (authError) throw authError
  const userId = authData.user?.id
  if (!userId) throw new Error('需要先登录才能上传图片')

  const contentHash = await sha256Blob(file)
  const { data: existingData, error: existingError } = await db().from('veyr_chat_assets')
    .select('*')
    .eq('user_id', userId)
    .eq('kind', 'image')
    .eq('source', 'upload')
    .eq('content_hash', contentHash)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (!existingError && existingData) {
    const existing = mapAsset(existingData as Record<string, unknown>)
    assetCache.set(existing.id, existing)
    return existing
  }
  if (existingError && !isMissingContentHashColumn(existingError)) throw existingError

  return uploadChatAsset(userId, null, file)
}

export const listChatImageAssets = async (options: {
  source?: 'all' | 'upload' | 'generated'
  limit?: number
} = {}): Promise<ChatAsset[]> => {
  if (!supabase) return []
  const limit = Math.min(Math.max(Math.trunc(options.limit ?? 120), 1), 240)
  let query = db().from('veyr_chat_assets')
    .select('*')
    .eq('kind', 'image')
    .order('created_at', { ascending: false })
    .limit(limit)
  if (options.source && options.source !== 'all') query = query.eq('source', options.source)
  const { data, error } = await query
  if (error) throw error
  const rows = (data ?? []).map((row: Record<string, unknown>) => mapAsset(row))
  for (const asset of rows) assetCache.set(asset.id, asset)
  return rows
}

export const fetchChatAssets = async (ids: string[]): Promise<ChatAsset[]> => {
  if (!supabase) return []
  const unique = [...new Set(ids.filter(Boolean))]
  if (!unique.length) return []
  const missing = unique.filter((id) => !assetCache.has(id))
  if (missing.length) {
    const { data, error } = await db().from('veyr_chat_assets').select('*').in('id', missing)
    if (error) throw error
    for (const row of data ?? []) {
      const asset = mapAsset(row as Record<string, unknown>)
      assetCache.set(asset.id, asset)
    }
  }
  return unique.flatMap((id) => assetCache.get(id) ? [assetCache.get(id)!] : [])
}


export type ChatAssetDeleteImpact = {
  messageLinked: boolean
  childAssetIds: string[]
  wikiEntryIds: string[]
  libraryFileIds: string[]
}

export const inspectChatAssetDeleteImpact = async (asset: ChatAsset): Promise<ChatAssetDeleteImpact> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  const [children, wiki, library] = await Promise.all([
    db().from('veyr_chat_assets')
      .select('id')
      .eq('user_id', asset.userId)
      .contains('parent_asset_ids', [asset.id])
      .limit(20),
    db().from('wiki_entries')
      .select('id')
      .eq('user_id', asset.userId)
      .or(`primary_asset_id.eq.${asset.id},secondary_asset_id.eq.${asset.id}`)
      .limit(20),
    db().from('veyr_library_files')
      .select('id')
      .eq('user_id', asset.userId)
      .eq('source_chat_asset_id', asset.id)
      .limit(20),
  ])
  if (children.error) throw children.error
  if (wiki.error) throw wiki.error
  if (library.error) throw library.error
  return {
    messageLinked: Boolean(asset.originMessageId),
    childAssetIds: (children.data ?? []).map((row: { id?: unknown }) => String(row.id ?? '')).filter(Boolean),
    wikiEntryIds: (wiki.data ?? []).map((row: { id?: unknown }) => String(row.id ?? '')).filter(Boolean),
    libraryFileIds: (library.data ?? []).map((row: { id?: unknown }) => String(row.id ?? '')).filter(Boolean),
  }
}

export const deleteChatAsset = async (asset: ChatAsset) => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  const { error: deleteError } = await db().from('veyr_chat_assets')
    .delete()
    .eq('user_id', asset.userId)
    .eq('id', asset.id)
  if (deleteError) throw deleteError

  const storagePaths = [...new Set([asset.storagePath, asset.thumbnailPath].filter((value): value is string => Boolean(value)))]
  let storageCleanupWarning: string | null = null
  const { data: sharedRows, error: sharedError } = await db().from('veyr_chat_assets')
    .select('id')
    .eq('user_id', asset.userId)
    .eq('storage_path', asset.storagePath)
    .limit(1)
  if (sharedError) {
    storageCleanupWarning = `无法确认共享 Storage 引用：${sharedError.message ?? String(sharedError)}`
  } else if ((sharedRows ?? []).length === 0 && storagePaths.length > 0) {
    const { error: storageError } = await supabase.storage.from(BUCKET).remove(storagePaths)
    if (storageError) storageCleanupWarning = storageError.message
    for (const path of storagePaths) signedUrlCache.delete(path)
  }
  assetCache.delete(asset.id)
  return { ok: true, storageCleanupWarning }
}


export const createChatAssetSignedUrl = async (asset: ChatAsset, preferThumbnail = true): Promise<string> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  const path = preferThumbnail && asset.thumbnailPath ? asset.thumbnailPath : asset.storagePath
  const cached = signedUrlCache.get(path)
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.url
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 60 * 60)
  if (error || !data?.signedUrl) throw error ?? new Error('无法读取附件')
  signedUrlCache.set(path, { url: data.signedUrl, expiresAt: Date.now() + 55 * 60 * 1000 })
  return data.signedUrl
}


export const ensureChatAssetThumbnail = async (asset: ChatAsset): Promise<ChatAsset> => {
  if (!supabase || asset.kind !== 'image' || asset.thumbnailPath) return asset
  try {
    const originalUrl = await createChatAssetSignedUrl(asset, false)
    const response = await fetch(originalUrl)
    if (!response.ok) return asset
    const sourceBlob = await response.blob()
    const thumbnail = await makeImageThumbnail(sourceBlob)
    if (!thumbnail) return asset
    const baseFolder = asset.storagePath.includes('/')
      ? asset.storagePath.slice(0, asset.storagePath.lastIndexOf('/'))
      : `${asset.userId}/${asset.sessionId ?? 'unassigned'}/${asset.id}`
    const thumbnailPath = `${baseFolder}/thumb.webp`
    const { error: uploadError } = await supabase.storage.from(BUCKET).upload(thumbnailPath, thumbnail.blob, {
      contentType: 'image/webp',
      upsert: true,
    })
    if (uploadError) return asset
    const { data, error } = await db().from('veyr_chat_assets')
      .update({
        thumbnail_path: thumbnailPath,
        width: asset.width ?? thumbnail.sourceWidth,
        height: asset.height ?? thumbnail.sourceHeight,
      })
      .eq('id', asset.id)
      .eq('user_id', asset.userId)
      .select('*')
      .single()
    if (error || !data) return asset
    const updated = mapAsset(data as Record<string, unknown>)
    assetCache.set(updated.id, updated)
    return updated
  } catch (error) {
    console.warn('补建生成图缩略图失败', error)
    return asset
  }
}

export const attachAssetsToMessage = async (userId: string, messageId: string, assetIds: string[]) => {
  if (!supabase || assetIds.length === 0) return
  const { error } = await db().from('veyr_chat_assets')
    .update({ origin_message_id: messageId })
    .eq('user_id', userId)
    .in('id', [...new Set(assetIds)])
    .is('origin_message_id', null)
  if (error) throw error
}
