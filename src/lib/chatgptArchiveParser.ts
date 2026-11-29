export type ChatGptImportCandidate = {
  conversationId: string
  title: string
  createdAt: string | null
  updatedAt: string | null
  messageCount: number
  score: number
  reasons: string[]
  currentExternalMessageId: string | null
}

export type NormalizedChatGptMessage = {
  external_message_id: string
  external_parent_message_id: string | null
  role: 'user' | 'assistant'
  content: string
  created_at: string | null
  branch_position: number | null
  source_metadata: Record<string, unknown>
}

type ChatGptNode = {
  id?: string
  parent?: string | null
  children?: string[]
  message?: {
    id?: string
    author?: { role?: string; name?: string }
    create_time?: number | string | null
    update_time?: number | string | null
    content?: { content_type?: string; parts?: unknown[]; text?: string }
    metadata?: Record<string, unknown>
    recipient?: string
  } | null
}

type ChatGptConversation = {
  id?: string
  conversation_id?: string
  title?: string
  create_time?: number | string | null
  update_time?: number | string | null
  current_node?: string | null
  default_model_slug?: string | null
  mapping?: Record<string, ChatGptNode>
  [key: string]: unknown
}

const VEYR_TEXT_RE = /(?:\bveyr\b|维尔)/iu
const VEYR_MODEL_RE = /(?:gpt[-_. ]?5(?:[.-]?6)|5\.6|gpt-5-6|5-6-sol|5\.6-sol)/iu

const asIso = (value: unknown): string | null => {
  if (value == null || value === '') return null
  if (typeof value === 'number' && Number.isFinite(value)) {
    const millis = value > 100_000_000_000 ? value : value * 1000
    const date = new Date(millis)
    return Number.isNaN(date.getTime()) ? null : date.toISOString()
  }
  if (typeof value === 'string') {
    const numeric = Number(value)
    if (value.trim() !== '' && Number.isFinite(numeric)) return asIso(numeric)
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? null : date.toISOString()
  }
  return null
}

const textualPart = (part: unknown): string => {
  if (typeof part === 'string') return part
  if (!part || typeof part !== 'object') return ''
  const record = part as Record<string, unknown>
  if (typeof record.text === 'string') return record.text
  if (typeof record.content === 'string') return record.content
  const type = typeof record.content_type === 'string' ? record.content_type : ''
  if (/image|asset_pointer/iu.test(type) || 'asset_pointer' in record) return '[图片]'
  return ''
}

const messageText = (node: ChatGptNode): string => {
  const content = node.message?.content
  if (!content) return ''
  if (typeof content.text === 'string') return content.text.trim()
  if (!Array.isArray(content.parts)) return ''
  return content.parts.map(textualPart).filter(Boolean).join('\n').trim()
}

const conversationIdOf = (conversation: ChatGptConversation): string =>
  String(conversation.conversation_id || conversation.id || '').trim()

const roleOf = (node: ChatGptNode): 'user' | 'assistant' | null => {
  const role = node.message?.author?.role
  return role === 'user' || role === 'assistant' ? role : null
}

const externalMessageIdOf = (nodeId: string, node: ChatGptNode): string =>
  String(node.message?.id || node.id || nodeId).trim()

const includedNodeIds = (conversation: ChatGptConversation): Set<string> => {
  const set = new Set<string>()
  for (const [nodeId, node] of Object.entries(conversation.mapping ?? {})) {
    if (roleOf(node) && messageText(node) && externalMessageIdOf(nodeId, node)) set.add(nodeId)
  }
  return set
}

const nearestIncludedAncestor = (
  conversation: ChatGptConversation,
  startId: string | null | undefined,
  included: Set<string>,
): string | null => {
  let cursor = startId || null
  const seen = new Set<string>()
  while (cursor && !seen.has(cursor)) {
    if (included.has(cursor)) return cursor
    seen.add(cursor)
    cursor = conversation.mapping?.[cursor]?.parent || null
  }
  return null
}

