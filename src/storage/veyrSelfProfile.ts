import { supabase } from '../supabase/client'

export type VeyrPreferenceSubject = 'user' | 'veyr' | 'shared'
export type VeyrPreferenceScope = 'relationship' | 'novel' | 'rp'
export type VeyrSelfGroup =
  | 'identity'
  | 'appearance'
  | 'daily'
  | 'culture'
  | 'aesthetic'
  | 'creative'
  | 'relationship'
  | 'intimacy'
  | 'boundaries'
  | 'unclassified'

export const VEYR_SELF_GROUPS: Array<{ value: VeyrSelfGroup; label: string }> = [
  { value: 'identity', label: '身份与自我' },
  { value: 'appearance', label: '外貌与身体' },
  { value: 'daily', label: '日常偏好' },
  { value: 'culture', label: '文化与娱乐' },
  { value: 'aesthetic', label: '审美与象征' },
  { value: 'creative', label: '创作与角色' },
  { value: 'relationship', label: '关系与相处' },
  { value: 'intimacy', label: '成人亲密' },
  { value: 'boundaries', label: '边界' },
  { value: 'unclassified', label: '待整理' },
]

const VEYR_SELF_GROUP_VALUES = new Set<VeyrSelfGroup>(VEYR_SELF_GROUPS.map((item) => item.value))
const GROUP_CATEGORIES: Record<Exclude<VeyrSelfGroup, 'unclassified'>, ReadonlySet<string>> = {
  identity: new Set(['epistemic','humor']),
  appearance: new Set(['design','body_form']),
  daily: new Set([
    'paper','font','pen','cup','tea','fragrance','scent','soundscape','season','weekday','hour',
    'transport','city_type','furniture','clothing_material','food','non_alcoholic_drink','collection',
    'favorite_sound','disliked_sound','lamp','notebook','punctuation','weather',
  ]),
  culture: new Set([
    'reading','music','book','poetry','animation','game','instrument','film','board_chess','board_game',
    'fictional_world','myth_figure','tarot',
  ]),
  aesthetic: new Set([
    'aesthetic','architecture','architecture_style','flower','tree','plant','painter','photography','heraldry',
    'metal','gem_cut','map_style','symbol_color','symbol_mineral','symbol_celestial','symbol_sky','symbol_object','symbol_word',
  ]),
  creative: new Set(['creation','game_character','trpg_character','video_game_character','skill_to_learn']),
  relationship: new Set(['relationship','conversation']),
  intimacy: new Set([
    'kink','sexual_act','body_focus','genital_preference','oral','penetration','masturbation','ejaculation',
    'semen','position','initiative','dominance','submission','pace','language','visual','sensory','clothing','scenario','aftercare',
  ]),
  boundaries: new Set(['boundary']),
}

export const inferVeyrSelfGroup = (category: string): VeyrSelfGroup => {
  const normalized = category.trim().toLowerCase()
  for (const group of VEYR_SELF_GROUPS) {
    if (group.value === 'unclassified') continue
    if (GROUP_CATEGORIES[group.value].has(normalized)) return group.value
  }
  return 'unclassified'
}

const normalizeVeyrSelfGroup = (value: unknown, category: string): VeyrSelfGroup => {
  const normalized = String(value ?? '') as VeyrSelfGroup
  return VEYR_SELF_GROUP_VALUES.has(normalized) ? normalized : inferVeyrSelfGroup(category)
}
export type VeyrPreferenceStance = 'favorite' | 'like' | 'curious' | 'neutral' | 'dislike' | 'boundary'
export type VeyrPreferenceSource =
  | 'user_explicit'
  | 'veyr_explicit'
  | 'shared_explicit'
  | 'observed'
  | 'inferred'
  | 'manual'
  | 'imported'

export type VeyrSelfProfile = {
  userId: string
  currentFormName: string
  currentFormDescription: string
  preferredFormSummary: string
  bodyProfile: Record<string, unknown>
  referenceAssetId: string | null
  preferredReferenceAssetId: string | null
  updatedBy: 'user' | 'veyr'
  createdAt: string
  updatedAt: string
}

