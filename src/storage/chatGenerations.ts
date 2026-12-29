import { isCompletedVeyrAffectReply } from '../lib/affectEngine'
import { splitEmbeddedThinkTags } from '../../supabase/functions/_shared/assistant-content'
import { supabase } from '../supabase/client'
import type { Json } from '../supabase/database.types'
import type { ChatGenerationJournalEntry } from '../lib/chatGenerationJournal'

const terminalStates = new Set(['completed', 'stopped'])

const recoverProviderBody = (body: string | null): { content: string; reasoningText?: string; terminal: boolean; affectTurnCompleted: boolean } => {
  if (!body?.trim()) return { content: '', terminal: false, affectTurnCompleted: false }
  let content = ''
  let reasoningText = ''
  let finishReason = ''
  let nativeFinishReason = ''
  const parsePayload = (payload: Record<string, unknown>) => {
    const choices = Array.isArray(payload.choices) ? payload.choices : []
    const choice = choices[0] && typeof choices[0] === 'object' ? choices[0] as Record<string, unknown> : null
    const delta = choice?.delta && typeof choice.delta === 'object' ? choice.delta as Record<string, unknown> : null
    const message = choice?.message && typeof choice.message === 'object' ? choice.message as Record<string, unknown> : null
    if (typeof delta?.content === 'string') content += delta.content
    if (typeof message?.content === 'string') content += message.content
    for (const part of [delta, message]) {
      const direct = [part?.reasoning, part?.reasoning_content, part?.thinking, part?.thinking_content].find((value) => typeof value === 'string' && value.length > 0)
      if (typeof direct === 'string') reasoningText += direct
    }
    if (typeof choice?.finish_reason === 'string') finishReason = choice.finish_reason
    if (typeof choice?.native_finish_reason === 'string') nativeFinishReason = choice.native_finish_reason
  }
  if (body.includes('data:')) {
    for (const line of body.split(/\r?\n/u)) {
      if (!line.startsWith('data:')) continue
      const value = line.slice(5).trim()
      if (!value || value === '[DONE]') continue
      try { parsePayload(JSON.parse(value) as Record<string, unknown>) } catch { /* ignore split/diagnostic lines */ }
    }
  } else {
    try { parsePayload(JSON.parse(body) as Record<string, unknown>) } catch { return { content: '', terminal: false, affectTurnCompleted: false } }
  }
  const separated = splitEmbeddedThinkTags(content)
  content = separated.content
  if (separated.reasoning && !reasoningText) reasoningText = separated.reasoning
  return {
    content,
    ...(reasoningText ? { reasoningText } : {}),
    terminal: Boolean(content.trim()) && finishReason !== 'tool_calls' && finishReason !== 'function_call',
    affectTurnCompleted: Boolean(content.trim()) && isCompletedVeyrAffectReply(finishReason, nativeFinishReason),
  }
}
const requestFingerprint = async (entry: ChatGenerationJournalEntry) => {
  const stable = JSON.stringify({
    sessionId: entry.sessionId,
    userMessageId: entry.userMessageId,
    userClientId: entry.userClientId,
    attempt: entry.attempt,
    model: entry.model,
    reasoningEnabled: entry.reasoningEnabled,
    reasoningEffort: entry.reasoningEffort,
    attachments: entry.attachmentIds,
    references: entry.referenceAssetIds,
    skills: entry.skillPolicy,
    injections: Object.fromEntries(Object.entries(entry.injectionOptions).sort(([a], [b]) => a.localeCompare(b))),
  })
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(stable))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export const upsertRemoteGeneration = async (entry: ChatGenerationJournalEntry) => {
  if (!supabase || !entry.userId) return
  const fingerprint = await requestFingerprint(entry)
  const { error } = await supabase.from('veyr_chat_generations').upsert({
    id: entry.generationId,
    user_id: entry.userId,
    session_id: entry.sessionId,
    user_message_id: entry.userMessageId,
    assistant_client_id: entry.assistantClientId,
    assistant_message_id: entry.assistantMessageId ?? null,
    attempt: entry.attempt,
    state: entry.state,
    request_fingerprint: fingerprint,
    request_snapshot: {
      userClientId: entry.userClientId,
      parentMessageId: entry.parentMessageId,
      userText: entry.userText,
      attachmentIds: entry.attachmentIds,
      referenceAssetIds: entry.referenceAssetIds,
      model: entry.model,
      reasoningEnabled: entry.reasoningEnabled,
      reasoningEffort: entry.reasoningEffort,
      skillPolicy: entry.skillPolicy,
      injectionOptions: entry.injectionOptions,
      ...(entry.affectTurnCompleted === undefined ? {} : { affectTurnCompleted: entry.affectTurnCompleted }),
      ...(entry.affectCompletedAt ? { affectCompletedAt: entry.affectCompletedAt } : {}),
    } as NonNullable<Json>,
    partial_content: entry.assistantText,
    model: entry.model,
    error_message: entry.error,
    updated_at: entry.updatedAt,
    ...(entry.state === 'generating' ? { provider_started_at: entry.updatedAt } : {}),
    ...(terminalStates.has(entry.state) ? { provider_completed_at: entry.updatedAt } : {}),
  }, { onConflict: 'id' })
  if (error) throw error
}