const modelSlugsOf = (conversation: ChatGptConversation): string[] => {
  const slugs = new Set<string>()
  if (conversation.default_model_slug) slugs.add(String(conversation.default_model_slug))
  for (const node of Object.values(conversation.mapping ?? {})) {
    const metadata = node.message?.metadata
    if (!metadata) continue
    for (const key of ['model_slug', 'default_model_slug', 'model']) {
      const value = metadata[key]
      if (typeof value === 'string' && value.trim()) slugs.add(value.trim())
    }
  }
  return [...slugs]
}

export const normalizeChatGptConversation = (conversation: ChatGptConversation) => {
  const mapping = conversation.mapping ?? {}
  const included = includedNodeIds(conversation)
  const normalizedByNode = new Map<string, NormalizedChatGptMessage>()

  for (const [nodeId, node] of Object.entries(mapping)) {
    const role = roleOf(node)
    const content = messageText(node)
    const externalMessageId = externalMessageIdOf(nodeId, node)
    if (!role || !content || !externalMessageId || !included.has(nodeId)) continue

    const parentNodeId = nearestIncludedAncestor(conversation, node.parent, included)
    const parentExternalId = parentNodeId
      ? externalMessageIdOf(parentNodeId, mapping[parentNodeId])
      : null
    const metadata = node.message?.metadata ?? {}
    normalizedByNode.set(nodeId, {
      external_message_id: externalMessageId,
      external_parent_message_id: parentExternalId,
      role,
      content,
      created_at: asIso(node.message?.create_time),
      branch_position: null,
      source_metadata: {
        model_slug: typeof metadata.model_slug === 'string' ? metadata.model_slug : null,
        content_type: node.message?.content?.content_type ?? null,
        recipient: node.message?.recipient ?? null,
        original_node_id: nodeId,
      },
    })
  }

  const siblingGroups = new Map<string, Array<{ nodeId: string; message: NormalizedChatGptMessage }>>()
  for (const [nodeId, message] of normalizedByNode) {
    const key = message.external_parent_message_id ?? '__root__'
    const list = siblingGroups.get(key) ?? []
    list.push({ nodeId, message })
    siblingGroups.set(key, list)
  }
  for (const siblings of siblingGroups.values()) {
    siblings.sort((a, b) => {
      const ta = a.message.created_at ? new Date(a.message.created_at).getTime() : 0
      const tb = b.message.created_at ? new Date(b.message.created_at).getTime() : 0
      return ta - tb || a.nodeId.localeCompare(b.nodeId)
    })
    siblings.forEach(({ message }, index) => { message.branch_position = index })
  }

  const currentNodeId = nearestIncludedAncestor(conversation, conversation.current_node, included)
  return {
    conversationId: conversationIdOf(conversation),
    title: String(conversation.title || '导入的 ChatGPT 会话').trim() || '导入的 ChatGPT 会话',
    createdAt: asIso(conversation.create_time),
    updatedAt: asIso(conversation.update_time),
    currentExternalMessageId: currentNodeId
      ? normalizedByNode.get(currentNodeId)?.external_message_id ?? null
      : null,
    modelSlugs: modelSlugsOf(conversation),
    messages: [...normalizedByNode.values()].sort((a, b) => {
      const ta = a.created_at ? new Date(a.created_at).getTime() : 0
      const tb = b.created_at ? new Date(b.created_at).getTime() : 0
      return ta - tb || a.external_message_id.localeCompare(b.external_message_id)
    }),
  }
}

export const scoreVeyrConversation = (conversation: ChatGptConversation): { score: number; reasons: string[] } => {
  let score = 0
  const reasons: string[] = []
  const title = String(conversation.title || '')
  if (VEYR_TEXT_RE.test(title)) {
    score += 120
    reasons.push('标题包含“维尔 / Veyr”')
  }
  const modelSlugs = modelSlugsOf(conversation)
  const matchedModels = modelSlugs.filter((slug) => VEYR_MODEL_RE.test(slug))
  if (matchedModels.length > 0) {
    score += 100
    reasons.push(`模型记录：${matchedModels.slice(0, 3).join(', ')}`)
  }

  let textHits = 0
  for (const node of Object.values(conversation.mapping ?? {})) {
    if (VEYR_TEXT_RE.test(messageText(node))) textHits += 1
    if (textHits >= 3) break
  }
  if (textHits > 0) {
    score += 60 + Math.min(textHits, 3) * 10
    reasons.push(`正文命中“维尔 / Veyr” ${textHits} 次`)
  }
  return { score, reasons }
}

