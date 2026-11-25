import { supabase } from '../supabase/client'
import { normalizeChatGptConversation, streamChatGptConversations } from './chatgptArchiveParser'

export { scanVeyrChatGptArchive } from './chatgptArchiveParser'
export type { ChatGptImportCandidate, NormalizedChatGptMessage } from './chatgptArchiveParser'

const rpc = async <T>(name: string, args: Record<string, unknown>): Promise<T> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).rpc(name, args)
  if (error) throw error
  return data as T
}

export const importSelectedVeyrConversations = async (
  file: Blob,
  selectedConversationIds: Set<string>,
  onProgress?: (done: number, total: number, title: string) => void,
) => {
  const total = selectedConversationIds.size
  let done = 0
  const results: Array<{ conversationId: string; sessionId: string; messageCount: number }> = []

  for await (const conversation of streamChatGptConversations(file)) {
    const normalized = normalizeChatGptConversation(conversation)
    const conversationId = normalized.conversationId
    if (!selectedConversationIds.has(conversationId)) continue
    const sessionId = await rpc<string>('veyr_import_chat_session', {
      p_external_conversation_id: conversationId,
      p_title: normalized.title,
      p_created_at: normalized.createdAt,
      p_updated_at: normalized.updatedAt,
      p_current_external_message_id: normalized.currentExternalMessageId,
      p_source_metadata: {
        model_slugs: normalized.modelSlugs,
        imported_by: 'veyr-chatgpt-stream-import-v1',
      },
    })

    for (let offset = 0; offset < normalized.messages.length; offset += 250) {
      await rpc<number>('veyr_import_chat_message_batch', {
        p_session_id: sessionId,
        p_messages: normalized.messages.slice(offset, offset + 250),
      })
    }
    const finalized = await rpc<Array<{ message_count?: number | string }>>('veyr_finalize_chat_import', {
      p_session_id: sessionId,
      p_current_external_message_id: normalized.currentExternalMessageId,
    })
    const messageCount = Number(finalized?.[0]?.message_count ?? normalized.messages.length)
    done += 1
    results.push({ conversationId, sessionId, messageCount })
    onProgress?.(done, total, normalized.title)
  }

  return results
}