export const loadRemoteRecoverableGenerations = async (userId: string): Promise<ChatGenerationJournalEntry[]> => {
  if (!supabase) return []
  const fields = 'id,user_id,session_id,user_message_id,assistant_message_id,assistant_client_id,attempt,state,background_mode,worker_state,request_snapshot,partial_content,model,error_message,created_at,updated_at'
  const [activeResult, terminalResult] = await Promise.all([
    supabase
      .from('veyr_chat_generations')
      .select(fields)
      .eq('user_id', userId)
      .in('state', ['saving_user', 'user_saved', 'generating', 'interrupted'])
      .order('updated_at', { ascending: false })
      .limit(100),
    supabase
      .from('veyr_chat_generations')
      .select(fields)
      .eq('user_id', userId)
      .in('state', ['completed', 'failed', 'stopped'])
      .order('updated_at', { ascending: false })
      .limit(20),
  ])
  if (activeResult.error) throw activeResult.error
  if (terminalResult.error) throw terminalResult.error
  const rowsById = new Map<string, NonNullable<typeof activeResult.data>[number]>()
  for (const row of [...(activeResult.data ?? []), ...(terminalResult.data ?? [])]) {
    if (!rowsById.has(row.id)) rowsById.set(row.id, row)
  }
  const data = [...rowsById.values()]
    .sort((left, right) => String(right.updated_at).localeCompare(String(left.updated_at)))
  const canonicalMessageIds = [...new Set(
    (data ?? []).flatMap((row) => [row.user_message_id, row.assistant_message_id])
      .filter((id): id is string => Boolean(id)),
  )]
  const { data: canonicalMessages, error: canonicalMessagesError } = canonicalMessageIds.length > 0
    ? await supabase.from('messages')
      .select('id,content')
      .in('id', canonicalMessageIds)
    : { data: [], error: null }
  if (canonicalMessagesError) throw canonicalMessagesError
  const canonicalContentById = new Map(
    (canonicalMessages ?? []).map((message) => [message.id, message.content] as const),
  )

  const generationIds = (data ?? []).map((row) => row.id)
  const { data: rounds, error: roundsError } = generationIds.length > 0
    ? await supabase.from('veyr_chat_generation_rounds')
      .select('generation_id,round_index,state,response_body,updated_at')
      .in('generation_id', generationIds)
      .eq('state', 'completed')
      .order('round_index', { ascending: false })
    : { data: [], error: null }
  if (roundsError) throw roundsError
  const recoveredByGeneration = new Map<string, ReturnType<typeof recoverProviderBody> & { completedAt: string }>()
  for (const round of rounds ?? []) {
    if (recoveredByGeneration.has(round.generation_id)) continue
    recoveredByGeneration.set(round.generation_id, { ...recoverProviderBody(round.response_body), completedAt: round.updated_at })
  }
  return (data ?? []).map((row): ChatGenerationJournalEntry => {
    const snapshot = row.request_snapshot && typeof row.request_snapshot === 'object' && !Array.isArray(row.request_snapshot)
      ? row.request_snapshot as Record<string, Json | undefined>
      : {}
    const stringList = (value: Json | undefined) => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
    const boolRecord = (value: Json | undefined) => value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).filter((entry): entry is [string, boolean] => typeof entry[1] === 'boolean'))
      : {}
    const skills = snapshot.skillPolicy && typeof snapshot.skillPolicy === 'object' && !Array.isArray(snapshot.skillPolicy)
      ? snapshot.skillPolicy as Record<string, Json | undefined>
      : {}
    const recovered = recoveredByGeneration.get(row.id)
    const recoveredCompleted = recovered?.terminal === true
    const canonicalUserText = row.user_message_id
      ? canonicalContentById.get(row.user_message_id) ?? ''
      : ''
    const canonicalAssistantText = row.assistant_message_id
      ? canonicalContentById.get(row.assistant_message_id) ?? ''
      : ''
    return {
      version: 1 as const,
      userId: row.user_id,
      generationId: row.id,
      attempt: row.attempt,
      sessionId: row.session_id,
      userClientId: typeof snapshot.userClientId === 'string' ? snapshot.userClientId : row.user_message_id ?? row.id,
      assistantClientId: row.assistant_client_id,
      assistantMessageId: row.assistant_message_id,
      backgroundMode: row.background_mode === 'detached' ? 'detached' : 'foreground',
      userMessageId: row.user_message_id,
      parentMessageId: typeof snapshot.parentMessageId === 'string' ? snapshot.parentMessageId : null,
      userText: typeof snapshot.userText === 'string' ? snapshot.userText : canonicalUserText,
      assistantText: row.state === 'completed' && canonicalAssistantText.trim()
        ? canonicalAssistantText
        : recoveredCompleted
          ? recovered.content
          : splitEmbeddedThinkTags(row.partial_content ?? '').content,
      ...((!(row.state === 'completed' && canonicalAssistantText.trim()) && recovered?.reasoningText) ? { reasoningText: recovered.reasoningText } : {}),
      affectTurnCompleted: row.state !== 'stopped' && (recovered ? recovered.affectTurnCompleted : snapshot.affectTurnCompleted === true),
      affectCompletedAt: recovered?.completedAt ?? (typeof snapshot.affectCompletedAt === 'string' ? snapshot.affectCompletedAt : row.updated_at),
      model: row.model ?? (typeof snapshot.model === 'string' ? snapshot.model : ''),
      reasoningEnabled: snapshot.reasoningEnabled === true,
      reasoningEffort: typeof snapshot.reasoningEffort === 'string' ? snapshot.reasoningEffort : 'medium',
      attachmentIds: stringList(snapshot.attachmentIds),
      referenceAssetIds: stringList(snapshot.referenceAssetIds),
      skillPolicy: { required: stringList(skills.required), optional: stringList(skills.optional) },
      injectionOptions: boolRecord(snapshot.injectionOptions),
      state: recoveredCompleted
        ? 'completed'
        : row.background_mode === 'detached'
          && ['queued', 'running', 'retry'].includes(String(row.worker_state ?? ''))
          ? 'generating'
          : row.state as ChatGenerationJournalEntry['state'],
      error: row.error_message,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }).filter((entry) =>
    entry.state !== 'interrupted'
    || Boolean(entry.assistantText.trim())
    || Boolean(entry.error?.trim())
  )
}