export async function* streamChatGptConversations(file: Blob): AsyncGenerator<ChatGptConversation> {
  const reader = file.stream().pipeThrough(new TextDecoderStream()).getReader()
  let parts: string[] = []
  let capturing = false
  let depth = 0
  let inString = false
  let escaped = false

  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    const chunk = value
    let segmentStart = capturing ? 0 : -1

    for (let i = 0; i < chunk.length; i += 1) {
      const ch = chunk[i]
      if (!capturing) {
        if (ch === '{') {
          capturing = true
          depth = 1
          inString = false
          escaped = false
          parts = []
          segmentStart = i
        }
        continue
      }

      if (inString) {
        if (escaped) escaped = false
        else if (ch === '\\') escaped = true
        else if (ch === '"') inString = false
        continue
      }
      if (ch === '"') {
        inString = true
        continue
      }
      if (ch === '{') depth += 1
      else if (ch === '}') {
        depth -= 1
        if (depth === 0) {
          parts.push(chunk.slice(segmentStart, i + 1))
          const raw = parts.join('')
          parts = []
          capturing = false
          segmentStart = -1
          yield JSON.parse(raw) as ChatGptConversation
        }
      }
    }

    if (capturing && segmentStart >= 0) parts.push(chunk.slice(segmentStart))
  }

  if (capturing || depth !== 0) throw new Error('ChatGPT JSON 文件不完整或格式异常')
}

export const isChatGptMarkdownExport = (file: Blob) => {
  const name = 'name' in file && typeof (file as File).name === 'string' ? (file as File).name.toLowerCase() : ''
  const type = file.type.toLowerCase()
  return name.endsWith('.md') || type.includes('markdown')
}

const decodeHtmlText = (value: string) => value
  .replace(/<br\\s*\\/?\\s*>/giu, '\\n')
  .replace(/<[^>]+>/gu, '')
  .replace(/&#(x[0-9a-f]+|\\d+);/giu, (_match, code: string) => {
    const numeric = code.toLowerCase().startsWith('x')
      ? Number.parseInt(code.slice(1), 16)
      : Number.parseInt(code, 10)
    return Number.isFinite(numeric) ? String.fromCodePoint(numeric) : ''
  })
  .replaceAll('&nbsp;', ' ')
  .replaceAll('&quot;', '"')
  .replaceAll('&#39;', "'")
  .replaceAll('&lt;', '<')
  .replaceAll('&gt;', '>')
  .replaceAll('&amp;', '&')
  .trim()

const markdownStableHash = (value: string) => {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(36)
}

const MARKDOWN_USER_WRAPPER_RE = /<table\\b[^>]*>\\s*<tbody>\\s*<tr>\\s*<td\\b[^>]*>\\s*<p\\b[^>]*>\\s*<strong>([\\s\\S]*?)<\\/strong>\\s*<\\/p>\\s*<\\/td>\\s*<\\/tr>\\s*<\\/tbody>\\s*<\\/table>/giu

