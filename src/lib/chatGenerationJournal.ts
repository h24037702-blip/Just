import type { ChatMessage } from '../types'

export type ChatGenerationJournalEntry = {
  version: 1
  userId: string
  generationId: string
  attempt: number
  sessionId: string
  userClientId: string
  assistantClientId: string
  assistantMessageId?: string | null
  backgroundMode?: 'foreground' | 'detached'
  userMessageId: string | null
  parentMessageId: string | null
  userText: string
  assistantText: string
  model: string
  reasoningEnabled: boolean
  reasoningEffort: string
  attachmentIds: string[]
  referenceAssetIds: string[]
  skillPolicy: { required: string[]; optional: string[] }
  injectionOptions: Record<string, boolean>
  state: NonNullable<NonNullable<ChatMessage['meta']>['generationState']>
  error: string | null
  createdAt: string
  updatedAt: string
}

const STORAGE_PREFIX = 'veyr.chat.generation.v1.'
const DISMISSED_PREFIX = 'veyr.chat.generation.dismissed.v1.'

const storageAvailable = () => typeof localStorage !== 'undefined'

export const saveGenerationJournal = (entry: ChatGenerationJournalEntry) => {
  if (!storageAvailable()) return
  localStorage.setItem(`${STORAGE_PREFIX}${entry.generationId}`, JSON.stringify(entry))
}

export const removeGenerationJournal = (generationId: string) => {
  if (!storageAvailable()) return
  localStorage.removeItem(`${STORAGE_PREFIX}${generationId}`)
}

export const dismissGenerationJournal = (generationId: string) => {
  if (!storageAvailable() || !generationId) return
  localStorage.setItem(`${DISMISSED_PREFIX}${generationId}`, new Date().toISOString())
  localStorage.removeItem(`${STORAGE_PREFIX}${generationId}`)
}

export const isGenerationDismissed = (generationId: string) => {
  if (!storageAvailable() || !generationId) return false
  return localStorage.getItem(`${DISMISSED_PREFIX}${generationId}`) !== null
}

export const loadGenerationJournals = (): ChatGenerationJournalEntry[] => {
  if (!storageAvailable()) return []
  const entries: ChatGenerationJournalEntry[] = []
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index)
    if (!key?.startsWith(STORAGE_PREFIX)) continue
    try {
      const parsed = JSON.parse(localStorage.getItem(key) ?? 'null') as ChatGenerationJournalEntry | null
      if (parsed?.version === 1 && parsed.generationId && parsed.sessionId) entries.push(parsed)
    } catch {
      localStorage.removeItem(key)
    }
  }
  return entries.sort((left, right) => left.createdAt.localeCompare(right.createdAt))
}

export const journalToRecoveredAssistant = (entry: ChatGenerationJournalEntry): ChatMessage => ({
  id: entry.assistantClientId,
  sessionId: entry.sessionId,
  role: 'assistant',
  content: entry.assistantText,
  createdAt: entry.createdAt,
  clientId: entry.assistantClientId,
  clientCreatedAt: entry.createdAt,
  parentMessageId: entry.userMessageId ?? entry.userClientId,
  pending: entry.state === 'generating' || entry.state === 'saving_user' || entry.state === 'user_saved',
  meta: {
    model: entry.model,
    provider: 'recovered',
    streaming: entry.state === 'generating',
    generationId: entry.generationId,
    generationAttempt: entry.attempt,
    generationState: entry.state,
    ...(entry.error ? { generationError: entry.error } : {}),
  },
})