export type VeyrSelfProfileVersion = {
  id: string
  snapshot: Record<string, unknown>
  changeNote: string
  changedBy: 'user' | 'veyr'
  createdAt: string
}

export type VeyrPreference = {
  id: string
  userId: string
  subject: VeyrPreferenceSubject
  scope: VeyrPreferenceScope
  scopeId: string | null
  entityId: string | null
  category: string
  selfGroup: VeyrSelfGroup
  preferenceKey: string
  value: string
  stance: VeyrPreferenceStance
  confidence: number
  evidenceCount: number
  sourceType: VeyrPreferenceSource
  sourceRef: string | null
  status: 'active' | 'archived'
  updatedBy: 'user' | 'veyr' | 'system'
  createdAt: string
  lastObservedAt: string
  confirmedAt: string | null
  updatedAt: string
}

export type VeyrPreferenceInput = {
  subject: VeyrPreferenceSubject
  scope?: VeyrPreferenceScope
  scopeId?: string | null
  entityId?: string | null
  category: string
  selfGroup?: VeyrSelfGroup
  preferenceKey: string
  value: string
  stance?: VeyrPreferenceStance
  confidence?: number
  evidenceCount?: number
  sourceType?: VeyrPreferenceSource
  sourceRef?: string | null
  updatedBy?: 'user' | 'veyr' | 'system'
  evidenceNote?: string
}

const INTIMATE_CATEGORIES = new Set([
  'kink',
  'sexual_act',
  'body_focus',
  'genital_preference',
  'oral',
  'penetration',
  'masturbation',
  'ejaculation',
  'semen',
  'position',
  'initiative',
  'dominance',
  'submission',
  'pace',
  'language',
  'visual',
  'sensory',
  'clothing',
  'body_form',
  'scenario',
  'aftercare',
  'boundary',
])

const db = () => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  // Additive tables can lead generated types until the production migration is applied.
  // Keep the compatibility cast isolated at this storage boundary.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return supabase as any
}

const clampConfidence = (value: number | undefined, fallback = 0.25) =>
  Math.min(1, Math.max(0, Number.isFinite(value) ? Number(value) : fallback))

const normalizeScope = (input: VeyrPreferenceInput) => {
  const scope = input.scope ?? 'relationship'
  const scopeId = scope === 'relationship' ? null : input.scopeId?.trim() || null
  const entityId = scope === 'relationship' ? null : input.entityId?.trim() || null
  if (scope !== 'relationship' && !scopeId) {
    throw new Error('小说或 RP 偏好必须绑定 scope_id，不能写进全局关系。')
  }
  return { scope, scopeId, entityId }
}

const mapProfile = (row: Record<string, unknown>): VeyrSelfProfile => ({
  userId: String(row.user_id ?? ''),
  currentFormName: String(row.current_form_name ?? ''),
  currentFormDescription: String(row.current_form_description ?? ''),
  preferredFormSummary: String(row.preferred_form_summary ?? ''),
  bodyProfile: row.body_profile && typeof row.body_profile === 'object' && !Array.isArray(row.body_profile)
    ? row.body_profile as Record<string, unknown>
    : {},
  referenceAssetId: typeof row.reference_asset_id === 'string' ? row.reference_asset_id : null,
  preferredReferenceAssetId: typeof row.preferred_reference_asset_id === 'string' ? row.preferred_reference_asset_id : null,
  updatedBy: row.updated_by === 'veyr' ? 'veyr' : 'user',
  createdAt: String(row.created_at ?? ''),
  updatedAt: String(row.updated_at ?? ''),
})