export const parseChatGptMarkdownExport = async (file: Blob) => {
  const text = await file.text()
  const matches = [...text.matchAll(MARKDOWN_USER_WRAPPER_RE)]
  if (matches.length === 0) {
    throw new Error('没有识别到 ChatGPT Markdown Export 的用户消息结构')
  }

  const prefix = text.slice(0, matches[0].index ?? 0)
  const heading = prefix.match(/^#\\s+(.+?)\\s*$/mu)?.[1]?.trim()
  const fileName = 'name' in file && typeof (file as File).name === 'string' ? (file as File).name : ''
  const fallbackTitle = fileName.replace(/\\.md$/iu, '').replace(/^\\d{4}-\\d{2}-\\d{2}_/u, '').replaceAll('-', ' ').trim()
  const title = heading || fallbackTitle || '导入的 ChatGPT Markdown 会话'
  const conversationId = `markdown-export:${markdownStableHash(text)}`
  const messages: NormalizedChatGptMessage[] = []
  let previousId: string | null = null

  const pushMessage = (role: 'user' | 'assistant', content: string, sourceIndex: number) => {
    const clean = content.trim()
    if (!clean) return
    const previous = messages.at(-1)
    if (previous?.role === role && previous.content === clean) return
    const id = `${conversationId}:m${messages.length + 1}`
    messages.push({
      external_message_id: id,
      external_parent_message_id: previousId,
      role,
      content: clean,
      created_at: null,
      branch_position: 0,
      source_metadata: {
        source_format: 'chatgpt-markdown-export',
        source_index: sourceIndex,
        original_file_name: fileName || null,
      },
    })
    previousId = id
  }

  matches.forEach((match, index) => {
    pushMessage('user', decodeHtmlText(match[1] ?? ''), index)
    const responseStart = (match.index ?? 0) + match[0].length
    const responseEnd = index + 1 < matches.length ? (matches[index + 1].index ?? text.length) : text.length
    pushMessage('assistant', text.slice(responseStart, responseEnd).trim(), index)
  })

  if (messages.length === 0) throw new Error('Markdown 导出中没有可导入的 user / assistant 消息')
  return {
    conversationId,
    title,
    createdAt: null as string | null,
    updatedAt: null as string | null,
    currentExternalMessageId: messages.at(-1)?.external_message_id ?? null,
    modelSlugs: [] as string[],
    messages,
  }
}

export const scanVeyrChatGptArchive = async (
  file: Blob,
  onProgress?: (scanned: number, candidates: number) => void,
): Promise<ChatGptImportCandidate[]> => {
  if (isChatGptMarkdownExport(file)) {
    const normalized = await parseChatGptMarkdownExport(file)
    const textHits = normalized.messages.reduce((count, message) => count + (VEYR_TEXT_RE.test(message.content) ? 1 : 0), 0)
    const score = VEYR_TEXT_RE.test(normalized.title) ? 120 : textHits > 0 ? 100 : 0
    onProgress?.(1, 1)
    return [{
      conversationId: normalized.conversationId,
      title: normalized.title,
      createdAt: null,
      updatedAt: null,
      messageCount: normalized.messages.length,
      score,
      reasons: score > 0 ? ['Markdown 单线程导出；正文命中“维尔 / Veyr”'] : ['ChatGPT Markdown Export 单线程（手动选择导入）'],
      currentExternalMessageId: normalized.currentExternalMessageId,
    }]
  }

  const candidates: ChatGptImportCandidate[] = []
  let scanned = 0
  for await (const conversation of streamChatGptConversations(file)) {
    scanned += 1
    const conversationId = conversationIdOf(conversation)
    if (!conversationId) continue

    const { score, reasons } = scoreVeyrConversation(conversation)
    const normalized = normalizeChatGptConversation(conversation)
    candidates.push({
      conversationId,
      title: normalized.title,
      createdAt: normalized.createdAt,
      updatedAt: normalized.updatedAt,
      messageCount: normalized.messages.length,
      score,
      reasons: reasons.length > 0 ? reasons : ['普通 ChatGPT 会话（手动选择导入）'],
      currentExternalMessageId: normalized.currentExternalMessageId,
    })

    if (scanned % 25 === 0) onProgress?.(scanned, candidates.length)
  }

  onProgress?.(scanned, candidates.length)
  return candidates.sort((a, b) => {
    if (a.score !== b.score) return b.score - a.score
    const ta = a.updatedAt ? new Date(a.updatedAt).getTime() : 0
    const tb = b.updatedAt ? new Date(b.updatedAt).getTime() : 0
    return tb - ta
  })
}