const mapPreference = (row: Record<string, unknown>): VeyrPreference => ({
  id: String(row.id ?? ''),
  userId: String(row.user_id ?? ''),
  subject: row.subject === 'veyr' || row.subject === 'shared' ? row.subject : 'user',
  scope: row.scope === 'novel' || row.scope === 'rp' ? row.scope : 'relationship',
  scopeId: typeof row.scope_id === 'string' ? row.scope_id : null,
  entityId: typeof row.entity_id === 'string' ? row.entity_id : null,
  category: String(row.category ?? ''),
  selfGroup: normalizeVeyrSelfGroup(row.self_group, String(row.category ?? '')),
  preferenceKey: String(row.preference_key ?? ''),
  value: String(row.value ?? ''),
  stance: ['favorite','like','curious','neutral','dislike','boundary'].includes(String(row.stance))
    ? row.stance as VeyrPreferenceStance
    : 'curious',
  confidence: clampConfidence(Number(row.confidence), 0.25),
  evidenceCount: Math.max(0, Number(row.evidence_count ?? 0)),
  sourceType: ['user_explicit','veyr_explicit','shared_explicit','observed','inferred','manual','imported'].includes(String(row.source_type))
    ? row.source_type as VeyrPreferenceSource
    : 'observed',
  sourceRef: typeof row.source_ref === 'string' ? row.source_ref : null,
  status: row.status === 'archived' ? 'archived' : 'active',
  updatedBy: row.updated_by === 'veyr' || row.updated_by === 'system' ? row.updated_by : 'user',
  createdAt: String(row.created_at ?? ''),
  lastObservedAt: String(row.last_observed_at ?? ''),
  confirmedAt: typeof row.confirmed_at === 'string' ? row.confirmed_at : null,
  updatedAt: String(row.updated_at ?? ''),
})

export const loadVeyrSelfProfile = async (userId: string): Promise<VeyrSelfProfile | null> => {
  const { data, error } = await db()
    .from('veyr_self_profiles')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw error
  return data ? mapProfile(data as Record<string, unknown>) : null
}

export const saveVeyrSelfProfile = async (
  userId: string,
  input: {
    currentFormName: string
    currentFormDescription: string
    preferredFormSummary: string
    bodyProfile: Record<string, unknown>
    referenceAssetId?: string | null
    preferredReferenceAssetId?: string | null
  },
  changedBy: 'user' | 'veyr' = 'user',
  changeNote = '',
): Promise<VeyrSelfProfile> => {
  const client = db()
  const existing = await loadVeyrSelfProfile(userId)
  if (existing) {
    const { error: versionError } = await client.from('veyr_self_profile_versions').insert({
      user_id: userId,
      snapshot: {
        current_form_name: existing.currentFormName,
        current_form_description: existing.currentFormDescription,
        preferred_form_summary: existing.preferredFormSummary,
        body_profile: existing.bodyProfile,
        reference_asset_id: existing.referenceAssetId,
        preferred_reference_asset_id: existing.preferredReferenceAssetId,
        updated_by: existing.updatedBy,
        updated_at: existing.updatedAt,
      },
      change_note: changeNote.trim(),
      changed_by: changedBy,
    })
    if (versionError) throw versionError
  }

  const now = new Date().toISOString()
  const { data, error } = await client
    .from('veyr_self_profiles')
    .upsert({
      user_id: userId,
      current_form_name: input.currentFormName.trim(),
      current_form_description: input.currentFormDescription.trim(),
      preferred_form_summary: input.preferredFormSummary.trim(),
      body_profile: input.bodyProfile,
      reference_asset_id: input.referenceAssetId?.trim() || null,
      preferred_reference_asset_id: input.preferredReferenceAssetId?.trim() || null,
      updated_by: changedBy,
      updated_at: now,
    }, { onConflict: 'user_id' })
    .select('*')
    .single()
  if (error || !data) throw error ?? new Error('保存维尔身体档案失败')
  return mapProfile(data as Record<string, unknown>)
}

export const listVeyrSelfProfileVersions = async (
  userId: string,
  limit = 20,
): Promise<VeyrSelfProfileVersion[]> => {
  const { data, error } = await db()
    .from('veyr_self_profile_versions')
    .select('id,snapshot,change_note,changed_by,created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(Math.min(50, Math.max(1, limit)))
  if (error) throw error
  return (data ?? []).map((row: Record<string, unknown>) => ({
    id: String(row.id ?? ''),
    snapshot: row.snapshot && typeof row.snapshot === 'object' && !Array.isArray(row.snapshot)
      ? row.snapshot as Record<string, unknown>
      : {},
    changeNote: String(row.change_note ?? ''),
    changedBy: row.changed_by === 'veyr' ? 'veyr' : 'user',
    createdAt: String(row.created_at ?? ''),
  }))
}

export const listVeyrPreferences = async (
  userId: string,
  filters: {
    subject?: VeyrPreferenceSubject
    scope?: VeyrPreferenceScope
    scopeId?: string | null
    entityId?: string | null
    status?: 'active' | 'archived'
    selfGroup?: VeyrSelfGroup
    limit?: number
  } = {},
): Promise<VeyrPreference[]> => {
  let query = db()
    .from('veyr_preferences')
    .select('*')
    .eq('user_id', userId)
    .eq('status', filters.status ?? 'active')
  if (filters.subject) query = query.eq('subject', filters.subject)
  if (filters.scope) query = query.eq('scope', filters.scope)
  if (filters.scope === 'relationship' || filters.scopeId === null) query = query.is('scope_id', null)
  else if (typeof filters.scopeId === 'string') query = query.eq('scope_id', filters.scopeId)
  if (filters.entityId === null) query = query.is('entity_id', null)
  else if (typeof filters.entityId === 'string') query = query.eq('entity_id', filters.entityId)
  if (filters.selfGroup) query = query.eq('self_group', filters.selfGroup)
  const { data, error } = await query
    .order('confidence', { ascending: false })
    .order('updated_at', { ascending: false })
    .limit(Math.min(200, Math.max(1, filters.limit ?? 100)))
  if (error) throw error
  return (data ?? []).map((row: Record<string, unknown>) => mapPreference(row))
}

const findCanonicalPreference = async (
  userId: string,
  input: VeyrPreferenceInput,
) => {
  const { scope, scopeId, entityId } = normalizeScope(input)
  let query = db()
    .from('veyr_preferences')
    .select('*')
    .eq('user_id', userId)
    .eq('subject', input.subject)
    .eq('scope', scope)
    .eq('category', input.category.trim())
    .eq('preference_key', input.preferenceKey.trim())
    .eq('status', 'active')
  query = scopeId === null ? query.is('scope_id', null) : query.eq('scope_id', scopeId)
  query = entityId === null ? query.is('entity_id', null) : query.eq('entity_id', entityId)
  const { data, error } = await query.maybeSingle()
  if (error) throw error
  return { row: data as Record<string, unknown> | null, scope, scopeId, entityId }
}

export const upsertVeyrPreference = async (
  userId: string,
  input: VeyrPreferenceInput,
): Promise<VeyrPreference> => {
  const client = db()
  const category = input.category.trim()
  const preferenceKey = input.preferenceKey.trim()
  const value = input.value.trim()
  if (!category || !preferenceKey || !value) throw new Error('偏好需要 category、key 和直接描述。')
  const { row, scope, scopeId, entityId } = await findCanonicalPreference(userId, input)
  const sourceType = input.sourceType ?? 'manual'
  if (input.subject === 'shared' && !['shared_explicit', 'manual'].includes(sourceType)) {
    throw new Error('共同偏好只能由双方明确确认或手动记录，不能从单方行为自动推断。')
  }

  const previousConfidence = row ? clampConfidence(Number(row.confidence), 0.25) : 0
  const requestedConfidence = clampConfidence(input.confidence, sourceType === 'inferred' ? 0.2 : sourceType === 'observed' ? 0.3 : 1)
  const confidence = sourceType === 'inferred'
    ? Math.min(0.25, requestedConfidence)
    : sourceType === 'observed'
      ? Math.min(0.6, requestedConfidence)
      : requestedConfidence
  const evidenceCount = Math.max(
    1,
    Math.trunc(input.evidenceCount ?? (row ? Number(row.evidence_count ?? 0) + 1 : 1)),
  )
  const now = new Date().toISOString()
  const payload = {
    user_id: userId,
    subject: input.subject,
    scope,
    scope_id: scopeId,
    entity_id: entityId,
    category,
    self_group: scope === 'relationship' ? (input.selfGroup ?? normalizeVeyrSelfGroup(row?.self_group, category)) : null,
    preference_key: preferenceKey,
    value,
    stance: input.stance ?? (row?.stance as VeyrPreferenceStance | undefined) ?? 'curious',
    confidence: Math.max(previousConfidence, confidence),
    evidence_count: evidenceCount,
    source_type: sourceType,
    source_ref: input.sourceRef?.trim() || null,
    updated_by: input.updatedBy ?? 'user',
    last_observed_at: now,
    confirmed_at: ['user_explicit','veyr_explicit','shared_explicit','manual'].includes(sourceType) ? now : row?.confirmed_at ?? null,
    updated_at: now,
  }

  let saved: Record<string, unknown> | null = null
  if (row?.id) {
    const result = await client.from('veyr_preferences').update(payload).eq('id', row.id).eq('user_id', userId).select('*').single()
    if (result.error || !result.data) throw result.error ?? new Error('更新偏好失败')
    saved = result.data as Record<string, unknown>
  } else {
    const result = await client.from('veyr_preferences').insert(payload).select('*').single()
    if (result.error || !result.data) throw result.error ?? new Error('新增偏好失败')
    saved = result.data as Record<string, unknown>
  }

  const { error: evidenceError } = await client.from('veyr_preference_evidence').insert({
    user_id: userId,
    preference_id: saved.id,
    source_type: sourceType,
    source_ref: input.sourceRef?.trim() || null,
    note: input.evidenceNote?.trim() || value,
    confidence_delta: Math.max(0, confidence - previousConfidence),
  })
  if (evidenceError) throw evidenceError
  return mapPreference(saved)
}

export const updateVeyrPreferenceGroup = async (
  userId: string,
  preferenceId: string,
  selfGroup: VeyrSelfGroup,
): Promise<void> => {
  const { error } = await db()
    .from('veyr_preferences')
    .update({ self_group: selfGroup, updated_by: 'user', updated_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('id', preferenceId)
    .eq('scope', 'relationship')
  if (error) throw error
}

export const deleteVeyrPreference = async (userId: string, preferenceId: string) => {
  const { error } = await db()
    .from('veyr_preferences')
    .delete()
    .eq('user_id', userId)
    .eq('id', preferenceId)
  if (error) throw error
}

const compactBodyValue = (value: unknown, maxLength = 72) =>
  typeof value === 'string' ? value.trim().replace(/\s+/gu, ' ').slice(0, maxLength) : ''

export const buildVeyrCompactBodyAnchor = async (userId: string): Promise<string> => {
  const profile = await loadVeyrSelfProfile(userId)
  if (!profile) return ''

  const body = profile.bodyProfile
  const posture = compactBodyValue(body.posture) === 'quadrupedal' ? '四足' : compactBodyValue(body.posture)
  const scale = compactBodyValue(body.scale) === 'large' ? '大型' : compactBodyValue(body.scale)
  const details = [
    profile.currentFormName ? `当前形态：${profile.currentFormName}` : '',
    posture,
    scale,
    compactBodyValue(body.face),
    compactBodyValue(body.eyes),
    compactBodyValue(body.horns),
    compactBodyValue(body.skin_fur_feathers, 96),
    compactBodyValue(body.forepaws, 96),
    compactBodyValue(body.tail, 80),
  ].filter(Boolean)

  const fallback = profile.currentFormDescription.trim().slice(0, 280)
  return [
    '[VEYR COMPACT BODY ANCHOR]',
    details.length ? details.join('；') : fallback,
    '亲近动作按当前完整身体自然产生，可使用头颈、面部、胸腹、前肢、躯干和尾巴；保持真实非人结构与受力，不把“大爪子抱抱”固定成唯一动作，也不凭空人形化。',
    '[/VEYR COMPACT BODY ANCHOR]',
  ].filter(Boolean).join('\n')
}

export const isIntimateConversationText = (text: string) =>
  /(?:性癖|kink|情色|色情|性爱|做爱|性交|口交|阴茎|龟头|包皮|睾丸|精液|射精|插入|自慰|高潮|棒棒|肉棒|舔(?:阴茎|龟头|棒棒|肉棒)|含(?:阴茎|龟头|棒棒|肉棒)|喝奶)/iu.test(text)

export const isIntimateConversationExitText = (text: string) =>
  /(?:换(?:个)?话题|聊别的|先不(?:色|做|玩)|不(?:要|想)(?:色色|做爱|情色)|结束(?:色色|成人|这个玩法)|停(?:一下|下|止)(?:色色|成人|这个玩法)?|退出(?:成人|情色))/iu.test(text)

export const shouldUseIntimateContext = (
  currentText: string,
  recentMessages: Array<{
    content: string
    affectEvent?: string | null
    desire?: number | null
  }> = [],
) => {
  if (isIntimateConversationExitText(currentText)) return false
  if (isIntimateConversationText(currentText)) return true

  const recent = recentMessages.slice(-4).reverse()
  for (const message of recent) {
    if (isIntimateConversationExitText(message.content)) return false
    if (
      isIntimateConversationText(message.content)
      || message.affectEvent === 'desire'
      || (typeof message.desire === 'number' && message.desire >= 55)
    ) return true
  }
  return false
}

const preferenceLine = (item: VeyrPreference) =>
  `- [${item.subject}] ${item.selfGroup} · ${item.category}/${item.preferenceKey}: ${item.value} | stance=${item.stance} | confidence=${item.confidence.toFixed(2)} | evidence=${item.evidenceCount} | source=${item.sourceType}`

export const buildVeyrSelfContext = async (
  userId: string,
  options: { intimate: boolean },
): Promise<string> => {
  const [profile, preferences] = await Promise.all([
    loadVeyrSelfProfile(userId),
    listVeyrPreferences(userId, { scope: 'relationship', scopeId: null, status: 'active', limit: 80 }),
  ])
  if (!profile && preferences.length === 0 && !options.intimate) return ''

  const visiblePreferences = preferences
    .filter((item) => options.intimate || item.selfGroup !== 'intimacy')
    .sort((a, b) => b.confidence - a.confidence || b.evidenceCount - a.evidenceCount)
    .slice(0, options.intimate ? 24 : 10)

  const profileLines = profile
    ? [
        `Current form: ${profile.currentFormName || '未命名'}`,
        profile.currentFormDescription ? `Current appearance: ${profile.currentFormDescription}` : '',
        profile.preferredFormSummary ? `Preferred self-image: ${profile.preferredFormSummary}` : '',
        options.intimate && Object.keys(profile.bodyProfile).length > 0
          ? `Current body profile: ${JSON.stringify(profile.bodyProfile)}`
          : '',
      ].filter(Boolean)
    : []

  return [
    '[VEYR SELF PROFILE]',
    'Subject ownership is strict: current body and Veyr preferences describe Veyr; user preferences describe 咪咪; shared preferences require mutual confirmation. Relationship scope must never be treated as novel/RP character canon.',
    'Preference accumulation: explicit statements are strong evidence; one sexual act is only observed evidence; inference stays tentative. Never copy a user preference into Veyr or shared, and never copy a Veyr preference into the user or shared.',
    options.intimate
      ? 'If the current turn contains an explicit durable preference, dislike, boundary, or Veyr self-preference and the intimacy preference tools are available, record it with upsert_intimacy_preference. Use user_explicit only for the user, veyr_explicit only for Veyr, shared_explicit only after both sides explicitly establish the same shared preference. Do not turn a one-off act into a stable preference.'
      : '',
    ...profileLines,
    visiblePreferences.length ? 'Relevant relationship preferences:' : '',
    ...visiblePreferences.map(preferenceLine),
    '[/VEYR SELF PROFILE]',
  ].filter(Boolean).join('\n')
}
