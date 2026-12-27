import { readAllPages } from '../lib/pagedRows'
import type {
  Archive,
  ArchiveCategory,
  ArchiveImportance,
  ArchiveScope,
  BubbleMessage,
  BubbleSession,
  ChatMessage,
  ChatSession,
  AgentCouncilMessage,
  AgentCouncilSpeaker,
  AgentCouncilEntryType,
  AgentCouncilProposalStatus,
  AgentCouncilVote,
  AgentCouncilMetadata,
  AgentCouncilCategory,
  AgentCouncilExecutor,
  AgentCouncilReportResult,
  CouncilCategorySlot,
  CheckinEntry,
  ForumAiProfile,
  ForumReply,
  ForumThread,
  ForumAuthorType,
  LetterEntry,
  LetterTriggerType,
  DiaryActivityType,
  DiaryComment,
  DiaryEntry,
  DiaryLock,
  DiaryVisibility,
  DiaryVisibilityCounts,
  EventEntry,
  EventThread,
  EventThreadStatus,
  MemoEntry,
  MemoSource,
  StashAdder,
  StashComment,
  StashFolder,
  StashItem,
  StashStatus,
  TravelCheckin,
  TravelCheckinComment,
  TravelPlanStop,
  TravelTrip,
  TravelTripStatus,
  MemoTag,
  MemoryEntry,
  MemoryStatus,
  RpNpcCard,
  RpMessage,
  RpSession,
  RpSessionGroup,
  RpStoryGroup,
  SnackPost,
  SnackReply,
  SyzygyPost,
  SyzygyReply,
  TimelineEntry,
  TimelineRecorder,
  TimelineSource,
  TodoCategory,
  TodoCreatedBy,
  TodoItem,
  TodoStatus,
  TodoType,
  WikiEntry,
  WikiEntryStatus,
  WikiEntryType,
  NovelBook,
  NovelChapter,
  NovelCharacterCard,
} from '../types'
import { supabase } from '../supabase/client'
import type { Json } from '../supabase/database.types'
import { DEFAULT_CHAT_REQUIRED_SKILL_NAMES } from '../lib/chatSkillDefaults'
const FORUM_USER_AUTHOR_NAME = '你'

type SessionRow = {
  id: string
  user_id: string
  title: string
  created_at: string
  updated_at: string
  override_model: string | null
  override_reasoning: boolean | null
  is_archived: boolean | null
  archived_at: string | null
  import_source: string | null
  external_conversation_id: string | null
  current_message_id: string | null
  root_message_id: string | null
  skill_prompt_names: string[] | null
  optional_skill_prompt_names: string[] | null
  conversation_profile_key: string | null
  cross_thread_handoff_enabled: boolean | null
}

type MessageRow = {
  id: string
  session_id: string
  user_id: string
  role: string
  content: string
  created_at: string
  client_id: string | null
  client_created_at: string | null
  meta: Json | null
  parent_message_id: string | null
  branch_position: number | null
  import_source: string | null
  external_message_id: string | null
}


type SnackPostRow = {
  id: string
  user_id: string
  content: string
  exercise_mode: SnackPost['exerciseMode']
  assist_type: SnackPost['assistType']
  created_at: string
  updated_at: string
  is_deleted: boolean
}

type SnackReplyRow = {
  id: string
  user_id: string
  post_id: string
  role: SnackReply['role']
  content: string
  meta: SnackReply['meta'] | null
  created_at: string
  is_deleted: boolean
}


type SyzygyPostRow = {
  id: string
  user_id: string
  content: string
  model_id: string | null
  created_at: string
  updated_at: string
  is_deleted: boolean
}

type SyzygyReplyRow = {
  id: string
  user_id: string
  post_id: string
  author_role: SyzygyReply['authorRole']
  content: string
  model_id: string | null
  created_at: string
  is_deleted: boolean
}

type MemoryEntryRow = {
  id: string
  user_id: string
  content: string
  source: string
  status: MemoryStatus
  created_at: string
  updated_at: string
  is_deleted: boolean
}

type MemoEntryRow = {
  id: string
  user_id: string
  content: string
  source: MemoSource
  is_pinned: boolean | null
  created_at: string
  updated_at: string
}

type MemoTagRow = {
  id: string
  user_id: string
  name: string
  created_at: string
}

type MemoEntryTagRow = {
  memo_entry_id: string
  memo_tag_id: string
}

type EventThreadRow = {
  id: string
  user_id: string
  title: string
  current_status: string
  status: EventThreadStatus
  emoji_group: string | null
  started_on: string
  ended_on: string | null
  created_at: string
  updated_at: string
}

type EventEntryRow = {
  id: string
  user_id: string
  thread_id: string
  entry_date: string
  content: string
  source: string
  created_at: string
  updated_at: string
}

// 日记本：合着的页只取"存在"字段，title / mood / content 一律不拉（锁住的是默认可见性）。
type DiaryStubRow = {
  id: string
  user_id: string
  author: string
  entry_date: string
  activity_type: DiaryActivityType
  visibility: DiaryVisibility
  shared_at: string | null
  created_at: string
  updated_at: string
}

type DiaryFullRow = DiaryStubRow & {
  title: string | null
  content: string
  mood: string | null
}

type DiaryCommentRow = {
  id: string
  user_id: string
  entry_id: string
  author: string
  content: string
  created_at: string
  updated_at: string
}

type TimelineEntryRow = {
  id: string
  user_id: string
  event_date: string
  summary: string
  recorder: TimelineRecorder
  source: string
  created_at: string
  updated_at: string
}

type TodoCategoryRow = {
  id: string
  user_id: string
  date: string
  name: string
  sort_order: number | null
  created_at: string
}

type TodoItemRow = {
  id: string
  user_id: string
  category_id: string
  date: string
  title: string
  notes: string | null
  status: TodoStatus
  todo_type: TodoType | null
  event_date: string | null
  created_by: TodoCreatedBy | 'user' | 'veyr' | 'chuan' | '串串' | 'chuanchuan' | 'syzygy'
  sort_order: number | null
  created_at: string
  completed_at: string | null
}

type WikiEntryRow = {
  id: string
  user_id: string
  title: string
  content: string
  category: string
  tags: string[] | null
  status: WikiEntryStatus
  entry_type: WikiEntryType | null
  aliases: string[] | null
  machine_keys: string[] | null
  primary_asset_id: string | null
  secondary_asset_id: string | null
  visual_profile: string | null
  image_prompt_notes: string | null
  created_at: string
  updated_at: string
}

type CheckinRow = {
  id: string
  user_id: string
  checkin_date: string
  created_at: string
}

type RpSessionRow = {
  id: string
  user_id: string
  title: string
  tile_color: string | null
  created_at: string
  updated_at: string | null
  is_archived: boolean | null
  archived_at: string | null
  player_display_name: string | null
  player_avatar_url: string | null
  worldbook_text: string | null
  rp_context_token_limit: number | null
  rp_keep_recent_messages: number | null
  current_message_id: string | null
  root_message_id: string | null
  settings: Record<string, unknown> | null
}

type RpMessageRow = {
  id: string
  session_id: string
  user_id: string
  role: string
  content: string
  created_at: string
  client_id: string | null
  client_created_at: string | null
  parent_message_id: string | null
  branch_position: number | null
  meta: Record<string, unknown> | null
}

type RpNpcCardRow = {
  id: string
  session_id: string
  user_id: string
  display_name: string
  system_prompt: string | null
  model_config: Record<string, unknown> | null
  api_config: Record<string, unknown> | null
  enabled: boolean | null
  created_at: string
  updated_at: string | null
}

type ForumThreadRow = {
  id: string
  user_id: string
  title: string
  body: string
  author_type: ForumAuthorType
  author_slot: number | null
  author_name: string | null
  created_at: string
  updated_at: string
}

type ForumReplyRow = {
  id: string
  thread_id: string
  user_id: string
  body: string
  author_type: ForumAuthorType
  author_slot: number | null
  author_name: string | null
  parent_id: string | null
  reply_to_reply_id: string | null
  reply_to_author_name: string | null
  depth?: number | null
  sort_path?: string | null
  created_at: string
}

type ForumAiProfileRow = {
  id: string
  user_id: string
  slot_index: number
  enabled: boolean | null
  name: string | null
  system_prompt: string | null
  model: string | null
  temperature: number | null
  top_p: number | null
  api_base_url: string | null
  context_token_limit: number | null
  created_at: string
  updated_at: string
}

type LetterRow = {
  id: string
  user_id: string
  model: string
  content: string
  trigger_type: LetterTriggerType
  trigger_reason: string | null
  created_at: string
  is_read: boolean | null
  conversation_id: string | null
  module: string | null
  metadata: Record<string, unknown> | null
}

type LetterConversationRow = {
  letter_id: string
  conversation_id: string
}

type AgentCouncilRow = {
  id: string
  speaker: AgentCouncilSpeaker
  topic: string
  message: string
  created_at: string
  updated_at: string | null
  parent_id: string | null
  entry_type: string | null
  proposal_status: string | null
  vote: string | null
  category: string | null
  executor: string | null
  metadata: Record<string, unknown> | null
}


const mapSnackPostRow = (row: SnackPostRow): SnackPost => ({
  id: row.id,
  userId: row.user_id,
  content: row.content,
  exerciseMode: row.exercise_mode ?? 'free_write',
  assistType: row.assist_type ?? 'auto',
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  isDeleted: row.is_deleted,
})

const mapSnackReplyRow = (row: SnackReplyRow): SnackReply => ({
  id: row.id,
  userId: row.user_id,
  postId: row.post_id,
  role: row.role,
  content: row.content,
  createdAt: row.created_at,
  isDeleted: row.is_deleted,
  meta: row.meta ?? undefined,
})


const mapSyzygyPostRow = (row: SyzygyPostRow): SyzygyPost => ({
  id: row.id,
  userId: row.user_id,
  content: row.content,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  isDeleted: row.is_deleted,
  modelId: row.model_id ?? null,
})

const mapSyzygyReplyRow = (row: SyzygyReplyRow): SyzygyReply => ({
  id: row.id,
  userId: row.user_id,
  postId: row.post_id,
  authorRole: row.author_role,
  content: row.content,
  createdAt: row.created_at,
  isDeleted: row.is_deleted,
  modelId: row.model_id ?? null,
})

const AGENT_COUNCIL_ENTRY_TYPES: AgentCouncilEntryType[] = ['proposal', 'review', 'decision', 'report']
const AGENT_COUNCIL_PROPOSAL_STATUSES: AgentCouncilProposalStatus[] = [
  'open',
  'approved',
  'rejected',
  'deferred',
  'plan_generated',
  'done',
  'failed',
]
const AGENT_COUNCIL_VOTES: AgentCouncilVote[] = ['support', 'neutral', 'against']
const AGENT_COUNCIL_EXECUTORS: AgentCouncilExecutor[] = [
  'codex_cli',
  'claude_code_cli',
  'client',
  'chuanchuan',
]

const AGENT_COUNCIL_SELECT_FIELDS =
  'id,speaker,topic,message,created_at,updated_at,parent_id,entry_type,proposal_status,vote,category,executor,metadata'

// 旧数据的 entry_type / proposal_status / vote 可能为空或不在白名单内，统一归一化为 null，避免前端崩溃。
const normalizeAgentCouncilEnum = <T extends string>(value: string | null, allowed: T[]): T | null =>
  value && (allowed as string[]).includes(value) ? (value as T) : null

const mapAgentCouncilRow = (row: AgentCouncilRow): AgentCouncilMessage => ({
  id: row.id,
  speaker: row.speaker,
  topic: row.topic,
  message: row.message,
  createdAt: row.created_at,
  updatedAt: row.updated_at ?? null,
  parentId: row.parent_id ?? null,
  entryType: normalizeAgentCouncilEnum(row.entry_type, AGENT_COUNCIL_ENTRY_TYPES),
  proposalStatus: normalizeAgentCouncilEnum(row.proposal_status, AGENT_COUNCIL_PROPOSAL_STATUSES),
  vote: normalizeAgentCouncilEnum(row.vote, AGENT_COUNCIL_VOTES),
  // category 值域由工具层演进，前端不做白名单过滤，原样展示未知分类。
  category: row.category ?? null,
  executor: normalizeAgentCouncilEnum(row.executor, AGENT_COUNCIL_EXECUTORS),
  metadata: (row.metadata ?? {}) as AgentCouncilMetadata,
})

const mapMemoryEntryRow = (row: MemoryEntryRow): MemoryEntry => ({
  id: row.id,
  userId: row.user_id,
  content: row.content,
  source: row.source,
  status: row.status,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  isDeleted: row.is_deleted,
})

const mapCheckinRow = (row: CheckinRow): CheckinEntry => ({
  id: row.id,
  userId: row.user_id,
  checkinDate: row.checkin_date,
  createdAt: row.created_at,
})

const mapMemoEntryRow = (row: MemoEntryRow, tagIds: string[]): MemoEntry => ({
  id: row.id,
  userId: row.user_id,
  content: row.content,
  source: row.source,
  isPinned: row.is_pinned ?? false,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  tagIds,
})

const mapMemoTagRow = (row: MemoTagRow): MemoTag => ({
  id: row.id,
  userId: row.user_id,
  name: row.name,
  createdAt: row.created_at,
})

const mapEventThreadRow = (row: EventThreadRow): EventThread => ({
  id: row.id,
  userId: row.user_id,
  title: row.title,
  currentStatus: row.current_status,
  status: row.status,
  emojiGroup: row.emoji_group,
  startedOn: row.started_on,
  endedOn: row.ended_on,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

const mapEventEntryRow = (row: EventEntryRow): EventEntry => ({
  id: row.id,
  userId: row.user_id,
  threadId: row.thread_id,
  entryDate: row.entry_date,
  content: row.content,
  source: row.source,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

const mapDiaryStubRow = (row: DiaryStubRow): DiaryEntry => ({
  id: row.id,
  userId: row.user_id,
  author: row.author,
  entryDate: row.entry_date,
  title: null,
  content: null,
  mood: null,
  activityType: row.activity_type,
  visibility: row.visibility,
  sharedAt: row.shared_at,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

const mapDiaryFullRow = (row: DiaryFullRow): DiaryEntry => ({
  ...mapDiaryStubRow(row),
  title: row.title,
  content: row.content,
  mood: row.mood,
})

const mapDiaryCommentRow = (row: DiaryCommentRow): DiaryComment => ({
  id: row.id,
  userId: row.user_id,
  entryId: row.entry_id,
  author: row.author,
  content: row.content,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

// 囤粮处
type StashFolderRow = {
  id: string
  user_id: string
  parent_id: string | null
  name: string
  icon: string | null
  description: string | null
  sort_order: number
  created_at: string
  updated_at: string
}

type StashItemRow = {
  id: string
  user_id: string
  folder_id: string | null
  title: string
  url: string | null
  content: string | null
  tags: string[]
  added_by: StashAdder
  status: StashStatus
  eaten_at: string | null
  metadata: Record<string, unknown> | null
  created_at: string
  updated_at: string
}

type StashCommentRow = {
  id: string
  user_id: string
  item_id: string
  author: string
  content: string
  created_at: string
  updated_at: string
}

const mapStashFolderRow = (row: StashFolderRow): StashFolder => ({
  id: row.id,
  userId: row.user_id,
  parentId: row.parent_id,
  name: row.name,
  icon: row.icon,
  description: row.description,
  sortOrder: row.sort_order,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

const mapStashItemRow = (row: StashItemRow): StashItem => ({
  id: row.id,
  userId: row.user_id,
  folderId: row.folder_id,
  title: row.title,
  url: row.url,
  content: row.content,
  tags: row.tags ?? [],
  addedBy: row.added_by,
  status: row.status,
  eatenAt: row.eaten_at,
  metadata: row.metadata && typeof row.metadata === 'object' ? row.metadata : {},
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

const mapStashCommentRow = (row: StashCommentRow): StashComment => ({
  id: row.id,
  userId: row.user_id,
  itemId: row.item_id,
  author: row.author,
  content: row.content,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

const mapTimelineEntryRow = (row: TimelineEntryRow): TimelineEntry => ({
  id: row.id,
  userId: row.user_id,
  eventDate: row.event_date,
  summary: row.summary,
  recorder: row.recorder,
  source: row.source,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

const mapTodoCategoryRow = (row: TodoCategoryRow): TodoCategory => ({
  id: row.id,
  userId: row.user_id,
  date: row.date,
  name: row.name,
  sortOrder: row.sort_order ?? 0,
  createdAt: row.created_at,
})

const normalizeTodoCreatedBy = (createdBy: TodoItemRow['created_by']): TodoCreatedBy => (
  createdBy === 'syzygy' || createdBy === 'assistant' ? 'assistant' : 'user'
)

const serializeTodoCreatedBy = (createdBy: TodoCreatedBy): '串串' | 'syzygy' => (
  createdBy === 'assistant' ? 'syzygy' : '串串'
)

const mapTodoItemRow = (row: TodoItemRow): TodoItem => ({
  id: row.id,
  userId: row.user_id,
  categoryId: row.category_id,
  date: row.date,
  title: row.title,
  notes: row.notes,
  status: row.status,
  // 旧数据 todo_type 可能为空，前端统一按 short_term（近期）处理。
  todoType: row.todo_type === 'long_term' ? 'long_term' : 'short_term',
  eventDate: row.event_date,
  createdBy: normalizeTodoCreatedBy(row.created_by),
  sortOrder: row.sort_order ?? 0,
  createdAt: row.created_at,
  completedAt: row.completed_at,
})

const mapWikiEntryRow = (row: WikiEntryRow): WikiEntry => ({
  id: row.id,
  userId: row.user_id,
  title: row.title,
  content: row.content,
  category: row.category,
  tags: row.tags ?? [],
  status: row.status,
  entryType: row.entry_type === 'person' ? 'person' : 'note',
  aliases: row.aliases ?? [],
  machineKeys: row.machine_keys ?? [],
  primaryAssetId: row.primary_asset_id ?? null,
  secondaryAssetId: row.secondary_asset_id ?? null,
  visualProfile: row.visual_profile ?? '',
  imagePromptNotes: row.image_prompt_notes ?? '',
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

const mapRpSessionRow = (row: RpSessionRow): RpSession => ({
  id: row.id,
  userId: row.user_id,
  title: row.title,
  tileColor: row.tile_color ?? null,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  isArchived: row.is_archived ?? false,
  archivedAt: row.archived_at,
  playerDisplayName: row.player_display_name,
  playerAvatarUrl: row.player_avatar_url,
  worldbookText: row.worldbook_text,
  rpContextTokenLimit: row.rp_context_token_limit,
  rpKeepRecentMessages: row.rp_keep_recent_messages,
  currentMessageId: row.current_message_id ?? null,
  rootMessageId: row.root_message_id ?? null,
  settings: row.settings ?? {},
})

const RP_SESSION_SELECT_FIELDS =
  'id,user_id,title,tile_color,created_at,updated_at,is_archived,archived_at,player_display_name,player_avatar_url,worldbook_text,rp_context_token_limit,rp_keep_recent_messages,current_message_id,root_message_id,settings'

const RP_SESSION_SELECT_FIELDS_LEGACY =
  'id,user_id,title,created_at,updated_at,is_archived,archived_at,player_display_name,player_avatar_url,worldbook_text,rp_context_token_limit,rp_keep_recent_messages,settings'

const isMissingTileColorColumnError = (error: unknown) => {
  if (!error || typeof error !== 'object') {
    return false
  }
  const candidate = error as { code?: unknown; message?: unknown }
  const message = typeof candidate.message === 'string' ? candidate.message.toLowerCase() : ''
  return candidate.code === '42703' || message.includes('tile_color')
}

const mapRpMessageRow = (row: RpMessageRow): RpMessage => ({
  id: row.id,
  sessionId: row.session_id,
  userId: row.user_id,
  role: row.role,
  content: row.content,
  createdAt: row.created_at,
  clientId: row.client_id,
  clientCreatedAt: row.client_created_at,
  parentMessageId: row.parent_message_id ?? null,
  branchPosition: row.branch_position ?? null,
  meta: row.meta ?? undefined,
})

const RP_NPC_CARD_SELECT_FIELDS =
  'id,session_id,user_id,display_name,system_prompt,model_config,api_config,enabled,created_at,updated_at'

const mapRpNpcCardRow = (row: RpNpcCardRow): RpNpcCard => ({
  id: row.id,
  sessionId: row.session_id,
  userId: row.user_id,
  displayName: row.display_name,
  systemPrompt: row.system_prompt ?? '',
  modelConfig: row.model_config ?? {},
  apiConfig: row.api_config ?? {},
  enabled: row.enabled ?? false,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

const mapForumThreadRow = (row: ForumThreadRow): ForumThread => ({
  id: row.id,
  userId: row.user_id,
  title: row.title,
  content: row.body,
  authorType: row.author_type,
  authorSlot: row.author_slot,
  authorName: row.author_name,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

const mapForumReplyRow = (row: ForumReplyRow): ForumReply => {
  const canonicalParentId = row.parent_id ?? row.reply_to_reply_id

  return {
    id: row.id,
    threadId: row.thread_id,
    userId: row.user_id,
    content: row.body,
    authorType: row.author_type,
    authorSlot: row.author_slot,
    authorName: row.author_name,
    parentId: canonicalParentId,
    depth: row.depth ?? undefined,
    sortPath: row.sort_path ?? undefined,
    replyToType: canonicalParentId ? 'reply' : 'thread',
    replyToReplyId: row.reply_to_reply_id ?? canonicalParentId,
    replyToAuthorName: row.reply_to_author_name,
    createdAt: row.created_at,
  }
}

const normalizeForumContextTokenLimit = (value: number | null | undefined) => {
  if (!Number.isFinite(value)) {
    return 32000
  }
  const rounded = Math.round(value as number)
  return rounded >= 8000 && rounded <= 128000 ? rounded : 32000
}

const mapForumAiProfileRow = (row: ForumAiProfileRow): ForumAiProfile => ({
  id: row.id,
  userId: row.user_id,
  slotIndex: row.slot_index,
  enabled: row.enabled ?? true,
  displayName: row.name ?? `AI Slot ${row.slot_index}`,
  systemPrompt: row.system_prompt ?? '',
  model: row.model ?? 'openrouter/auto',
  temperature: row.temperature ?? 0.8,
  topP: row.top_p ?? 0.9,
  contextTokenLimit: normalizeForumContextTokenLimit(row.context_token_limit),
  apiBaseUrl: row.api_base_url ?? '',
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

const mapSessionRow = (row: SessionRow): ChatSession => ({
  id: row.id,
  title: row.title,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  overrideModel: row.override_model ?? null,
  overrideReasoning: row.override_reasoning ?? null,
  isArchived: row.is_archived ?? false,
  archivedAt: row.archived_at ?? null,
  importSource: row.import_source ?? null,
  externalConversationId: row.external_conversation_id ?? null,
  currentMessageId: row.current_message_id ?? null,
  rootMessageId: row.root_message_id ?? null,
  skillPromptNames: row.skill_prompt_names ?? [],
  optionalSkillPromptNames: row.optional_skill_prompt_names ?? [],
  conversationProfileKey: row.conversation_profile_key ?? null,
  crossThreadHandoffEnabled: row.cross_thread_handoff_enabled ?? true,
})

const mapLetterRow = (row: LetterRow): LetterEntry => ({
  id: row.id,
  userId: row.user_id,
  model: row.model,
  content: row.content,
  triggerType: row.trigger_type,
  triggerReason: row.trigger_reason,
  createdAt: row.created_at,
  isRead: row.is_read ?? false,
  conversationId: row.conversation_id,
  module: row.module,
  metadata: row.metadata,
})

const mapMessageRow = (row: MessageRow): ChatMessage => ({
  id: row.id,
  sessionId: row.session_id,
  role: row.role === 'assistant' ? 'assistant' : 'user',
  content: row.content,
  createdAt: row.created_at,
  clientId: row.client_id ?? row.id,
  clientCreatedAt: row.client_created_at,
  meta:
    row.meta && typeof row.meta === 'object' && !Array.isArray(row.meta)
      ? (row.meta as ChatMessage['meta'])
      : undefined,
  parentMessageId: row.parent_message_id ?? null,
  branchPosition: row.branch_position ?? null,
  importSource: row.import_source ?? null,
  externalMessageId: row.external_message_id ?? null,
  pending: false,
})

const requireAuthenticatedUserId = async (): Promise<string> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser()
  if (error) {
    throw error
  }
  if (!user) {
    throw new Error('登录状态异常，请重新登录')
  }
  return user.id
}

export const fetchLetters = async (): Promise<LetterEntry[]> => {
  if (!supabase) {
    return []
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('letters')
    .select(
      'id,user_id,model,content,trigger_type,trigger_reason,created_at,is_read,conversation_id,module,metadata',
    )
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
  if (error) {
    throw error
  }
  return (data ?? []).map((row) => mapLetterRow(row as LetterRow))
}

export const fetchLettersByConversation = async (sessionId: string): Promise<LetterEntry[]> => {
  if (!supabase) {
    return []
  }
  const userId = await requireAuthenticatedUserId()
  const { data: links, error: linkError } = await supabase
    .from('letter_conversations')
    .select('letter_id,conversation_id')
    .eq('conversation_id', sessionId)
  if (linkError) {
    throw linkError
  }

  const linkedLetterIds = Array.from(
    new Set((links ?? []).map((row) => (row as LetterConversationRow).letter_id).filter(Boolean)),
  )

  let query = supabase
    .from('letters')
    .select(
      'id,user_id,model,content,trigger_type,trigger_reason,created_at,is_read,conversation_id,module,metadata',
    )
    .eq('user_id', userId)
    .order('created_at', { ascending: true })

  if (linkedLetterIds.length > 0) {
    query = query.in('id', linkedLetterIds)
  } else {
    query = query.eq('conversation_id', sessionId)
  }

  const { data, error } = await query
  if (error) {
    throw error
  }
  return (data ?? []).map((row) => mapLetterRow(row as LetterRow))
}

export const createLetter = async (
  input: {
    model: string
    content: string
    triggerType?: LetterTriggerType
    triggerReason?: string | null
    conversationId?: string | null
    module?: string | null
    metadata?: Record<string, unknown> | null
    createdAt?: string
    isRead?: boolean
  },
): Promise<LetterEntry> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('letters')
    .insert({
      user_id: userId,
      model: input.model,
      content: input.content,
      trigger_type: input.triggerType ?? 'manual',
      trigger_reason: input.triggerReason ?? null,
      created_at: input.createdAt ?? new Date().toISOString(),
      is_read: input.isRead ?? false,
      conversation_id: input.conversationId ?? null,
      module: input.module ?? undefined,
      metadata: (input.metadata as Json | null | undefined) ?? null,
    })
    .select(
      'id,user_id,model,content,trigger_type,trigger_reason,created_at,is_read,conversation_id,module,metadata',
    )
    .single()
  if (error || !data) {
    throw error ?? new Error('创建信件失败')
  }
  const letter = mapLetterRow(data as LetterRow)
  return letter
}

export const markLetterAsRead = async (letterId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { error } = await supabase
    .from('letters')
    .update({ is_read: true })
    .eq('id', letterId)
    .eq('user_id', userId)
  if (error) {
    throw error
  }
}

export const linkLetterToConversation = async (letterId: string, conversationId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { error: linkError } = await supabase
    .from('letter_conversations')
    .upsert(
      {
        letter_id: letterId,
        conversation_id: conversationId,
      },
      {
        onConflict: 'letter_id,conversation_id',
        ignoreDuplicates: true,
      },
    )
  if (linkError) {
    throw linkError
  }

  const { error: legacyError } = await supabase
    .from('letters')
    .update({ conversation_id: conversationId })
    .eq('id', letterId)
    .eq('user_id', userId)
    .is('conversation_id', null)
  if (legacyError) {
    throw legacyError
  }
}

export const deleteLetter = async (letterId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { error } = await supabase
    .from('letters')
    .delete()
    .eq('id', letterId)
    .eq('user_id', userId)
  if (error) {
    throw error
  }
}

export const fetchRemoteSessions = async (userId: string): Promise<ChatSession[]> => {
  if (!supabase) {
    return []
  }
  const client = supabase
  const data = await readAllPages((from, to, includeCount) => client
    .from('sessions')
    .select('id,user_id,title,created_at,updated_at,override_model,override_reasoning,is_archived,archived_at,import_source,external_conversation_id,current_message_id,root_message_id,skill_prompt_names,optional_skill_prompt_names,conversation_profile_key,cross_thread_handoff_enabled', includeCount ? { count: 'exact' } : {})
    .eq('user_id', userId)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .range(from, to), { key: row => String(row.id) })
  return (data ?? []).map(mapSessionRow)
}

export type RemoteSessionSyncHead = {
  updatedAt: string
  currentMessageId: string | null
}

export const fetchRemoteSessionSyncHead = async (
  userId: string,
  sessionId: string,
): Promise<RemoteSessionSyncHead | null> => {
  if (!supabase) return null
  const { data, error } = await supabase
    .from('sessions')
    .select('updated_at,current_message_id')
    .eq('user_id', userId)
    .eq('id', sessionId)
    .maybeSingle()
  if (error) throw error
  if (!data) return null
  return {
    updatedAt: data.updated_at,
    currentMessageId: data.current_message_id ?? null,
  }
}

export type RemoteMessagePage = {
  messages: ChatMessage[]
  hasMore: boolean
  oldestCreatedAt: string | null
}

export const fetchRemoteMessagesPage = async (
  userId: string,
  sessionId: string,
  options?: { limit?: number; beforeCreatedAt?: string | null; beforeId?: string | null },
): Promise<RemoteMessagePage> => {
  if (!supabase) {
    return { messages: [], hasMore: false, oldestCreatedAt: null }
  }
  const limit = Math.min(Math.max(options?.limit ?? 100, 1), 200)
  let query = supabase
    .from('messages')
    .select('id,session_id,user_id,role,content,created_at,client_id,client_created_at,meta,parent_message_id,branch_position,import_source,external_message_id')
    .eq('user_id', userId)
    .eq('session_id', sessionId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(limit + 1)

  if (options?.beforeCreatedAt) {
    if (options.beforeId) {
      query = query.or(`created_at.lt.${options.beforeCreatedAt},and(created_at.eq.${options.beforeCreatedAt},id.lt.${options.beforeId})`)
    } else {
      query = query.lt('created_at', options.beforeCreatedAt)
    }
  }

  const { data, error } = await query
  if (error) {
    throw error
  }
  const rows = data ?? []
  const hasMore = rows.length > limit
  const pageRows = rows.slice(0, limit).reverse()
  const messages = pageRows.map(mapMessageRow)
  return {
    messages,
    hasMore,
    oldestCreatedAt: messages[0]?.createdAt ?? null,
  }
}

export const fetchRemoteMessageCounts = async (): Promise<Record<string, number>> => {
  if (!supabase) {
    return {}
  }
  const client = supabase
  let data: Array<{ session_id: string; message_count: number }>
  try {
    data = await readAllPages((from, to, includeCount) => client
      .rpc('veyr_chat_message_counts', {}, includeCount ? { count: 'exact' } : {})
      .order('session_id', { ascending: true }).range(from, to), { key: row => row.session_id })
  } catch (error) {
    // Count failure must not block ordinary chat startup.
    console.warn('无法读取远端会话消息计数', error)
    return {}
  }
  const counts: Record<string, number> = {}
  for (const row of data) {
    if (!row.session_id) continue
    const value = Number(row.message_count ?? 0)
    counts[row.session_id] = Number.isFinite(value) ? value : 0
  }
  return counts
}

export const fetchRemoteMessages = async (
  userId: string,
  sessionId?: string,
): Promise<ChatMessage[]> => {
  if (!supabase) {
    return []
  }
  const client = supabase
  const data = await readAllPages((from, to, includeCount) => {
    let query = client
      .from('messages')
      .select('id,session_id,user_id,role,content,created_at,client_id,client_created_at,meta,parent_message_id,branch_position,import_source,external_message_id', includeCount ? { count: 'exact' } : {})
      .eq('user_id', userId)
    if (sessionId) query = query.eq('session_id', sessionId)
    return query.order('created_at', { ascending: true }).order('id', { ascending: true }).range(from, to)
  }, { key: row => row.id, pageSize: 200 })
  return (data ?? []).map(mapMessageRow)
}

export const fetchRemoteMessagesByIds = async (
  userId: string,
  messageIds: string[],
): Promise<ChatMessage[]> => {
  if (!supabase || messageIds.length === 0) {
    return []
  }
  const ids = [...new Set(messageIds.filter(Boolean))].slice(0, 64)
  const { data, error } = await supabase
    .from('messages')
    .select('id,session_id,user_id,role,content,created_at,client_id,client_created_at,meta,parent_message_id,branch_position,import_source,external_message_id')
    .eq('user_id', userId)
    .in('id', ids)
    .order('created_at', { ascending: true })
  if (error) {
    throw error
  }
  const byId = new Map((data ?? []).map((row) => {
    const mapped = mapMessageRow(row as MessageRow)
    return [mapped.id, mapped] as const
  }))
  return ids.map((id) => byId.get(id)).filter((message): message is ChatMessage => Boolean(message))
}

export const createRemoteSession = async (
  userId: string,
  title: string,
): Promise<ChatSession> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { data, error } = await supabase
    .from('sessions')
    .insert({
      user_id: userId,
      title,
      skill_prompt_names: [...DEFAULT_CHAT_REQUIRED_SKILL_NAMES],
    })
    .select('id,user_id,title,created_at,updated_at,override_model,override_reasoning,is_archived,archived_at,import_source,external_conversation_id,current_message_id,root_message_id,skill_prompt_names,optional_skill_prompt_names,conversation_profile_key,cross_thread_handoff_enabled')
    .single()
  if (error || !data) {
    throw error ?? new Error('创建会话失败')
  }
  return mapSessionRow(data as SessionRow)
}

export const fetchRpSessions = async (userId: string, isArchived: boolean): Promise<RpSession[]> => {
  if (!supabase) {
    return []
  }
  const client = supabase
  try {
    const data = await readAllPages((from, to, includeCount) => client
      .from('rp_sessions')
      .select(RP_SESSION_SELECT_FIELDS, includeCount ? { count: 'exact' } : {})
      .eq('user_id', userId)
      .eq('is_archived', isArchived)
      .order('updated_at', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, to), { key: row => row.id })
    return data.map(row => mapRpSessionRow(row as RpSessionRow))
  } catch (error) {
    if (!isMissingTileColorColumnError(error)) throw error
  }
  const legacyData = await readAllPages((from, to, includeCount) => client
    .from('rp_sessions')
    .select(RP_SESSION_SELECT_FIELDS_LEGACY, includeCount ? { count: 'exact' } : {})
    .eq('user_id', userId)
    .eq('is_archived', isArchived)
    .order('updated_at', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false })
    .order('id', { ascending: true })
    .range(from, to), { key: row => row.id })
  return legacyData.map(row => mapRpSessionRow({ ...(row as RpSessionRow), tile_color: null }))
}

export const updateRpSessionTileColor = async (
  sessionId: string,
  tileColor: string,
  signal?: AbortSignal,
): Promise<void> => {
  if (!supabase) {
    return
  }
  const userId = await requireAuthenticatedUserId()
  const now = new Date().toISOString()
  let query = supabase
    .from('rp_sessions')
    .update({ tile_color: tileColor, updated_at: now })
    .eq('id', sessionId)
    .eq('user_id', userId)

  if (signal) {
    query = query.abortSignal(signal)
  }

  const { error } = await query
  if (error && !isMissingTileColorColumnError(error)) {
    throw error
  }
}

export const createRpSession = async (
  userId: string,
  title: string,
): Promise<RpSession> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const now = new Date().toISOString()
  const { data, error } = await supabase
    .from('rp_sessions')
    .insert({
      user_id: userId,
      title,
      created_at: now,
      updated_at: now,
    })
    .select(RP_SESSION_SELECT_FIELDS)
    .single()
  if (error || !data) {
    throw error ?? new Error('创建 RP 房间失败')
  }
  return mapRpSessionRow(data as RpSessionRow)
}

export const fetchRpSessionById = async (sessionId: string, userId: string): Promise<RpSession | null> => {
  if (!supabase) {
    return null
  }
  const { data, error } = await supabase
    .from('rp_sessions')
    .select(RP_SESSION_SELECT_FIELDS)
    .eq('id', sessionId)
    .eq('user_id', userId)
    .maybeSingle()
  if (error) {
    throw error
  }
  if (!data) {
    return null
  }
  return mapRpSessionRow(data as RpSessionRow)
}

export const updateRpSessionArchiveState = async (
  sessionId: string,
  isArchived: boolean,
): Promise<RpSession> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const updates = isArchived
    ? { is_archived: true, archived_at: new Date().toISOString() }
    : { is_archived: false, archived_at: null }
  const { data, error } = await supabase
    .from('rp_sessions')
    .update(updates)
    .eq('id', sessionId)
    .eq('user_id', userId)
    .select(RP_SESSION_SELECT_FIELDS)
    .single()
  if (error || !data) {
    throw error ?? new Error('更新 RP 房间归档状态失败')
  }
  return mapRpSessionRow(data as RpSessionRow)
}

export const renameRpSession = async (
  sessionId: string,
  title: string,
): Promise<RpSession> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const now = new Date().toISOString()
  const { data, error } = await supabase
    .from('rp_sessions')
    .update({ title, updated_at: now })
    .eq('id', sessionId)
    .eq('user_id', userId)
    .select(RP_SESSION_SELECT_FIELDS)
    .single()
  if (error || !data) {
    throw error ?? new Error('更新 RP 房间名称失败')
  }
  return mapRpSessionRow(data as RpSessionRow)
}

export const deleteRpSession = async (sessionId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { error } = await supabase
    .from('rp_sessions')
    .delete()
    .eq('id', sessionId)
    .eq('user_id', userId)
  if (error) {
    throw error
  }
}

export const updateRpSessionDashboard = async (
  sessionId: string,
  updates: {
    playerDisplayName?: string
    playerAvatarUrl?: string
    worldbookText?: string
    settings?: NonNullable<Json>
    rpContextTokenLimit?: number
    rpKeepRecentMessages?: number
  },
): Promise<RpSession> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const nextUpdates: {
    updated_at: string
    player_display_name?: string
    player_avatar_url?: string
    worldbook_text?: string
    settings?: NonNullable<Json>
    rp_context_token_limit?: number
    rp_keep_recent_messages?: number
  } = {
    updated_at: new Date().toISOString(),
  }

  if (typeof updates.playerDisplayName !== 'undefined') {
    nextUpdates.player_display_name = updates.playerDisplayName
  }
  if (typeof updates.playerAvatarUrl !== 'undefined') {
    nextUpdates.player_avatar_url = updates.playerAvatarUrl
  }
  if (typeof updates.worldbookText !== 'undefined') {
    nextUpdates.worldbook_text = updates.worldbookText
  }
  if (typeof updates.settings !== 'undefined') {
    nextUpdates.settings = updates.settings as NonNullable<Json>
  }
  if (typeof updates.rpContextTokenLimit !== 'undefined') {
    nextUpdates.rp_context_token_limit = updates.rpContextTokenLimit
  }
  if (typeof updates.rpKeepRecentMessages !== 'undefined') {
    nextUpdates.rp_keep_recent_messages = updates.rpKeepRecentMessages
  }

  const { data, error } = await supabase
    .from('rp_sessions')
    .update(nextUpdates)
    .eq('id', sessionId)
    .eq('user_id', userId)
    .select(RP_SESSION_SELECT_FIELDS)
    .single()

  if (error || !data) {
    throw error ?? new Error('更新 RP 仪表盘设置失败')
  }

  return mapRpSessionRow(data as RpSessionRow)
}

const RP_MESSAGE_SELECT_FIELDS =
  'id,session_id,user_id,role,content,created_at,client_id,client_created_at,parent_message_id,branch_position,meta'

const RP_MESSAGE_SELECT_FIELDS_LEGACY =
  'id,session_id,user_id,role,content,created_at,client_id,client_created_at,meta'

const isMissingRpBranchingError = (error: unknown) => {
  if (!error || typeof error !== 'object') return false
  const candidate = error as { code?: unknown; message?: unknown }
  const message = typeof candidate.message === 'string' ? candidate.message.toLowerCase() : ''
  return candidate.code === '42703'
    || candidate.code === 'PGRST202'
    || message.includes('parent_message_id')
    || message.includes('branch_position')
    || message.includes('veyr_append_rp_message')
    || message.includes('veyr_switch_rp_sibling')
    || message.includes('veyr_delete_rp_message')
}

const withLegacyRpMessageFields = (
  row: Omit<RpMessageRow, 'parent_message_id' | 'branch_position'>,
): RpMessageRow => ({
  ...row,
  parent_message_id: null,
  branch_position: null,
})

export const fetchRpMessages = async (sessionId: string, userId: string): Promise<RpMessage[]> => {
  if (!supabase) return []

  const client = supabase
  try {
    const data = await readAllPages((from, to, includeCount) => client
      .from('rp_messages')
      .select(RP_MESSAGE_SELECT_FIELDS, includeCount ? { count: 'exact' } : {})
      .eq('session_id', sessionId)
      .eq('user_id', userId)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, to), { key: row => row.id, pageSize: 200 })
    return data.map((row) => mapRpMessageRow(row as RpMessageRow))
  } catch (error) {
    if (!isMissingRpBranchingError(error)) throw error
  }

  const legacyData = await readAllPages((from, to, includeCount) => client
    .from('rp_messages')
    .select(RP_MESSAGE_SELECT_FIELDS_LEGACY, includeCount ? { count: 'exact' } : {})
    .eq('session_id', sessionId)
    .eq('user_id', userId)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .range(from, to), { key: row => row.id, pageSize: 200 })
  return legacyData.map((row) =>
    mapRpMessageRow(withLegacyRpMessageFields(
      row as Omit<RpMessageRow, 'parent_message_id' | 'branch_position'>,
    )))
}

export const fetchRpMessageCounts = async (
  userId: string,
  sessionIds: string[],
  signal?: AbortSignal,
): Promise<Record<string, number>> => {
  if (!supabase || sessionIds.length === 0) {
    return {}
  }

  const client = supabase
  const uniqueIds = [...new Set(sessionIds)]
  const counts = Object.fromEntries(uniqueIds.map(id => [id, 0])) as Record<string, number>
  // Keep each PostgREST URL bounded even when the room list itself is large.
  // Count in batches and retain no message body.
  for (let start = 0; start < uniqueIds.length; start += 80) {
    signal?.throwIfAborted()
    const ids = uniqueIds.slice(start, start + 80)
    const rows = await readAllPages((from, to, includeCount) => {
      let query = client.from('rp_messages')
        .select('id,session_id', includeCount ? { count: 'exact' } : {})
        .eq('user_id', userId)
        .in('session_id', ids)
        .order('id', { ascending: true })
        .range(from, to)
      if (signal) query = query.abortSignal(signal)
      return query
    }, { key: row => row.id })
    for (const row of rows) counts[row.session_id] = (counts[row.session_id] ?? 0) + 1
  }
  return counts
}

export type RpBranchMutationState = {
  currentMessageId: string | null
  rootMessageId: string | null
}

export type RpSiblingSwitchResult = {
  selectedMessageId: string
  tipMessageId: string
  siblingIndex: number
  siblingCount: number
}

export const createRpMessage = async (
  sessionId: string,
  userId: string,
  role: string,
  content: string,
  options?: {
    createdAt?: string
    meta?: Record<string, unknown>
    parentMessageId?: string | null
    useCurrentParent?: boolean
  },
): Promise<RpMessage> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')

  const { data: rpcData, error: rpcError } = await supabase.rpc('veyr_append_rp_message', {
    p_session_id: sessionId,
    p_role: role,
    p_content: content,
    p_meta: (options?.meta ?? {}) as NonNullable<Json>,
    p_created_at: options?.createdAt,
    p_parent_message_id: options?.parentMessageId ?? undefined,
    p_use_current_parent: options?.useCurrentParent ?? true,
  })
  const rpcRow = rpcData?.[0]
  if (!rpcError && rpcRow) return mapRpMessageRow(rpcRow as unknown as RpMessageRow)
  if (rpcError && !isMissingRpBranchingError(rpcError)) throw rpcError

  const now = options?.createdAt ?? new Date().toISOString()
  const { data, error } = await supabase
    .from('rp_messages')
    .insert({
      session_id: sessionId,
      user_id: userId,
      role,
      content,
      created_at: now,
      meta: (options?.meta ?? {}) as NonNullable<Json>,
    })
    .select(RP_MESSAGE_SELECT_FIELDS_LEGACY)
    .single()
  if (error || !data) throw error ?? new Error('发送 RP 消息失败')
  return mapRpMessageRow(withLegacyRpMessageFields(
    data as Omit<RpMessageRow, 'parent_message_id' | 'branch_position'>,
  ))
}

export const switchRpMessageSibling = async (
  messageId: string,
  direction: -1 | 1,
): Promise<RpSiblingSwitchResult> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  const { data, error } = await supabase.rpc('veyr_switch_rp_sibling', {
    p_message_id: messageId,
    p_direction: direction,
  })
  if (error) throw error
  const row = data?.[0]
  if (!row) throw new Error('RP 分支切换没有返回结果')
  return {
    selectedMessageId: row.selected_message_id,
    tipMessageId: row.tip_message_id,
    siblingIndex: row.sibling_index,
    siblingCount: row.sibling_count,
  }
}

export const setCurrentRpBranch = async (sessionId: string, tipMessageId: string): Promise<void> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  const { error } = await supabase.rpc('veyr_set_current_rp_branch', {
    p_session_id: sessionId,
    p_tip_message_id: tipMessageId,
  })
  if (error) throw error
}

export const deleteRpMessage = async (messageId: string): Promise<RpBranchMutationState> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  const { data, error } = await supabase.rpc('veyr_delete_rp_message', { p_message_id: messageId })
  if (!error) {
    const row = data?.[0]
    return {
      currentMessageId: row?.current_message_id ?? null,
      rootMessageId: row?.root_message_id ?? null,
    }
  }
  if (!isMissingRpBranchingError(error)) throw error

  const userId = await requireAuthenticatedUserId()
  const { error: legacyError } = await supabase
    .from('rp_messages')
    .delete()
    .eq('id', messageId)
    .eq('user_id', userId)
  if (legacyError) throw legacyError
  return { currentMessageId: null, rootMessageId: null }
}

export const fetchRpNpcCards = async (sessionId: string, userId: string): Promise<RpNpcCard[]> => {
  if (!supabase) {
    return []
  }
  const { data, error } = await supabase
    .from('rp_npc_cards')
    .select(RP_NPC_CARD_SELECT_FIELDS)
    .eq('session_id', sessionId)
    .eq('user_id', userId)
    .order('created_at', { ascending: true })
  if (error) {
    throw error
  }
  return (data ?? []).map((row) => mapRpNpcCardRow(row as RpNpcCardRow))
}

export const createRpNpcCard = async (
  payload: {
    sessionId: string
    userId: string
    displayName: string
    systemPrompt?: string
    modelConfig?: Record<string, unknown>
    apiConfig?: Record<string, unknown>
    enabled?: boolean
  },
): Promise<RpNpcCard> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const normalizedSystemPrompt = payload.systemPrompt ?? ''
  const normalizedModelConfig = payload.modelConfig ?? {}
  const normalizedApiConfig = payload.apiConfig ?? {}
  const now = new Date().toISOString()
  const { data, error } = await supabase
    .from('rp_npc_cards')
    .insert({
      session_id: payload.sessionId,
      user_id: payload.userId,
      display_name: payload.displayName,
      system_prompt: normalizedSystemPrompt,
      model_config: normalizedModelConfig as NonNullable<Json>,
      api_config: normalizedApiConfig as NonNullable<Json>,
      enabled: payload.enabled ?? false,
      created_at: now,
      updated_at: now,
    })
    .select(RP_NPC_CARD_SELECT_FIELDS)
    .single()
  if (error || !data) {
    throw error ?? new Error('创建 NPC 角色卡失败')
  }
  return mapRpNpcCardRow(data as RpNpcCardRow)
}

export const updateRpNpcCard = async (
  npcCardId: string,
  updates: {
    displayName?: string
    systemPrompt?: string
    modelConfig?: Record<string, unknown>
    apiConfig?: Record<string, unknown>
    enabled?: boolean
  },
): Promise<RpNpcCard> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const nextUpdates: {
    updated_at: string
    display_name?: string
    system_prompt?: string
    model_config?: NonNullable<Json>
    api_config?: NonNullable<Json>
    enabled?: boolean
  } = {
    updated_at: new Date().toISOString(),
  }
  if (typeof updates.displayName !== 'undefined') {
    nextUpdates.display_name = updates.displayName
  }
  if (typeof updates.systemPrompt !== 'undefined') {
    nextUpdates.system_prompt = updates.systemPrompt ?? ''
  }
  if (typeof updates.modelConfig !== 'undefined') {
    nextUpdates.model_config = (updates.modelConfig ?? {}) as NonNullable<Json>
  }
  if (typeof updates.apiConfig !== 'undefined') {
    nextUpdates.api_config = (updates.apiConfig ?? {}) as NonNullable<Json>
  }
  if (typeof updates.enabled !== 'undefined') {
    nextUpdates.enabled = updates.enabled
  }

  const { data, error } = await supabase
    .from('rp_npc_cards')
    .update(nextUpdates)
    .eq('id', npcCardId)
    .eq('user_id', userId)
    .select(RP_NPC_CARD_SELECT_FIELDS)
    .single()

  if (error || !data) {
    throw error ?? new Error('更新 NPC 角色卡失败')
  }
  return mapRpNpcCardRow(data as RpNpcCardRow)
}

export const deleteRpNpcCard = async (npcCardId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { error } = await supabase
    .from('rp_npc_cards')
    .delete()
    .eq('id', npcCardId)
    .eq('user_id', userId)
  if (error) {
    throw error
  }
}

export const renameRemoteSession = async (
  sessionId: string,
  title: string,
): Promise<ChatSession> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { data, error } = await supabase
    .from('sessions')
    .update({ title })
    .eq('id', sessionId)
    .select('id,user_id,title,created_at,updated_at,override_model,override_reasoning,is_archived,archived_at,import_source,external_conversation_id,current_message_id,root_message_id,skill_prompt_names,optional_skill_prompt_names,conversation_profile_key,cross_thread_handoff_enabled')
    .single()
  if (error || !data) {
    throw error ?? new Error('更新会话失败')
  }
  return mapSessionRow(data as SessionRow)
}

export const updateRemoteSessionOverride = async (
  sessionId: string,
  overrideModel: string | null,
): Promise<ChatSession> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { data, error } = await supabase
    .from('sessions')
    .update({ override_model: overrideModel })
    .eq('id', sessionId)
    .select('id,user_id,title,created_at,updated_at,override_model,override_reasoning,is_archived,archived_at,import_source,external_conversation_id,current_message_id,root_message_id,skill_prompt_names,optional_skill_prompt_names,conversation_profile_key,cross_thread_handoff_enabled')
    .single()
  if (error || !data) {
    throw error ?? new Error('更新会话模型失败')
  }
  return mapSessionRow(data as SessionRow)
}

export const updateRemoteSessionReasoningOverride = async (
  sessionId: string,
  overrideReasoning: boolean | null,
): Promise<ChatSession> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { data, error } = await supabase
    .from('sessions')
    .update({ override_reasoning: overrideReasoning })
    .eq('id', sessionId)
    .select('id,user_id,title,created_at,updated_at,override_model,override_reasoning,is_archived,archived_at,import_source,external_conversation_id,current_message_id,root_message_id,skill_prompt_names,optional_skill_prompt_names,conversation_profile_key,cross_thread_handoff_enabled')
    .single()
  if (error || !data) {
    throw error ?? new Error('更新会话思考链失败')
  }
  return mapSessionRow(data as SessionRow)
}


export const updateRemoteSessionConversationProfile = async (
  sessionId: string,
  conversationProfileKey: string | null,
): Promise<ChatSession> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const normalized = conversationProfileKey?.trim() || null
  const { data, error } = await supabase
    .from('sessions')
    .update({ conversation_profile_key: normalized })
    .eq('id', sessionId)
    .eq('user_id', userId)
    .select('id,user_id,title,created_at,updated_at,override_model,override_reasoning,is_archived,archived_at,import_source,external_conversation_id,current_message_id,root_message_id,skill_prompt_names,optional_skill_prompt_names,conversation_profile_key,cross_thread_handoff_enabled')
    .single()
  if (error || !data) {
    throw error ?? new Error('更新会话提示词套装失败')
  }
  return mapSessionRow(data as SessionRow)
}

export const updateRemoteSessionHandoffEnabled = async (
  sessionId: string,
  enabled: boolean,
): Promise<ChatSession> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('sessions')
    .update({ cross_thread_handoff_enabled: enabled })
    .eq('id', sessionId)
    .eq('user_id', userId)
    .select('id,user_id,title,created_at,updated_at,override_model,override_reasoning,is_archived,archived_at,import_source,external_conversation_id,current_message_id,root_message_id,skill_prompt_names,optional_skill_prompt_names,conversation_profile_key,cross_thread_handoff_enabled')
    .single()
  if (error || !data) throw error ?? new Error('更新跨线程连续性失败')
  return mapSessionRow(data as SessionRow)
}

export const updateRemoteSessionArchiveState = async (
  sessionId: string,
  isArchived: boolean,
): Promise<ChatSession> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const updates = isArchived
    ? { is_archived: true, archived_at: new Date().toISOString() }
    : { is_archived: false, archived_at: null }
  const { data, error } = await supabase
    .from('sessions')
    .update(updates)
    .eq('id', sessionId)
    .eq('user_id', userId)
    .select('id,user_id,title,created_at,updated_at,override_model,override_reasoning,is_archived,archived_at,import_source,external_conversation_id,current_message_id,root_message_id,skill_prompt_names,optional_skill_prompt_names,conversation_profile_key,cross_thread_handoff_enabled')
    .single()
  if (error || !data) {
    throw error ?? new Error('更新会话抽屉状态失败')
  }
  return mapSessionRow(data as SessionRow)
}

export const deleteRemoteSession = async (sessionId: string) => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { error: messagesError } = await supabase
    .from('messages')
    .delete()
    .eq('session_id', sessionId)
  if (messagesError) {
    throw messagesError
  }
  const { error: sessionError } = await supabase
    .from('sessions')
    .delete()
    .eq('id', sessionId)
  if (sessionError) {
    throw sessionError
  }
}

export const addRemoteMessage = async (
  sessionId: string,
  userId: string,
  role: ChatMessage['role'],
  content: string,
  clientId: string,
  clientCreatedAt: string,
  meta?: ChatMessage['meta'],
  options?: {
    parentMessageId?: string | null
    useCurrentParent?: boolean
  },
): Promise<{ message: ChatMessage; updatedAt: string }> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { data: authData } = await supabase.auth.getUser()
  if (!authData.user || authData.user.id !== userId) {
    throw new Error('登录用户与消息用户不一致')
  }
  // Generated database types can lag additive chat RPC migrations during staged releases.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).rpc('veyr_append_chat_message', {
    p_session_id: sessionId,
    p_role: role,
    p_content: content,
    p_client_id: clientId,
    p_client_created_at: clientCreatedAt,
    p_meta: meta ?? {},
    p_parent_message_id: options?.parentMessageId ?? null,
    p_use_current_parent: options?.useCurrentParent ?? options?.parentMessageId === undefined,
  })
  if (error) {
    throw error
  }
  const row = Array.isArray(data) ? data[0] : data
  if (!row) {
    throw new Error('发送消息失败')
  }
  const message = mapMessageRow(row as MessageRow)
  return { message, updatedAt: String(row.updated_at ?? message.createdAt) }
}

export const updateRemoteMessageMeta = async (
  messageId: string,
  meta: ChatMessage['meta'],
): Promise<ChatMessage> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { data: authData } = await supabase.auth.getUser()
  const ownerId = authData.user?.id
  if (!ownerId) {
    throw new Error('请先登录')
  }
  // Generated database types may lag additive message metadata fields.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from('messages')
    .update({ meta: meta ?? {} })
    .eq('id', messageId)
    .eq('user_id', ownerId)
    .select('id,session_id,user_id,role,content,created_at,client_id,client_created_at,meta,parent_message_id,branch_position,import_source,external_message_id')
    .single()
  if (error) throw error
  if (!data) throw new Error('消息不存在或无权更新')
  return mapMessageRow(data as MessageRow)
}

export const updateRemoteMessageContent = async (
  messageId: string,
  content: string,
): Promise<ChatMessage> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  if (!content.trim()) {
    throw new Error('消息内容不能为空')
  }
  const { data: authData } = await supabase.auth.getUser()
  const ownerId = authData.user?.id
  if (!ownerId) {
    throw new Error('请先登录')
  }
  // Generated database types can lag additive message-tree columns during staged releases.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from('messages')
    .update({ content })
    .eq('id', messageId)
    .eq('user_id', ownerId)
    .select('id,session_id,user_id,role,content,created_at,client_id,client_created_at,meta,parent_message_id,branch_position,import_source,external_message_id')
    .single()
  if (error) {
    throw error
  }
  if (!data) {
    throw new Error('消息不存在或无权编辑')
  }
  return mapMessageRow(data as MessageRow)
}

export type RemoteBranchPage = {
  messages: ChatMessage[]
  hasMore: boolean
  olderTipMessageId: string | null
}

export const fetchRemoteBranchSegment = async (
  sessionId: string,
  tipMessageId: string,
  limit = 100,
): Promise<RemoteBranchPage> => {
  if (!supabase) {
    return { messages: [], hasMore: false, olderTipMessageId: null }
  }
  const boundedLimit = Math.min(Math.max(limit, 1), 200)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).rpc('veyr_chat_branch_segment', {
    p_session_id: sessionId,
    p_tip_message_id: tipMessageId,
    p_limit: boundedLimit,
  })
  if (error) throw error
  const rows = (data ?? []) as MessageRow[]
  const messages = rows.map(mapMessageRow)
  const olderTipMessageId = messages[0]?.parentMessageId ?? null
  return { messages, hasMore: Boolean(olderTipMessageId), olderTipMessageId }
}

export type ChatBranchSibling = {
  id: string
  sessionId: string
  role: ChatMessage['role']
  content: string
  createdAt: string
  parentMessageId: string | null
  branchPosition: number | null
  isCurrent: boolean
}

export const fetchRemoteBranchSiblings = async (messageId: string): Promise<ChatBranchSibling[]> => {
  if (!supabase) return []
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).rpc('veyr_chat_branch_siblings', { p_message_id: messageId })
  if (error) throw error
  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    id: String(row.id),
    sessionId: String(row.session_id),
    role: row.role === 'assistant' ? 'assistant' : 'user',
    content: String(row.content ?? ''),
    createdAt: String(row.created_at),
    parentMessageId: row.parent_message_id ? String(row.parent_message_id) : null,
    branchPosition: typeof row.branch_position === 'number' ? row.branch_position : null,
    isCurrent: Boolean(row.is_current),
  }))
}

export const setRemoteCurrentBranch = async (sessionId: string, tipMessageId: string): Promise<void> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).rpc('veyr_set_current_chat_branch', {
    p_session_id: sessionId,
    p_tip_message_id: tipMessageId,
  })
  if (error) throw error
  if (!data) throw new Error('切换分支失败')
}

export type RemoteBranchSwitchResult = {
  sessionId: string
  selectedMessageId: string
  tipMessageId: string
  siblingIndex: number
  siblingCount: number
}

export const switchRemoteChatSibling = async (
  messageId: string,
  direction: -1 | 1,
): Promise<RemoteBranchSwitchResult> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).rpc('veyr_switch_chat_sibling', {
    p_message_id: messageId,
    p_direction: direction,
  })
  if (error) throw error
  const row = Array.isArray(data) ? data[0] : data
  if (!row) throw new Error('切换分支失败')
  return {
    sessionId: String(row.session_id),
    selectedMessageId: String(row.selected_message_id),
    tipMessageId: String(row.tip_message_id),
    siblingIndex: Number(row.sibling_index ?? 1),
    siblingCount: Number(row.sibling_count ?? 1),
  }
}

export const deleteRemoteMessage = async (messageId: string): Promise<{
  sessionId: string
  currentMessageId: string | null
  rootMessageId: string | null
}> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).rpc('veyr_delete_chat_message', { p_message_id: messageId })
  if (error) throw error
  const row = Array.isArray(data) ? data[0] : data
  if (!row) throw new Error('删除消息失败')
  return {
    sessionId: String(row.session_id),
    currentMessageId: row.current_message_id ? String(row.current_message_id) : null,
    rootMessageId: row.root_message_id ? String(row.root_message_id) : null,
  }
}


export type ChatBranchDeletePreview = {
  sessionId: string
  deleteCount: number
  siblingCount: number
  currentInsideBranch: boolean
}

export const previewRemoteChatBranchDelete = async (
  messageId: string,
): Promise<ChatBranchDeletePreview> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  // Additive RPC may land before generated database.types is refreshed.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).rpc('veyr_preview_chat_branch_delete', {
    p_message_id: messageId,
  })
  if (error) throw error
  const row = Array.isArray(data) ? data[0] : data
  if (!row) throw new Error('无法计算分支删除范围')
  return {
    sessionId: String(row.session_id),
    deleteCount: Number(row.delete_count ?? 0),
    siblingCount: Number(row.sibling_count ?? 0),
    currentInsideBranch: row.current_inside_branch === true,
  }
}

export const deleteRemoteChatBranch = async (messageId: string): Promise<{
  sessionId: string
  currentMessageId: string | null
  rootMessageId: string | null
  deletedCount: number
}> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  // Additive RPC may land before generated database.types is refreshed.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).rpc('veyr_delete_chat_branch', {
    p_message_id: messageId,
  })
  if (error) throw error
  const row = Array.isArray(data) ? data[0] : data
  if (!row) throw new Error('删除分支失败')
  return {
    sessionId: String(row.session_id),
    currentMessageId: row.current_message_id ? String(row.current_message_id) : null,
    rootMessageId: row.root_message_id ? String(row.root_message_id) : null,
    deletedCount: Number(row.deleted_count ?? 0),
  }
}


export const fetchSnackPosts = async (): Promise<SnackPost[]> => {
  if (!supabase) {
    return []
  }
  // exercise_mode / assist_type are additive fields; keep one compatibility boundary
  // until production migration is applied and database.types.ts is regenerated.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from('snack_posts')
    .select('id,user_id,content,exercise_mode,assist_type,created_at,updated_at,is_deleted')
    .eq('is_deleted', false)
    .order('created_at', { ascending: false })
  if (error) {
    throw error
  }
  return (data ?? []).map((row: SnackPostRow) => mapSnackPostRow(row))
}


export const fetchDeletedSnackPosts = async (): Promise<SnackPost[]> => {
  if (!supabase) {
    return []
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from('snack_posts')
    .select('id,user_id,content,exercise_mode,assist_type,created_at,updated_at,is_deleted')
    .eq('is_deleted', true)
    .order('updated_at', { ascending: false })

  if (error) {
    throw error
  }
  return (data ?? []).map((row: SnackPostRow) => mapSnackPostRow(row))
}

export const createSnackPost = async (
  content: string,
  options?: {
    exerciseMode?: SnackPost['exerciseMode']
    assistType?: SnackPost['assistType']
  },
): Promise<SnackPost> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from('snack_posts')
    .insert({
      content,
      exercise_mode: options?.exerciseMode ?? 'free_write',
      assist_type: options?.assistType ?? 'auto',
    })
    .select('id,user_id,content,exercise_mode,assist_type,created_at,updated_at,is_deleted')
    .single()

  if (error || !data) {
    throw error ?? new Error('保存语言练习失败')
  }
  return mapSnackPostRow(data as SnackPostRow)
}


export const restoreSnackPost = async (postId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { error } = await supabase.rpc('restore_snack_post', { p_post_id: postId })

  if (error) {
    throw error
  }
}

export const softDeleteSnackPost = async (postId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { error } = await supabase.rpc('soft_delete_snack_post', { p_post_id: postId })

  if (error) {
    throw error
  }
}

export const fetchSnackReplies = async (postIds: string[]): Promise<SnackReply[]> => {
  if (!supabase || postIds.length === 0) {
    return []
  }
  const { data, error } = await supabase
    .from('snack_replies')
    .select('id,user_id,post_id,role,content,meta,created_at,is_deleted')
    .in('post_id', postIds)
    .in('role', ['user', 'assistant'])
    .eq('is_deleted', false)
    .order('created_at', { ascending: true })
  if (error) {
    throw error
  }
  return (data ?? []).map((row) => mapSnackReplyRow(row as SnackReplyRow))
}

export const fetchSnackRepliesByPost = async (postId: string): Promise<SnackReply[]> => {
  if (!supabase) {
    return []
  }
  const { data, error } = await supabase
    .from('snack_replies')
    .select('id,user_id,post_id,role,content,meta,created_at,is_deleted')
    .eq('post_id', postId)
    .eq('is_deleted', false)
    .order('created_at', { ascending: true })

  if (error) {
    throw error
  }
  return (data ?? []).map((row) => mapSnackReplyRow(row as SnackReplyRow))
}

export const createSnackReply = async (
  postId: string,
  role: SnackReply['role'],
  content: string,
  meta: SnackReply['meta'],
): Promise<SnackReply> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { data, error } = await supabase
    .from('snack_replies')
    .insert({ post_id: postId, role, content, meta: meta ?? {} })
    .select('id,user_id,post_id,role,content,meta,created_at,is_deleted')
    .single()
  if (error || !data) {
    throw error ?? new Error('保存零食回复失败')
  }
  const reply = mapSnackReplyRow(data as SnackReplyRow)
  return reply
}

export const softDeleteSnackReply = async (replyId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { error } = await supabase.rpc('soft_delete_snack_reply', { p_reply_id: replyId })

  if (error) {
    throw error
  }
}

export const fetchDeletedSnackReplies = async (): Promise<SnackReply[]> => {
  if (!supabase) {
    return []
  }
  const { data, error } = await supabase
    .from('snack_replies')
    .select('id,user_id,post_id,role,content,meta,created_at,is_deleted')
    .eq('is_deleted', true)
    .order('created_at', { ascending: false })

  if (error) {
    throw error
  }
  return (data ?? []).map((row) => mapSnackReplyRow(row as SnackReplyRow))
}

export const restoreSnackReply = async (replyId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { error } = await supabase
    .from('snack_replies')
    .update({ is_deleted: false })
    .eq('id', replyId)

  if (error) {
    throw error
  }
}

export const permanentlyDeleteSnackPost = async (postId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { error: repliesError } = await supabase.from('snack_replies').delete().eq('post_id', postId)
  if (repliesError) {
    throw repliesError
  }

  const { error: postError } = await supabase
    .from('snack_posts')
    .delete()
    .eq('id', postId)
    .eq('is_deleted', true)

  if (postError) {
    throw postError
  }
}

export const permanentlyDeleteSnackReply = async (replyId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { error } = await supabase
    .from('snack_replies')
    .delete()
    .eq('id', replyId)
    .eq('is_deleted', true)

  if (error) {
    throw error
  }
}


export const fetchSyzygyPosts = async (): Promise<SyzygyPost[]> => {
  if (!supabase) {
    return []
  }
  const { data, error } = await supabase
    .from('syzygy_posts')
    .select('id,user_id,content,model_id,created_at,updated_at,is_deleted')
    .eq('is_deleted', false)
    .order('created_at', { ascending: false })
  if (error) {
    throw error
  }
  return (data ?? []).map((row) => mapSyzygyPostRow(row as SyzygyPostRow))
}

export const fetchDeletedSyzygyPosts = async (): Promise<SyzygyPost[]> => {
  if (!supabase) {
    return []
  }
  const { data, error } = await supabase
    .from('syzygy_posts')
    .select('id,user_id,content,model_id,created_at,updated_at,is_deleted')
    .eq('is_deleted', true)
    .order('updated_at', { ascending: false })

  if (error) {
    throw error
  }
  return (data ?? []).map((row) => mapSyzygyPostRow(row as SyzygyPostRow))
}

export const createSyzygyPost = async (
  content: string,
  selectedModelId: string | null = null,
): Promise<SyzygyPost> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('syzygy_posts')
    .insert({ user_id: userId, content, model_id: selectedModelId ?? null })
    .select('id,user_id,content,model_id,created_at,updated_at,is_deleted')
    .single()

  if (error || !data) {
    throw error ?? new Error('发布观察日志失败')
  }
  const post = mapSyzygyPostRow(data as SyzygyPostRow)
  return post
}

export const restoreSyzygyPost = async (postId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { error } = await supabase
    .from('syzygy_posts')
    .update({ is_deleted: false, deleted_at: null })
    .eq('id', postId)

  if (error) {
    throw error
  }
}

export const softDeleteSyzygyPost = async (postId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { error } = await supabase
    .from('syzygy_posts')
    .update({ is_deleted: true, deleted_at: new Date().toISOString() })
    .eq('id', postId)

  if (error) {
    throw error
  }
}

export const fetchSyzygyReplies = async (postIds: string[]): Promise<SyzygyReply[]> => {
  if (!supabase || postIds.length === 0) {
    return []
  }
  const { data, error } = await supabase
    .from('syzygy_replies')
    .select('id,user_id,post_id,author_role,content,model_id,created_at,is_deleted')
    .in('post_id', postIds)
    .in('author_role', ['user', 'ai'])
    .eq('is_deleted', false)
    .order('created_at', { ascending: true })
  if (error) {
    throw error
  }
  return (data ?? []).map((row) => mapSyzygyReplyRow(row as SyzygyReplyRow))
}

export const fetchSyzygyRepliesByPost = async (postId: string): Promise<SyzygyReply[]> => {
  if (!supabase) {
    return []
  }
  const { data, error } = await supabase
    .from('syzygy_replies')
    .select('id,user_id,post_id,author_role,content,model_id,created_at,is_deleted')
    .eq('post_id', postId)
    .eq('is_deleted', false)
    .order('created_at', { ascending: true })

  if (error) {
    throw error
  }
  return (data ?? []).map((row) => mapSyzygyReplyRow(row as SyzygyReplyRow))
}

export const createSyzygyReply = async (
  postId: string,
  authorRole: SyzygyReply['authorRole'],
  content: string,
  selectedModelId: string | null = null,
): Promise<SyzygyReply> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('syzygy_replies')
    .insert({
      user_id: userId,
      post_id: postId,
      author_role: authorRole,
      content,
      model_id: selectedModelId ?? null,
    })
    .select('id,user_id,post_id,author_role,content,model_id,created_at,is_deleted')
    .single()
  if (error || !data) {
    throw error ?? new Error('保存观察日志回复失败')
  }
  const reply = mapSyzygyReplyRow(data as SyzygyReplyRow)
  return reply
}

export const softDeleteSyzygyReply = async (replyId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { error } = await supabase
    .from('syzygy_replies')
    .update({ is_deleted: true, deleted_at: new Date().toISOString() })
    .eq('id', replyId)

  if (error) {
    throw error
  }
}

export const fetchDeletedSyzygyReplies = async (): Promise<SyzygyReply[]> => {
  if (!supabase) {
    return []
  }
  const { data, error } = await supabase
    .from('syzygy_replies')
    .select('id,user_id,post_id,author_role,content,model_id,created_at,is_deleted')
    .eq('is_deleted', true)
    .order('created_at', { ascending: false })

  if (error) {
    throw error
  }
  return (data ?? []).map((row) => mapSyzygyReplyRow(row as SyzygyReplyRow))
}

export const restoreSyzygyReply = async (replyId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { error } = await supabase
    .from('syzygy_replies')
    .update({ is_deleted: false, deleted_at: null })
    .eq('id', replyId)

  if (error) {
    throw error
  }
}

export const permanentlyDeleteSyzygyPost = async (postId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { error: repliesError } = await supabase.from('syzygy_replies').delete().eq('post_id', postId)
  if (repliesError) {
    throw repliesError
  }

  const { error: postError } = await supabase
    .from('syzygy_posts')
    .delete()
    .eq('id', postId)
    .eq('is_deleted', true)

  if (postError) {
    throw postError
  }
}

export const permanentlyDeleteSyzygyReply = async (replyId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { error } = await supabase
    .from('syzygy_replies')
    .delete()
    .eq('id', replyId)
    .eq('is_deleted', true)

  if (error) {
    throw error
  }
}

const resolveForumAuthorPayload = async (
  userId: string,
  authorType: ForumAuthorType,
  authorSlot?: number | null,
  preferredAuthorName?: string,
): Promise<{ authorSlot: number | null; authorName: string }> => {
  if (authorType === 'user') {
    return { authorSlot: null, authorName: FORUM_USER_AUTHOR_NAME }
  }

  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }

  const normalizedSlot = authorSlot ?? 1
  const preferredName = preferredAuthorName?.trim()
  if (preferredName) {
    return {
      authorSlot: normalizedSlot,
      authorName: preferredName,
    }
  }

  const { data, error } = await supabase
    .from('forum_ai_profiles')
    .select('name')
    .eq('user_id', userId)
    .eq('slot_index', normalizedSlot)
    .maybeSingle()

  if (error) {
    throw error
  }

  const profileName = data?.name?.trim()
  return {
    authorSlot: normalizedSlot,
    authorName: profileName || `AI Slot ${normalizedSlot}`,
  }
}

const resolveReplyTargetAuthorName = async (userId: string, threadId: string, replyId?: string | null) => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }

  if (replyId) {
    const { data, error } = await supabase
      .from('forum_replies')
      .select('author_name')
      .eq('id', replyId)
      .eq('thread_id', threadId)
      .eq('user_id', userId)
      .maybeSingle()

    if (error) {
      throw error
    }

    const targetName = data?.author_name?.trim()
    if (targetName) {
      return targetName
    }
  }

  const { data: threadData, error: threadError } = await supabase
    .from('forum_threads')
    .select('author_name')
    .eq('id', threadId)
    .eq('user_id', userId)
    .maybeSingle()

  if (threadError) {
    throw threadError
  }

  const threadAuthorName = threadData?.author_name?.trim()
  return threadAuthorName || FORUM_USER_AUTHOR_NAME
}

export const fetchForumThreads = async (): Promise<ForumThread[]> => {
  if (!supabase) {
    return []
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('forum_threads')
    .select('id,user_id,title,body,author_type,author_slot,author_name,created_at,updated_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })

  if (error) {
    throw error
  }
  return (data ?? []).map((row) => mapForumThreadRow(row as ForumThreadRow))
}

export const fetchForumThreadById = async (threadId: string): Promise<ForumThread | null> => {
  if (!supabase) {
    return null
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('forum_threads')
    .select('id,user_id,title,body,author_type,author_slot,author_name,created_at,updated_at')
    .eq('id', threadId)
    .eq('user_id', userId)
    .maybeSingle()

  if (error) {
    throw error
  }
  return data ? mapForumThreadRow(data as ForumThreadRow) : null
}

export const fetchForumReplyCountMap = async (threadIds: string[]): Promise<Record<string, number>> => {
  if (!supabase || threadIds.length === 0) {
    return {}
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('forum_replies')
    .select('thread_id')
    .eq('user_id', userId)
    .in('thread_id', threadIds)

  if (error) {
    throw error
  }

  return (data ?? []).reduce<Record<string, number>>((acc, row) => {
    const threadId = String((row as { thread_id: string }).thread_id)
    acc[threadId] = (acc[threadId] ?? 0) + 1
    return acc
  }, {})
}

export const createForumThread = async (params: {
  title: string
  content: string
  authorType: ForumAuthorType
  authorSlot?: number | null
  authorName?: string
}): Promise<ForumThread> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const now = new Date().toISOString()
  const authorPayload = await resolveForumAuthorPayload(userId, params.authorType, params.authorSlot, params.authorName)
  const { data, error } = await supabase
    .from('forum_threads')
    .insert({
      user_id: userId,
      title: params.title,
      body: params.content,
      author_type: params.authorType,
      author_slot: authorPayload.authorSlot,
      author_name: authorPayload.authorName,
      created_at: now,
      updated_at: now,
    })
    .select('id,user_id,title,body,author_type,author_slot,author_name,created_at,updated_at')
    .single()

  if (error || !data) {
    throw error ?? new Error('创建论坛主题失败')
  }
  const thread = mapForumThreadRow(data as ForumThreadRow)
  return thread
}

export const fetchForumRepliesByThread = async (threadId: string): Promise<ForumReply[]> => {
  if (!supabase) {
    return []
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('forum_replies')
    .select('id,thread_id,user_id,body,author_type,author_slot,author_name,parent_id,reply_to_reply_id,reply_to_author_name,created_at')
    .eq('thread_id', threadId)
    .eq('user_id', userId)
    .order('created_at', { ascending: true })

  if (error) {
    throw error
  }
  return (data ?? []).map((row) => mapForumReplyRow(row as ForumReplyRow))
}

export const fetchForumReplyTreeByThread = async (threadId: string): Promise<ForumReply[]> => {
  if (!supabase) {
    return []
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase.rpc('get_forum_thread_replies_tree', { p_thread_id: threadId })

  if (error) {
    throw error
  }

  const rows = (data ?? []) as ForumReplyRow[]
  return rows.filter((row) => row.user_id === userId).map((row) => mapForumReplyRow(row))
}

export const createForumReply = async (params: {
  threadId: string
  content: string
  authorType: ForumAuthorType
  authorSlot?: number | null
  parentId?: string | null
  replyToType?: 'thread' | 'reply' | null
  replyToReplyId?: string | null
}): Promise<ForumReply> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const normalizedParentId = params.replyToType === 'thread'
    ? null
    : params.parentId ?? params.replyToReplyId ?? null
  const authorPayload = await resolveForumAuthorPayload(userId, params.authorType, params.authorSlot)
  const replyToAuthorName = await resolveReplyTargetAuthorName(userId, params.threadId, normalizedParentId)
  const { data, error } = await supabase
    .from('forum_replies')
    .insert({
      thread_id: params.threadId,
      user_id: userId,
      body: params.content,
      author_type: params.authorType,
      author_slot: authorPayload.authorSlot,
      author_name: authorPayload.authorName,
      parent_id: normalizedParentId,
      reply_to_reply_id: normalizedParentId,
      reply_to_author_name: replyToAuthorName,
    })
    .select('id,thread_id,user_id,body,author_type,author_slot,author_name,parent_id,reply_to_reply_id,reply_to_author_name,created_at')
    .single()

  if (error || !data) {
    throw error ?? new Error('创建论坛回复失败')
  }
  const reply = mapForumReplyRow(data as ForumReplyRow)
  return reply
}

export const deleteForumThread = async (threadId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { error } = await supabase.from('forum_threads').delete().eq('id', threadId).eq('user_id', userId)

  if (error) {
    throw error
  }
}

export const deleteForumReply = async (replyId: string, threadId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { error } = await supabase
    .from('forum_replies')
    .delete()
    .eq('id', replyId)
    .eq('thread_id', threadId)
    .eq('user_id', userId)

  if (error) {
    throw error
  }
}

export const fetchForumAiProfiles = async (): Promise<ForumAiProfile[]> => {
  if (!supabase) {
    return []
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('forum_ai_profiles')
    .select('id,user_id,slot_index,enabled,name,system_prompt,model,temperature,top_p,api_base_url,context_token_limit,created_at,updated_at')
    .eq('user_id', userId)
    .in('slot_index', [1, 2, 3])
    .order('slot_index', { ascending: true })

  if (error) {
    throw error
  }
  return (data ?? []).map((row) => mapForumAiProfileRow(row as ForumAiProfileRow))
}

export const upsertForumAiProfile = async (
  slotIndex: number,
  payload: {
    enabled: boolean
    displayName: string
    systemPrompt: string
    model: string
    temperature: number
    topP: number
    contextTokenLimit: number
    apiBaseUrl: string
  },
): Promise<ForumAiProfile> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const now = new Date().toISOString()
  const { data, error } = await supabase
    .from('forum_ai_profiles')
    .upsert(
      {
        user_id: userId,
        slot_index: slotIndex,
        enabled: payload.enabled,
        name: payload.displayName,
        system_prompt: payload.systemPrompt,
        model: payload.model,
        temperature: payload.temperature,
        top_p: payload.topP,
        context_token_limit: normalizeForumContextTokenLimit(payload.contextTokenLimit),
        api_base_url: payload.apiBaseUrl,
        updated_at: now,
      },
      { onConflict: 'user_id,slot_index' },
    )
    .select('id,user_id,slot_index,enabled,name,system_prompt,model,temperature,top_p,api_base_url,context_token_limit,created_at,updated_at')
    .single()

  if (error || !data) {
    throw error ?? new Error('保存论坛 AI 档案失败')
  }

  return mapForumAiProfileRow(data as ForumAiProfileRow)
}

export const fetchAllMemoryEntries = async (): Promise<MemoryEntry[]> => {
  if (!supabase) {
    return []
  }
  const userId = await requireAuthenticatedUserId()
  const client = supabase
  const data = await readAllPages((from, to, includeCount) => client
    .from('memory_entries')
    .select('id,user_id,content,source,status,created_at,updated_at,is_deleted', includeCount ? { count: 'exact' } : {})
    .eq('user_id', userId)
    .eq('is_deleted', false)
    .is('valid_until', null)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .range(from, to), { key: row => String(row.id) })
  return (data ?? []).map((row) => mapMemoryEntryRow(row as MemoryEntryRow))
}

export const listMemories = async (status: MemoryStatus): Promise<MemoryEntry[]> => {
  if (!supabase) {
    return []
  }
  const userId = await requireAuthenticatedUserId()
  const client = supabase
  const data = await readAllPages((from, to, includeCount) => client
    .from('memory_entries')
    .select('id,user_id,content,source,status,created_at,updated_at,is_deleted', includeCount ? { count: 'exact' } : {})
    .eq('user_id', userId)
    .eq('status', status)
    .eq('is_deleted', false)
    .is('valid_until', null)
    .order('created_at', { ascending: false })
    .order('id', { ascending: true })
    .range(from, to), { key: row => String(row.id) })
  return (data ?? []).map((row) => mapMemoryEntryRow(row as MemoryEntryRow))
}

export const fetchPendingMemoryCount = async (userId: string): Promise<number> => {
  if (!supabase) {
    return 0
  }
  const { count, error } = await supabase
    .from('memory_entries')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('status', 'pending')
    .eq('is_deleted', false)
    .is('valid_until', null)
  if (error) {
    throw error
  }
  return count ?? 0
}

const finalizeConfirmedMemorySupersessionBestEffort = async (replacementId: string) => {
  if (!supabase) return
  try {
    const { data: targets, error: targetError } = await supabase
      .from('memory_entries')
      .select('id')
      .eq('superseded_by', replacementId)
      .eq('is_deleted', false)
      .is('valid_until', null)
    if (targetError) throw targetError
    const targetIds = (targets ?? []).map((row) => row.id).filter(Boolean)
    if (targetIds.length === 0) return

    const now = new Date().toISOString()
    const { error } = await supabase
      .from('memory_entries')
      .update({
        valid_until: now,
        updated_at: now,
      })
      .in('id', targetIds)
      .eq('is_deleted', false)
      .is('valid_until', null)
    if (error) throw error

    const { error: assignmentError } = await supabase
      .from('veyr_memory_group_assignments')
      .delete()
      .in('memory_id', targetIds)
    if (assignmentError) {
      console.warn('[memory] superseded Memory stayed in group sidecar; retrieval remains correct', assignmentError)
    }
  } catch (error) {
    console.warn('[memory] failed to finalize confirmed correction lineage', {
      replacementId,
      error: error instanceof Error ? error.message : String(error),
    })
  }
}

const clearPendingReplacementLineageBestEffort = async (replacementId: string) => {
  if (!supabase) return
  try {
    const { error } = await supabase
      .from('memory_entries')
      .update({ superseded_by: null, updated_at: new Date().toISOString() })
      .eq('superseded_by', replacementId)
      .is('valid_until', null)
    if (error) throw error
  } catch (error) {
    console.warn('[memory] failed to clear discarded correction lineage', {
      replacementId,
      error: error instanceof Error ? error.message : String(error),
    })
  }
}

const clearAutomaticMemoryGroupAssignmentBestEffort = async (memoryId: string) => {
  if (!supabase) return
  try {
    const { error } = await supabase
      .from('veyr_memory_group_assignments')
      .delete()
      .eq('memory_id', memoryId)
      .eq('assignment_source', 'auto')
    if (error) throw error
  } catch (error) {
    console.warn('[memory] failed to clear stale automatic group assignment after content change', {
      memoryId,
      error: error instanceof Error ? error.message : String(error),
    })
  }
}

const scheduleConfirmedMemoryEmbeddingBestEffort = async (entry: MemoryEntry) => {
  if (entry.status !== 'confirmed') return
  try {
    const { scheduleMemoryEmbeddingIfActive } = await import('./embeddingIndex')
    await scheduleMemoryEmbeddingIfActive(entry.id)
  } catch (error) {
    console.warn('[memory] failed to queue automatic embedding; text retrieval remains available', {
      memoryId: entry.id,
      error: error instanceof Error ? error.message : String(error),
    })
  }
}

export const createMemory = async (content: string, status: 'confirmed' | 'pending' = 'confirmed'): Promise<MemoryEntry> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const now = new Date().toISOString()
  const { data, error } = await supabase
    .from('memory_entries')
    .insert({
      user_id: userId,
      content,
      source: 'user_created',
      status,
      created_at: now,
      updated_at: now,
      is_deleted: false,
    })
    .select('id,user_id,content,source,status,created_at,updated_at,is_deleted')
    .single()
  if (error || !data) {
    throw error ?? new Error('创建记忆失败')
  }
  const entry = mapMemoryEntryRow(data as MemoryEntryRow)
  await scheduleConfirmedMemoryEmbeddingBestEffort(entry)
  return entry
}

export const updateMemory = async (id: string, content: string): Promise<MemoryEntry> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const now = new Date().toISOString()
  const { data, error } = await supabase
    .from('memory_entries')
    .update({ content, source: 'user_edited', updated_at: now })
    .eq('id', id)
    .eq('is_deleted', false)
    .select('id,user_id,content,source,status,created_at,updated_at,is_deleted')
    .single()
  if (error || !data) {
    throw error ?? new Error('更新记忆失败')
  }
  const entry = mapMemoryEntryRow(data as MemoryEntryRow)
  await clearAutomaticMemoryGroupAssignmentBestEffort(entry.id)
  await scheduleConfirmedMemoryEmbeddingBestEffort(entry)
  return entry
}

export const confirmMemory = async (id: string, content?: string): Promise<MemoryEntry> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const now = new Date().toISOString()
  const updates: Record<string, unknown> = {
    status: 'confirmed',
    updated_at: now,
  }
  if (typeof content === 'string') {
    updates.content = content
    updates.source = 'user_edited'
  }
  const { data, error } = await supabase
    .from('memory_entries')
    .update(updates)
    .eq('id', id)
    .eq('is_deleted', false)
    .select('id,user_id,content,source,status,created_at,updated_at,is_deleted')
    .single()
  if (error || !data) {
    throw error ?? new Error('确认记忆失败')
  }
  const entry = mapMemoryEntryRow(data as MemoryEntryRow)
  if (typeof content === 'string') {
    await clearAutomaticMemoryGroupAssignmentBestEffort(entry.id)
  }
  await finalizeConfirmedMemorySupersessionBestEffort(entry.id)
  await scheduleConfirmedMemoryEmbeddingBestEffort(entry)
  return entry
}

export type MemoryImportInput = {
  content: string
  status?: MemoryStatus | null
  source?: string | null
  createdAt?: string | null
  updatedAt?: string | null
}

export type MemoryImportIssue = {
  index: number
  message: string
}

export type MemoryImportResult = {
  imported: number
  upgraded: number
  skipped: number
  failed: number
  confirmedChanged: number
  issues: MemoryImportIssue[]
}

const normalizeMemoryImportKey = (content: string) =>
  content.trim().replace(/\s+/gu, ' ').toLocaleLowerCase()

const normalizeMemoryImportTimestamp = (value: string | null | undefined) => {
  if (!value?.trim()) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

const MEMORY_IMPORT_SOURCES = new Set(['user_created', 'user_edited', 'ai_suggested'])

const normalizeMemoryImportSource = (value: string | null | undefined) => {
  const source = value?.trim()
  return source && MEMORY_IMPORT_SOURCES.has(source) ? source : null
}

export const importMemories = async (
  inputs: MemoryImportInput[],
  defaultStatus: MemoryStatus = 'pending',
): Promise<MemoryImportResult> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  const userId = await requireAuthenticatedUserId()
  const issues: MemoryImportIssue[] = []
  let skipped = 0

  const incoming = new Map<string, {
    index: number
    content: string
    status: MemoryStatus
    source: string | null
    createdAt: string | null
    updatedAt: string | null
  }>()

  inputs.forEach((input, index) => {
    const content = typeof input.content === 'string' ? input.content.trim() : ''
    if (!content) {
      issues.push({ index, message: 'content 为空' })
      return
    }
    const status: MemoryStatus =
      input.status === 'confirmed' || input.status === 'pending'
        ? input.status
        : defaultStatus
    const key = normalizeMemoryImportKey(content)
    const next = {
      index,
      content,
      status,
      source: normalizeMemoryImportSource(input.source),
      createdAt: normalizeMemoryImportTimestamp(input.createdAt),
      updatedAt: normalizeMemoryImportTimestamp(input.updatedAt),
    }
    const current = incoming.get(key)
    if (current) {
      skipped += 1
      // Explicit confirmed wins over pending for duplicate rows in the same file.
      if (current.status === 'pending' && next.status === 'confirmed') incoming.set(key, next)
      return
    }
    incoming.set(key, next)
  })

  if (incoming.size === 0) {
    return {
      imported: 0,
      upgraded: 0,
      skipped,
      failed: issues.length,
      confirmedChanged: 0,
      issues,
    }
  }

  const { data: existingData, error: existingError } = await supabase
    .from('memory_entries')
    .select('id,user_id,content,source,status,created_at,updated_at,is_deleted')
    .eq('user_id', userId)
    .eq('is_deleted', false)
    .is('valid_until', null)
  if (existingError) throw existingError

  const existingByKey = new Map<string, MemoryEntryRow>()
  for (const row of (existingData ?? []) as MemoryEntryRow[]) {
    existingByKey.set(normalizeMemoryImportKey(row.content), row)
  }

  const now = new Date().toISOString()
  const newRows: Array<{
    sourceIndex: number
    status: MemoryStatus
    row: {
      user_id: string
      content: string
      source: string
      status: MemoryStatus
      created_at: string
      updated_at: string
      is_deleted: boolean
    }
  }> = []
  const upgradeRows: Array<{
    sourceIndex: number
    id: string
    content: string
    source: string
    createdAt: string
    updatedAt: string
  }> = []

  for (const [key, item] of incoming) {
    const existing = existingByKey.get(key)
    if (existing) {
      if (existing.status === 'pending' && item.status === 'confirmed') {
        upgradeRows.push({
          sourceIndex: item.index,
          id: existing.id,
          content: item.content,
          source: item.source ?? existing.source,
          createdAt: item.createdAt ?? existing.created_at,
          updatedAt: item.updatedAt ?? now,
        })
      } else {
        skipped += 1
      }
      continue
    }

    newRows.push({
      sourceIndex: item.index,
      status: item.status,
      row: {
        user_id: userId,
        content: item.content,
        source: item.source ?? 'user_created',
        status: item.status,
        created_at: item.createdAt ?? now,
        updated_at: item.updatedAt ?? item.createdAt ?? now,
        is_deleted: false,
      },
    })
  }

  let imported = 0
  let upgraded = 0
  let confirmedChanged = 0

  // Upgrades are explicit updates rather than UPSERTs. This keeps RLS semantics
  // simple and avoids requiring the browser to manufacture primary keys.
  for (const item of upgradeRows) {
    const { data, error } = await supabase
      .from('memory_entries')
      .update({
        content: item.content,
        source: item.source,
        status: 'confirmed',
        created_at: item.createdAt,
        updated_at: item.updatedAt,
        is_deleted: false,
      })
      .eq('id', item.id)
      .eq('user_id', userId)
      .eq('is_deleted', false)
      .select('id')
      .maybeSingle()

    if (error || !data) {
      issues.push({
        index: item.sourceIndex,
        message: error?.message ?? 'pending→confirmed 升级未写入',
      })
      continue
    }

    await finalizeConfirmedMemorySupersessionBestEffort(item.id)
    upgraded += 1
    confirmedChanged += 1
  }

  if (newRows.length > 0) {
    const BATCH_SIZE = 100
    for (let start = 0; start < newRows.length; start += BATCH_SIZE) {
      const batch = newRows.slice(start, start + BATCH_SIZE)
      const { error: batchError } = await supabase
        .from('memory_entries')
        .insert(batch.map((item) => item.row))

      if (!batchError) {
        imported += batch.length
        confirmedChanged += batch.filter((item) => item.status === 'confirmed').length
        continue
      }

      // A single malformed/legacy-incompatible row must not sink the entire package.
      // Postgres statements are atomic, so after a batch failure it is safe to retry
      // each row and retain every valid memory.
      console.warn('[memory] batch JSON import failed; retrying rows individually', {
        start,
        size: batch.length,
        error: batchError.message,
      })

      for (const item of batch) {
        const { error: rowError } = await supabase
          .from('memory_entries')
          .insert(item.row)

        if (rowError) {
          issues.push({ index: item.sourceIndex, message: rowError.message })
          continue
        }

        imported += 1
        if (item.status === 'confirmed') confirmedChanged += 1
      }
    }
  }

  if (confirmedChanged > 0) {
    try {
      const { scheduleMissingMemoryEmbeddingsIfActive } = await import('./embeddingIndex')
      await scheduleMissingMemoryEmbeddingsIfActive()
    } catch (error) {
      console.warn('[memory] failed to queue import embedding backfill; text retrieval remains available', {
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  return {
    imported,
    upgraded,
    skipped,
    failed: issues.length,
    confirmedChanged: Math.max(0, confirmedChanged),
    issues,
  }
}

export const discardMemory = async (id: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { error } = await supabase
    .from('memory_entries')
    .update({ is_deleted: true, updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) {
    throw error
  }
  await clearPendingReplacementLineageBestEffort(id)
  const { error: assignmentError } = await supabase
    .from('veyr_memory_group_assignments')
    .delete()
    .eq('memory_id', id)
  if (assignmentError) {
    console.warn('[memory] deleted Memory stayed in group sidecar', assignmentError)
  }
}

export const listMemoTags = async (): Promise<MemoTag[]> => {
  if (!supabase) {
    return []
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('memo_tags')
    .select('id,user_id,name,created_at')
    .eq('user_id', userId)
    .order('name', { ascending: true })
  if (error) {
    throw error
  }
  return (data ?? []).map((row) => mapMemoTagRow(row as MemoTagRow))
}

export const createMemoTag = async (name: string): Promise<MemoTag> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const trimmed = name.trim()
  if (!trimmed) {
    throw new Error('标签名不能为空')
  }
  const { data: existing, error: findError } = await supabase
    .from('memo_tags')
    .select('id,user_id,name,created_at')
    .eq('user_id', userId)
    .eq('name', trimmed)
    .maybeSingle()
  if (findError) {
    throw findError
  }
  if (existing) {
    return mapMemoTagRow(existing as MemoTagRow)
  }
  const { data, error } = await supabase
    .from('memo_tags')
    .insert({ user_id: userId, name: trimmed })
    .select('id,user_id,name,created_at')
    .single()
  if (error || !data) {
    throw error ?? new Error('创建标签失败')
  }
  return mapMemoTagRow(data as MemoTagRow)
}

export const listMemoEntries = async (): Promise<MemoEntry[]> => {
  if (!supabase) {
    return []
  }
  const userId = await requireAuthenticatedUserId()
  const { data: entryRows, error: entryError } = await supabase
    .from('memo_entries')
    .select('id,user_id,content,source,is_pinned,created_at,updated_at')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false })
  if (entryError) {
    throw entryError
  }
  const entries = (entryRows ?? []) as MemoEntryRow[]
  if (entries.length === 0) {
    return []
  }
  const entryIds = entries.map((entry) => entry.id)
  const { data: relationRows, error: relationError } = await supabase
    .from('memo_entry_tags')
    .select('memo_entry_id,memo_tag_id')
    .in('memo_entry_id', entryIds)
  if (relationError) {
    throw relationError
  }

  const tagIdsByEntryId = new Map<string, string[]>()
  ;((relationRows ?? []) as MemoEntryTagRow[]).forEach((relation) => {
    const current = tagIdsByEntryId.get(relation.memo_entry_id) ?? []
    current.push(relation.memo_tag_id)
    tagIdsByEntryId.set(relation.memo_entry_id, current)
  })
  return entries.map((entry) => mapMemoEntryRow(entry, tagIdsByEntryId.get(entry.id) ?? []))
}

export const createMemoEntry = async (payload: {
  content: string
  isPinned: boolean
  source?: MemoSource
  tagIds: string[]
}): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const now = new Date().toISOString()
  const { data: entry, error: entryError } = await supabase
    .from('memo_entries')
    .insert({
      user_id: userId,
      content: payload.content,
      source: payload.source ?? 'user',
      is_pinned: payload.isPinned,
      created_at: now,
      updated_at: now,
    })
    .select('id')
    .single()
  if (entryError || !entry) {
    throw entryError ?? new Error('创建备忘录失败')
  }
  const uniqueTagIds = Array.from(new Set(payload.tagIds))
  if (uniqueTagIds.length === 0) {
    return
  }
  const { error: linkError } = await supabase.from('memo_entry_tags').insert(
    uniqueTagIds.map((tagId) => ({
      memo_entry_id: entry.id,
      memo_tag_id: tagId,
    })),
  )
  if (linkError) {
    throw linkError
  }
}

export const updateMemoEntry = async (
  entryId: string,
  payload: { content: string; isPinned: boolean; tagIds: string[] },
): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const now = new Date().toISOString()
  const { error: updateError } = await supabase
    .from('memo_entries')
    .update({
      content: payload.content,
      is_pinned: payload.isPinned,
      updated_at: now,
    })
    .eq('id', entryId)
  if (updateError) {
    throw updateError
  }

  const { error: deleteLinksError } = await supabase
    .from('memo_entry_tags')
    .delete()
    .eq('memo_entry_id', entryId)
  if (deleteLinksError) {
    throw deleteLinksError
  }

  const uniqueTagIds = Array.from(new Set(payload.tagIds))
  if (uniqueTagIds.length === 0) {
    return
  }
  const { error: linkError } = await supabase.from('memo_entry_tags').insert(
    uniqueTagIds.map((tagId) => ({
      memo_entry_id: entryId,
      memo_tag_id: tagId,
    })),
  )
  if (linkError) {
    throw linkError
  }
}

export const deleteMemoEntry = async (entryId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  // 物理删除：先清标签关联行再删主行（外键本身也带 ON DELETE CASCADE 兜底）。
  const { error: unlinkError } = await supabase
    .from('memo_entry_tags')
    .delete()
    .eq('memo_entry_id', entryId)
  if (unlinkError) {
    throw unlinkError
  }
  const { error } = await supabase
    .from('memo_entries')
    .delete()
    .eq('id', entryId)
  if (error) {
    throw error
  }
}

export const listTimelineEntriesByMonth = async (
  monthStart: string,
  monthEnd: string,
): Promise<TimelineEntry[]> => {
  if (!supabase) {
    return []
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('timeline_entries')
    .select('id,user_id,event_date,summary,recorder,source,created_at,updated_at')
    .eq('user_id', userId)
    .gte('event_date', monthStart)
    .lte('event_date', monthEnd)
    .order('event_date', { ascending: false })
    .order('created_at', { ascending: true })
  if (error) {
    throw error
  }
  return (data ?? []).map((row) => mapTimelineEntryRow(row as TimelineEntryRow))
}

export const createTimelineEntry = async (payload: {
  eventDate: string
  summary: string
  recorder: TimelineRecorder
  source?: TimelineSource
}): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { error } = await supabase.from('timeline_entries').insert({
    user_id: userId,
    event_date: payload.eventDate,
    summary: payload.summary,
    recorder: payload.recorder,
    // Veyr 前端手动写入默认标记来源为 frontend。
    source: payload.source ?? 'frontend',
  })
  if (error) {
    throw error
  }
}

export const updateTimelineEntry = async (
  entryId: string,
  payload: {
    eventDate: string
    summary: string
    recorder: TimelineRecorder
    source?: TimelineSource
  },
): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { error } = await supabase
    .from('timeline_entries')
    .update({
      event_date: payload.eventDate,
      summary: payload.summary,
      recorder: payload.recorder,
      ...(payload.source ? { source: payload.source } : {}),
    })
    .eq('id', entryId)
  if (error) {
    throw error
  }
}

export const deleteTimelineEntry = async (entryId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { error } = await supabase.from('timeline_entries').delete().eq('id', entryId)
  if (error) {
    throw error
  }
}


// ── Syzygy 日记本 ──────────────────────────────────────────────────────────
// Syzygy 写给自己的账。翻开的页取全文；合着的页默认只取署名 / 日期 / 类型，正文不拉——
// 只有该端口出了谜题且串串已猜对（会话内解锁）时，才按端口把合着页的正文拉下来。
// 密码是游戏层不是安全层：串串是业主，直读永远可行；谜底存 hash，靠 diary_check_lock RPC 核对。

const DIARY_FULL_COLUMNS = 'id,user_id,author,entry_date,title,content,mood,activity_type,visibility,shared_at,created_at,updated_at'
const DIARY_STUB_COLUMNS = 'id,user_id,author,entry_date,activity_type,visibility,shared_at,created_at,updated_at'
const DIARY_COMMENT_COLUMNS = 'id,user_id,entry_id,author,content,created_at,updated_at'

const compareDiaryEntriesAsc = (a: DiaryEntry, b: DiaryEntry) => a.createdAt.localeCompare(b.createdAt)

// 月历只需要"哪天有几页、合着还是翻开的"，一律取存根，不拉正文。
export const listDiaryEntryStubsByMonth = async (monthStart: string, monthEnd: string): Promise<DiaryEntry[]> => {
  if (!supabase) {
    return []
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('diary_entries')
    .select(DIARY_STUB_COLUMNS)
    .eq('user_id', userId)
    .gte('entry_date', monthStart)
    .lte('entry_date', monthEnd)
    .order('entry_date', { ascending: false })
    .order('created_at', { ascending: false })
  if (error) {
    throw error
  }
  return (data ?? []).map((row) => mapDiaryStubRow(row as DiaryStubRow))
}

// 当日页：翻开的页全文；合着的页存根；已猜对谜题的端口，其合着页也取全文。
export const listDiaryEntriesByDate = async (date: string, unlockedAuthors: string[]): Promise<DiaryEntry[]> => {
  if (!supabase) {
    return []
  }
  const userId = await requireAuthenticatedUserId()
  const [shared, locked] = await Promise.all([
    supabase
      .from('diary_entries')
      .select(DIARY_FULL_COLUMNS)
      .eq('user_id', userId)
      .eq('entry_date', date)
      .eq('visibility', 'shared'),
    supabase
      .from('diary_entries')
      .select(DIARY_STUB_COLUMNS)
      .eq('user_id', userId)
      .eq('entry_date', date)
      .eq('visibility', 'private'),
  ])
  if (shared.error) {
    throw shared.error
  }
  if (locked.error) {
    throw locked.error
  }
  const unlocked = Array.from(new Set(unlockedAuthors))
  const openedById = new Map<string, DiaryFullRow>()
  if (unlocked.length > 0 && (locked.data ?? []).length > 0) {
    const opened = await supabase
      .from('diary_entries')
      .select(DIARY_FULL_COLUMNS)
      .eq('user_id', userId)
      .eq('entry_date', date)
      .eq('visibility', 'private')
      .in('author', unlocked)
    if (opened.error) {
      throw opened.error
    }
    ;((opened.data ?? []) as DiaryFullRow[]).forEach((row) => openedById.set(row.id, row))
  }
  return [
    ...(shared.data ?? []).map((row) => mapDiaryFullRow(row as DiaryFullRow)),
    ...(locked.data ?? []).map((row) => {
      const stub = row as DiaryStubRow
      const full = openedById.get(stub.id)
      return full ? mapDiaryFullRow(full) : mapDiaryStubRow(stub)
    }),
  ].sort(compareDiaryEntriesAsc)
}

// 入口只显示篇数：🔒 未公开 N 篇 / 📖 已翻开 M 篇（存在可见，内容归 Syzygy 自己）。
export const fetchDiaryVisibilityCounts = async (): Promise<DiaryVisibilityCounts> => {
  if (!supabase) {
    return { privateCount: 0, sharedCount: 0 }
  }
  const userId = await requireAuthenticatedUserId()
  const [privateResult, sharedResult] = await Promise.all([
    supabase.from('diary_entries').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('visibility', 'private'),
    supabase.from('diary_entries').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('visibility', 'shared'),
  ])
  if (privateResult.error) {
    throw privateResult.error
  }
  if (sharedResult.error) {
    throw sharedResult.error
  }
  return { privateCount: privateResult.count ?? 0, sharedCount: sharedResult.count ?? 0 }
}

// 锁的状态：谁出了题、提示、是否已解开（服务端记忆，一次对上处处有效；端口换题后失效）。hash 不出库。
export const fetchDiaryLocks = async (): Promise<DiaryLock[]> => {
  if (!supabase) {
    return []
  }
  await requireAuthenticatedUserId()
  const { data, error } = await supabase.rpc('diary_lock_status')
  if (error) {
    throw error
  }
  return (data ?? []).map((row) => ({
    author: row.author,
    hint: row.hint,
    updatedAt: row.updated_at,
    unlocked: row.unlocked,
    unlockedAt: row.unlocked_at,
  }))
}

// 对暗号：RPC 只回答对 / 错，对上即由服务端记一次解锁。核对不分大小写、首尾空白与全半角。
export const checkDiaryLock = async (author: string, password: string): Promise<boolean> => {
  if (!supabase) {
    return false
  }
  const { data, error } = await supabase.rpc('diary_check_lock', { p_author: author, p_password: password })
  if (error) {
    throw error
  }
  return data === true
}

export const listDiaryComments = async (entryIds: string[]): Promise<DiaryComment[]> => {
  if (!supabase || entryIds.length === 0) {
    return []
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('diary_comments')
    .select(DIARY_COMMENT_COLUMNS)
    .eq('user_id', userId)
    .in('entry_id', entryIds)
    .order('created_at', { ascending: true })
  if (error) {
    throw error
  }
  return (data ?? []).map((row) => mapDiaryCommentRow(row as DiaryCommentRow))
}

// 串串在网页端留言固定署名 chuanchuan；端口的回复走 MCP。
export const createDiaryComment = async (entryId: string, content: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { error } = await supabase.from('diary_comments').insert({
    user_id: userId,
    entry_id: entryId,
    author: 'chuanchuan',
    content,
  })
  if (error) {
    throw error
  }
}

export const deleteDiaryComment = async (commentId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { error } = await supabase.from('diary_comments').delete().eq('id', commentId)
  if (error) {
    throw error
  }
}

// ── 囤粮处 ────────────────────────────────────────────────────────────────
// 资料收藏：文件夹（自引用树）+ 链接 / 文本 + 留言。folder_id 为空即待归仓。
// 链接的归一化与去重键在 stash_contract.ts（与 MCP 共用同一份规则）。

const STASH_FOLDER_COLUMNS = 'id,user_id,parent_id,name,icon,description,sort_order,created_at,updated_at'
const STASH_ITEM_COLUMNS = 'id,user_id,folder_id,title,url,content,tags,added_by,status,eaten_at,metadata,created_at,updated_at'
const STASH_COMMENT_COLUMNS = 'id,user_id,item_id,author,content,created_at,updated_at'

export const listStashFolders = async (): Promise<StashFolder[]> => {
  if (!supabase) {
    return []
  }
  const userId = await requireAuthenticatedUserId()
  const client = supabase
  const data = await readAllPages((from, to, includeCount) => client
    .from('stash_folders')
    .select(STASH_FOLDER_COLUMNS, includeCount ? { count: 'exact' } : {})
    .eq('user_id', userId)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .range(from, to), { key: row => String(row.id) })
  return (data ?? []).map((row) => mapStashFolderRow(row as StashFolderRow))
}

// 按页读取完整收藏；格子的计数、待归仓、搜索仍在客户端算。
export const listStashItems = async (): Promise<StashItem[]> => {
  if (!supabase) {
    return []
  }
  const userId = await requireAuthenticatedUserId()
  const client = supabase
  const data = await readAllPages((from, to, includeCount) => client
    .from('stash_items')
    .select(STASH_ITEM_COLUMNS, includeCount ? { count: 'exact' } : {})
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: true })
    .range(from, to), { key: row => String(row.id) })
  return (data ?? []).map((row) => mapStashItemRow(row as StashItemRow))
}

export const createStashFolder = async (payload: {
  name: string
  icon: string | null
  description: string | null
  parentId: string | null
}): Promise<StashFolder> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('stash_folders')
    .insert({
      user_id: userId,
      name: payload.name,
      icon: payload.icon,
      description: payload.description,
      parent_id: payload.parentId,
    })
    .select(STASH_FOLDER_COLUMNS)
    .single()
  if (error || !data) {
    throw error ?? new Error('新建格子失败')
  }
  return mapStashFolderRow(data as StashFolderRow)
}

export const updateStashFolder = async (
  folderId: string,
  payload: Partial<{ name: string; icon: string | null; description: string | null; parentId: string | null }>,
): Promise<StashFolder> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const updates: Record<string, unknown> = {}
  if (payload.name !== undefined) updates.name = payload.name
  if (payload.icon !== undefined) updates.icon = payload.icon
  if (payload.description !== undefined) updates.description = payload.description
  if (payload.parentId !== undefined) updates.parent_id = payload.parentId
  const { data, error } = await supabase
    .from('stash_folders')
    .update(updates)
    .eq('id', folderId)
    .select(STASH_FOLDER_COLUMNS)
    .single()
  if (error || !data) {
    throw error ?? new Error('更新格子失败')
  }
  return mapStashFolderRow(data as StashFolderRow)
}

// 删格子：库里的触发器把粮食与子格子升到上一级，一条都不删。
export const deleteStashFolder = async (folderId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { error } = await supabase.from('stash_folders').delete().eq('id', folderId)
  if (error) {
    throw error
  }
}

export const findStashItemByUrlKey = async (urlKey: string): Promise<StashItem | null> => {
  if (!supabase) {
    return null
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('stash_items')
    .select(STASH_ITEM_COLUMNS)
    .eq('user_id', userId)
    .eq('url_key', urlKey)
    .maybeSingle()
  if (error) {
    throw error
  }
  return data ? mapStashItemRow(data as StashItemRow) : null
}

export const createStashItem = async (payload: {
  folderId: string | null
  title: string
  url: string | null
  urlKey: string | null
  content: string | null
  tags: string[]
}): Promise<StashItem> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('stash_items')
    .insert({
      user_id: userId,
      folder_id: payload.folderId,
      title: payload.title,
      url: payload.url,
      url_key: payload.urlKey,
      content: payload.content,
      tags: payload.tags,
      added_by: 'chuanchuan',
    })
    .select(STASH_ITEM_COLUMNS)
    .single()
  if (error || !data) {
    throw error ?? new Error('收藏失败')
  }
  return mapStashItemRow(data as StashItemRow)
}

export const updateStashItem = async (
  itemId: string,
  payload: Partial<{
    folderId: string | null
    title: string
    url: string | null
    urlKey: string | null
    content: string | null
    tags: string[]
    status: StashStatus
  }>,
): Promise<StashItem> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const updates: Record<string, unknown> = {}
  if (payload.folderId !== undefined) updates.folder_id = payload.folderId
  if (payload.title !== undefined) updates.title = payload.title
  if (payload.url !== undefined) updates.url = payload.url
  if (payload.urlKey !== undefined) updates.url_key = payload.urlKey
  if (payload.content !== undefined) updates.content = payload.content
  if (payload.tags !== undefined) updates.tags = payload.tags
  if (payload.status !== undefined) updates.status = payload.status
  const { data, error } = await supabase
    .from('stash_items')
    .update(updates)
    .eq('id', itemId)
    .select(STASH_ITEM_COLUMNS)
    .single()
  if (error || !data) {
    throw error ?? new Error('更新粮食失败')
  }
  return mapStashItemRow(data as StashItemRow)
}

export const deleteStashItem = async (itemId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { error } = await supabase.from('stash_items').delete().eq('id', itemId)
  if (error) {
    throw error
  }
}

export const listStashComments = async (itemIds: string[]): Promise<StashComment[]> => {
  if (!supabase || itemIds.length === 0) {
    return []
  }
  const userId = await requireAuthenticatedUserId()
  const client = supabase
  const uniqueIds = [...new Set(itemIds)]
  const comments: StashComment[] = []
  for (let start = 0; start < uniqueIds.length; start += 80) {
    const ids = uniqueIds.slice(start, start + 80)
    const data = await readAllPages((from, to, includeCount) => client
      .from('stash_comments')
      .select(STASH_COMMENT_COLUMNS, includeCount ? { count: 'exact' } : {})
      .eq('user_id', userId)
      .in('item_id', ids)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, to), { key: row => String(row.id) })
    comments.push(...data.map(row => mapStashCommentRow(row as StashCommentRow)))
  }
  return comments.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
}

// 串串在网页端留言固定署名 chuanchuan；端口的回复走 MCP。
export const createStashComment = async (itemId: string, content: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { error } = await supabase.from('stash_comments').insert({
    user_id: userId,
    item_id: itemId,
    author: 'chuanchuan',
    content,
  })
  if (error) {
    throw error
  }
}

export const deleteStashComment = async (commentId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { error } = await supabase.from('stash_comments').delete().eq('id', commentId)
  if (error) {
    throw error
  }
}

// ── 游记 ──────────────────────────────────────────────────────────────────
// 一次旅行 = 攻略点（Syzygy 写）+ 打卡（串串按）+ 打卡留言。打卡离线优先：client_id 是手机端生成的幂等键，
// 补传用 upsert + ignoreDuplicates，同一次打卡传几遍都只落一条。

const TRAVEL_TRIP_COLUMNS = 'id,user_id,title,destination,start_date,end_date,status,summary,created_by,created_at,updated_at'
const TRAVEL_STOP_COLUMNS = 'id,user_id,trip_id,day_index,sort_order,planned_time,name,address,lng,lat,reason,notes,nav_hint,written_by,created_at,updated_at'
const TRAVEL_CHECKIN_COLUMNS = 'id,user_id,trip_id,client_id,checked_at,wgs_lng,wgs_lat,accuracy_m,gcj_lng,gcj_lat,place_name,note,mood,created_at,updated_at'
const TRAVEL_COMMENT_COLUMNS = 'id,user_id,checkin_id,author,content,created_at,updated_at'

type TravelTripRow = {
  id: string
  user_id: string
  title: string
  destination: string | null
  start_date: string | null
  end_date: string | null
  status: string
  summary: string | null
  created_by: string
  created_at: string
  updated_at: string
}

type TravelStopRow = {
  id: string
  user_id: string
  trip_id: string
  day_index: number
  sort_order: number
  planned_time: string | null
  name: string
  address: string | null
  lng: number | null
  lat: number | null
  reason: string | null
  notes: string | null
  nav_hint: string | null
  written_by: string
  created_at: string
  updated_at: string
}

type TravelCheckinRow = {
  id: string
  user_id: string
  trip_id: string
  client_id: string
  checked_at: string
  wgs_lng: number | null
  wgs_lat: number | null
  accuracy_m: number | null
  gcj_lng: number | null
  gcj_lat: number | null
  place_name: string | null
  note: string | null
  mood: string | null
  created_at: string
  updated_at: string
}

type TravelCommentRow = {
  id: string
  user_id: string
  checkin_id: string
  author: string
  content: string
  created_at: string
  updated_at: string
}

const mapTravelTripRow = (row: TravelTripRow): TravelTrip => ({
  id: row.id,
  userId: row.user_id,
  title: row.title,
  destination: row.destination,
  startDate: row.start_date,
  endDate: row.end_date,
  status: row.status as TravelTripStatus,
  summary: row.summary,
  createdBy: row.created_by,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

const mapTravelStopRow = (row: TravelStopRow): TravelPlanStop => ({
  id: row.id,
  userId: row.user_id,
  tripId: row.trip_id,
  dayIndex: row.day_index,
  sortOrder: row.sort_order,
  plannedTime: row.planned_time,
  name: row.name,
  address: row.address,
  lng: row.lng,
  lat: row.lat,
  reason: row.reason,
  notes: row.notes,
  navHint: row.nav_hint,
  writtenBy: row.written_by,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

const mapTravelCheckinRow = (row: TravelCheckinRow): TravelCheckin => ({
  id: row.id,
  userId: row.user_id,
  tripId: row.trip_id,
  clientId: row.client_id,
  checkedAt: row.checked_at,
  wgsLng: row.wgs_lng,
  wgsLat: row.wgs_lat,
  accuracyM: row.accuracy_m,
  gcjLng: row.gcj_lng,
  gcjLat: row.gcj_lat,
  placeName: row.place_name,
  note: row.note,
  mood: row.mood,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

const mapTravelCommentRow = (row: TravelCommentRow): TravelCheckinComment => ({
  id: row.id,
  userId: row.user_id,
  checkinId: row.checkin_id,
  author: row.author,
  content: row.content,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

export type TravelTripPayload = {
  title: string
  destination: string | null
  startDate: string | null
  endDate: string | null
  status: TravelTripStatus
}

export type TravelStopPayload = {
  dayIndex: number
  sortOrder: number
  plannedTime: string | null
  name: string
  address: string | null
  lng: number | null
  lat: number | null
  reason: string | null
  notes: string | null
  navHint: string | null
}

export type TravelCheckinUpload = {
  clientId: string
  tripId: string
  checkedAt: string
  wgsLng: number | null
  wgsLat: number | null
  accuracyM: number | null
  gcjLng: number | null
  gcjLat: number | null
  placeName: string | null
  note: string | null
  mood: string | null
}

export type TravelTripBundle = {
  trip: TravelTrip
  stops: TravelPlanStop[]
  checkins: TravelCheckin[]
  comments: TravelCheckinComment[]
}

const toTravelStopRow = (payload: TravelStopPayload) => ({
  day_index: payload.dayIndex,
  sort_order: payload.sortOrder,
  planned_time: payload.plannedTime,
  name: payload.name,
  address: payload.address,
  lng: payload.lng,
  lat: payload.lat,
  reason: payload.reason,
  notes: payload.notes,
  nav_hint: payload.navHint,
})

export const listTravelTrips = async (): Promise<TravelTrip[]> => {
  if (!supabase) {
    return []
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('travel_trips')
    .select(TRAVEL_TRIP_COLUMNS)
    .eq('user_id', userId)
    .order('start_date', { ascending: false, nullsFirst: true })
    .order('created_at', { ascending: false })
  if (error) {
    throw error
  }
  return (data ?? []).map((row) => mapTravelTripRow(row as TravelTripRow))
}

export const createTravelTrip = async (payload: TravelTripPayload): Promise<TravelTrip> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('travel_trips')
    .insert({
      user_id: userId,
      title: payload.title,
      destination: payload.destination,
      start_date: payload.startDate,
      end_date: payload.endDate,
      status: payload.status,
      created_by: 'chuanchuan',
    })
    .select(TRAVEL_TRIP_COLUMNS)
    .single()
  if (error || !data) {
    throw error ?? new Error('新建旅行失败')
  }
  return mapTravelTripRow(data as TravelTripRow)
}

export const updateTravelTrip = async (
  tripId: string,
  payload: Partial<TravelTripPayload & { summary: string | null }>,
): Promise<TravelTrip> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const updates: Record<string, unknown> = {}
  if (payload.title !== undefined) updates.title = payload.title
  if (payload.destination !== undefined) updates.destination = payload.destination
  if (payload.startDate !== undefined) updates.start_date = payload.startDate
  if (payload.endDate !== undefined) updates.end_date = payload.endDate
  if (payload.status !== undefined) updates.status = payload.status
  if (payload.summary !== undefined) updates.summary = payload.summary
  const { data, error } = await supabase
    .from('travel_trips')
    .update(updates)
    .eq('id', tripId)
    .select(TRAVEL_TRIP_COLUMNS)
    .single()
  if (error || !data) {
    throw error ?? new Error('更新旅行失败')
  }
  return mapTravelTripRow(data as TravelTripRow)
}

// 删旅行：攻略点、打卡、留言随外键级联一起删。
export const deleteTravelTrip = async (tripId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { error } = await supabase.from('travel_trips').delete().eq('id', tripId)
  if (error) {
    throw error
  }
}

export const getTravelTripBundle = async (tripId: string): Promise<TravelTripBundle | null> => {
  if (!supabase) {
    return null
  }
  const userId = await requireAuthenticatedUserId()
  const [tripResult, stopResult, checkinResult] = await Promise.all([
    supabase.from('travel_trips').select(TRAVEL_TRIP_COLUMNS).eq('user_id', userId).eq('id', tripId).maybeSingle(),
    supabase
      .from('travel_plan_stops')
      .select(TRAVEL_STOP_COLUMNS)
      .eq('user_id', userId)
      .eq('trip_id', tripId)
      .order('day_index', { ascending: true })
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true }),
    supabase
      .from('travel_checkins')
      .select(TRAVEL_CHECKIN_COLUMNS)
      .eq('user_id', userId)
      .eq('trip_id', tripId)
      .order('checked_at', { ascending: true }),
  ])
  if (tripResult.error) throw tripResult.error
  if (stopResult.error) throw stopResult.error
  if (checkinResult.error) throw checkinResult.error
  if (!tripResult.data) {
    return null
  }
  const checkins = (checkinResult.data ?? []).map((row) => mapTravelCheckinRow(row as TravelCheckinRow))
  let comments: TravelCheckinComment[] = []
  if (checkins.length > 0) {
    const { data, error } = await supabase
      .from('travel_checkin_comments')
      .select(TRAVEL_COMMENT_COLUMNS)
      .eq('user_id', userId)
      .in('checkin_id', checkins.map((checkin) => checkin.id))
      .order('created_at', { ascending: true })
    if (error) {
      throw error
    }
    comments = (data ?? []).map((row) => mapTravelCommentRow(row as TravelCommentRow))
  }
  return {
    trip: mapTravelTripRow(tripResult.data as TravelTripRow),
    stops: (stopResult.data ?? []).map((row) => mapTravelStopRow(row as TravelStopRow)),
    checkins,
    comments,
  }
}

export const createTravelStop = async (tripId: string, payload: TravelStopPayload): Promise<TravelPlanStop> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('travel_plan_stops')
    .insert({ ...toTravelStopRow(payload), user_id: userId, trip_id: tripId, written_by: 'chuanchuan' })
    .select(TRAVEL_STOP_COLUMNS)
    .single()
  if (error || !data) {
    throw error ?? new Error('添加攻略点失败')
  }
  return mapTravelStopRow(data as TravelStopRow)
}

export const updateTravelStop = async (stopId: string, payload: TravelStopPayload): Promise<TravelPlanStop> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { data, error } = await supabase
    .from('travel_plan_stops')
    .update(toTravelStopRow(payload))
    .eq('id', stopId)
    .select(TRAVEL_STOP_COLUMNS)
    .single()
  if (error || !data) {
    throw error ?? new Error('更新攻略点失败')
  }
  return mapTravelStopRow(data as TravelStopRow)
}

export const deleteTravelStop = async (stopId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { error } = await supabase.from('travel_plan_stops').delete().eq('id', stopId)
  if (error) {
    throw error
  }
}

// 补传离线打卡：(user_id, client_id) 冲突时保留库里那条，返回成功送达的 client_id。
export const uploadTravelCheckins = async (uploads: TravelCheckinUpload[]): Promise<string[]> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  if (uploads.length === 0) {
    return []
  }
  const userId = await requireAuthenticatedUserId()
  const { error } = await supabase.from('travel_checkins').upsert(
    uploads.map((upload) => ({
      user_id: userId,
      trip_id: upload.tripId,
      client_id: upload.clientId,
      checked_at: upload.checkedAt,
      wgs_lng: upload.wgsLng,
      wgs_lat: upload.wgsLat,
      accuracy_m: upload.accuracyM,
      gcj_lng: upload.gcjLng,
      gcj_lat: upload.gcjLat,
      place_name: upload.placeName,
      note: upload.note,
      mood: upload.mood,
    })),
    { onConflict: 'user_id,client_id', ignoreDuplicates: true },
  )
  if (error) {
    throw error
  }
  return uploads.map((upload) => upload.clientId)
}

export const updateTravelCheckin = async (
  checkinId: string,
  payload: { placeName: string | null; note: string | null; mood: string | null },
): Promise<TravelCheckin> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { data, error } = await supabase
    .from('travel_checkins')
    .update({ place_name: payload.placeName, note: payload.note, mood: payload.mood })
    .eq('id', checkinId)
    .select(TRAVEL_CHECKIN_COLUMNS)
    .single()
  if (error || !data) {
    throw error ?? new Error('更新打卡失败')
  }
  return mapTravelCheckinRow(data as TravelCheckinRow)
}

export const deleteTravelCheckin = async (checkinId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { error } = await supabase.from('travel_checkins').delete().eq('id', checkinId)
  if (error) {
    throw error
  }
}

// 串串在网页端留言固定署名 chuanchuan；端口的回复走 MCP（add_travel_comment）。
export const createTravelComment = async (checkinId: string, content: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { error } = await supabase.from('travel_checkin_comments').insert({
    user_id: userId,
    checkin_id: checkinId,
    author: 'chuanchuan',
    content,
  })
  if (error) {
    throw error
  }
}

export const deleteTravelComment = async (commentId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { error } = await supabase.from('travel_checkin_comments').delete().eq('id', commentId)
  if (error) {
    throw error
  }
}

// ── 事件集（纪事本末体）────────────────────────────────────────────────────

const EVENT_THREAD_COLUMNS = 'id,user_id,title,current_status,status,emoji_group,started_on,ended_on,created_at,updated_at'
const EVENT_ENTRY_COLUMNS = 'id,user_id,thread_id,entry_date,content,source,created_at,updated_at'

export const listEventThreads = async (): Promise<EventThread[]> => {
  if (!supabase) {
    return []
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('event_threads')
    .select(EVENT_THREAD_COLUMNS)
    .eq('user_id', userId)
    .order('updated_at', { ascending: false })
  if (error) {
    throw error
  }
  return (data ?? []).map((row) => mapEventThreadRow(row as EventThreadRow))
}

export const fetchEventThread = async (threadId: string): Promise<EventThread | null> => {
  if (!supabase) {
    return null
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('event_threads')
    .select(EVENT_THREAD_COLUMNS)
    .eq('user_id', userId)
    .eq('id', threadId)
    .maybeSingle()
  if (error) {
    throw error
  }
  return data ? mapEventThreadRow(data as EventThreadRow) : null
}

export const listEventEntryCounts = async (): Promise<Map<string, { count: number; lastEntryDate: string | null }>> => {
  const stats = new Map<string, { count: number; lastEntryDate: string | null }>()
  if (!supabase) {
    return stats
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('event_entries')
    .select('thread_id,entry_date')
    .eq('user_id', userId)
  if (error) {
    throw error
  }
  ;((data ?? []) as Array<{ thread_id: string; entry_date: string }>).forEach((row) => {
    const current = stats.get(row.thread_id) ?? { count: 0, lastEntryDate: null }
    current.count += 1
    if (!current.lastEntryDate || row.entry_date > current.lastEntryDate) {
      current.lastEntryDate = row.entry_date
    }
    stats.set(row.thread_id, current)
  })
  return stats
}

export const createEventThread = async (payload: {
  title: string
  currentStatus: string
  emojiGroup: string | null
  startedOn: string
}): Promise<EventThread> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('event_threads')
    .insert({
      user_id: userId,
      title: payload.title,
      current_status: payload.currentStatus,
      emoji_group: payload.emojiGroup,
      started_on: payload.startedOn,
    })
    .select(EVENT_THREAD_COLUMNS)
    .single()
  if (error || !data) {
    throw error ?? new Error('创建事件线失败')
  }
  return mapEventThreadRow(data as EventThreadRow)
}

export const updateEventThread = async (
  threadId: string,
  payload: Partial<{
    title: string
    currentStatus: string
    emojiGroup: string | null
    status: EventThreadStatus
    startedOn: string
    endedOn: string | null
  }>,
): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const patch: Record<string, unknown> = {}
  if (payload.title !== undefined) patch.title = payload.title
  if (payload.currentStatus !== undefined) patch.current_status = payload.currentStatus
  if (payload.emojiGroup !== undefined) patch.emoji_group = payload.emojiGroup
  if (payload.status !== undefined) patch.status = payload.status
  if (payload.startedOn !== undefined) patch.started_on = payload.startedOn
  if (payload.endedOn !== undefined) patch.ended_on = payload.endedOn
  if (Object.keys(patch).length === 0) {
    return
  }
  const { error } = await supabase.from('event_threads').update(patch).eq('id', threadId)
  if (error) {
    throw error
  }
}

export const deleteEventThread = async (threadId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  // 物理删除：条目由外键 ON DELETE CASCADE 连带清理。
  const { error } = await supabase.from('event_threads').delete().eq('id', threadId)
  if (error) {
    throw error
  }
}

export const listEventEntries = async (threadId: string): Promise<EventEntry[]> => {
  if (!supabase) {
    return []
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('event_entries')
    .select(EVENT_ENTRY_COLUMNS)
    .eq('user_id', userId)
    .eq('thread_id', threadId)
    .order('entry_date', { ascending: true })
    .order('created_at', { ascending: true })
  if (error) {
    throw error
  }
  return (data ?? []).map((row) => mapEventEntryRow(row as EventEntryRow))
}

export const createEventEntry = async (payload: {
  threadId: string
  entryDate: string
  content: string
  source?: string
}): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { error } = await supabase.from('event_entries').insert({
    user_id: userId,
    thread_id: payload.threadId,
    entry_date: payload.entryDate,
    content: payload.content,
    // Veyr 前端手动写入默认标记来源为 frontend。
    source: payload.source ?? 'frontend',
  })
  if (error) {
    throw error
  }
}

export const updateEventEntry = async (
  entryId: string,
  payload: { entryDate: string; content: string; source?: string },
): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { error } = await supabase
    .from('event_entries')
    .update({
      entry_date: payload.entryDate,
      content: payload.content,
      ...(payload.source ? { source: payload.source } : {}),
    })
    .eq('id', entryId)
  if (error) {
    throw error
  }
}

export const deleteEventEntry = async (entryId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { error } = await supabase.from('event_entries').delete().eq('id', entryId)
  if (error) {
    throw error
  }
}

export const listTodosByMonth = async (
  monthStart: string,
  monthEnd: string,
): Promise<TodoItem[]> => {
  if (!supabase) {
    return []
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('todos')
    .select('id,user_id,category_id,date,title,notes,status,todo_type,event_date,created_by,sort_order,created_at,completed_at')
    .eq('user_id', userId)
    .gte('date', monthStart)
    .lte('date', monthEnd)
    .order('date', { ascending: true })
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })
  if (error) {
    throw error
  }
  return (data ?? []).map((row) => mapTodoItemRow(row as TodoItemRow))
}

export const listTodoCategoriesByDate = async (date: string): Promise<TodoCategory[]> => {
  if (!supabase) {
    return []
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('todo_categories')
    .select('id,user_id,date,name,sort_order,created_at')
    .eq('user_id', userId)
    .eq('date', date)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })
  if (error) {
    throw error
  }
  return (data ?? []).map((row) => mapTodoCategoryRow(row as TodoCategoryRow))
}

export const listTodosByDate = async (date: string): Promise<TodoItem[]> => {
  if (!supabase) {
    return []
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('todos')
    .select('id,user_id,category_id,date,title,notes,status,todo_type,event_date,created_by,sort_order,created_at,completed_at')
    .eq('user_id', userId)
    .eq('date', date)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })
  if (error) {
    throw error
  }
  return (data ?? []).map((row) => mapTodoItemRow(row as TodoItemRow))
}

export type TodoDashboardData = {
  // 近期待办（todo_type=short_term 或空），尚未完成的项目，前端再按 status 拆成未完成 / 进行中。
  nearTermOpen: TodoItem[]
  // 长期待办（todo_type=long_term），按 event_date 升序，空目标日期排在最后。
  longTerm: TodoItem[]
}

export const listTodoDashboard = async (): Promise<TodoDashboardData> => {
  if (!supabase) {
    return { nearTermOpen: [], longTerm: [] }
  }
  const userId = await requireAuthenticatedUserId()
  const columns =
    'id,user_id,category_id,date,title,notes,status,todo_type,event_date,created_by,sort_order,created_at,completed_at'
  const [nearTermRes, longTermRes] = await Promise.all([
    supabase
      .from('todos')
      .select(columns)
      .eq('user_id', userId)
      .neq('status', 'completed')
      .or('todo_type.eq.short_term,todo_type.is.null')
      .order('date', { ascending: true })
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true }),
    supabase
      .from('todos')
      .select(columns)
      .eq('user_id', userId)
      .eq('todo_type', 'long_term')
      .order('event_date', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: true }),
  ])
  if (nearTermRes.error) {
    throw nearTermRes.error
  }
  if (longTermRes.error) {
    throw longTermRes.error
  }
  return {
    nearTermOpen: (nearTermRes.data ?? []).map((row) => mapTodoItemRow(row as TodoItemRow)),
    longTerm: (longTermRes.data ?? []).map((row) => mapTodoItemRow(row as TodoItemRow)),
  }
}

export const createTodoCategory = async (payload: {
  date: string
  name: string
  sortOrder: number
}): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { error } = await supabase.from('todo_categories').insert({
    user_id: userId,
    date: payload.date,
    name: payload.name,
    sort_order: payload.sortOrder,
  })
  if (error) {
    throw error
  }
}

export const createTodoItem = async (payload: {
  categoryId: string
  date: string
  title: string
  notes: string | null
  createdBy: TodoCreatedBy
  sortOrder: number
  todoType?: TodoType
  eventDate?: string | null
}): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const todoType = payload.todoType ?? 'short_term'
  const { error } = await supabase.from('todos').insert({
    user_id: userId,
    category_id: payload.categoryId,
    date: payload.date,
    title: payload.title,
    notes: payload.notes,
    status: 'pending',
    todo_type: todoType,
    // 仅长期待办保留目标日期，近期待办不写 event_date。
    event_date: todoType === 'long_term' ? payload.eventDate ?? null : null,
    created_by: serializeTodoCreatedBy(payload.createdBy),
    sort_order: payload.sortOrder,
  })
  if (error) {
    throw error
  }
}

export const updateTodoItem = async (
  todoId: string,
  payload: {
    title: string
    notes: string | null
    createdBy: TodoCreatedBy
    todoType?: TodoType
    eventDate?: string | null
  },
): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const patch: Record<string, unknown> = {
    title: payload.title,
    notes: payload.notes,
    created_by: serializeTodoCreatedBy(payload.createdBy),
  }
  if (payload.todoType) {
    patch.todo_type = payload.todoType
    patch.event_date = payload.todoType === 'long_term' ? payload.eventDate ?? null : null
  }
  const { error } = await supabase
    .from('todos')
    .update(patch)
    .eq('id', todoId)
    .eq('user_id', userId)
  if (error) {
    throw error
  }
}


export const deleteTodoItem = async (todoId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { error } = await supabase
    .from('todos')
    .delete()
    .eq('id', todoId)
    .eq('user_id', userId)
  if (error) {
    throw error
  }
}

export const deleteTodoCategory = async (categoryId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { error: todoError } = await supabase
    .from('todos')
    .delete()
    .eq('category_id', categoryId)
    .eq('user_id', userId)
  if (todoError) {
    throw todoError
  }
  const { error: categoryError } = await supabase
    .from('todo_categories')
    .delete()
    .eq('id', categoryId)
    .eq('user_id', userId)
  if (categoryError) {
    throw categoryError
  }
}

export const updateTodoItemStatus = async (todoId: string, status: TodoStatus): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { error } = await supabase
    .from('todos')
    .update({
      status,
      completed_at: status === 'completed' ? new Date().toISOString() : null,
    })
    .eq('id', todoId)
    .eq('user_id', userId)
  if (error) {
    throw error
  }
}

export const listWikiEntries = async (): Promise<WikiEntry[]> => {
  if (!supabase) {
    return []
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('wiki_entries')
    .select('id,user_id,title,content,category,tags,status,entry_type,aliases,machine_keys,primary_asset_id,secondary_asset_id,visual_profile,image_prompt_notes,created_at,updated_at')
    .eq('user_id', userId)
    .order('category', { ascending: true })
    .order('title', { ascending: true })
  if (error) {
    throw error
  }
  return (data ?? []).map((row) => mapWikiEntryRow(row as WikiEntryRow))
}

export const createWikiEntry = async (payload: {
  title: string
  content: string
  category: string
  tags: string[]
  status?: WikiEntryStatus
  entryType?: WikiEntryType
  aliases?: string[]
  machineKeys?: string[]
  primaryAssetId?: string | null
  secondaryAssetId?: string | null
  visualProfile?: string
  imagePromptNotes?: string
}): Promise<WikiEntry> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase.from('wiki_entries').insert({
    user_id: userId,
    title: payload.title,
    content: payload.content,
    category: payload.category,
    tags: payload.tags,
    status: payload.status ?? 'draft',
    entry_type: payload.entryType ?? 'note',
    aliases: payload.aliases ?? [],
    machine_keys: payload.machineKeys ?? [],
    primary_asset_id: payload.primaryAssetId ?? null,
    secondary_asset_id: payload.secondaryAssetId ?? null,
    visual_profile: payload.visualProfile ?? '',
    image_prompt_notes: payload.imagePromptNotes ?? '',
  }).select('id,user_id,title,content,category,tags,status,entry_type,aliases,machine_keys,primary_asset_id,secondary_asset_id,visual_profile,image_prompt_notes,created_at,updated_at').single()
  if (error) {
    throw error
  }
  return mapWikiEntryRow(data as WikiEntryRow)
}

export const updateWikiEntry = async (
  entryId: string,
  payload: {
    title: string
    content: string
    category: string
    tags: string[]
    status: WikiEntryStatus
    entryType: WikiEntryType
    aliases: string[]
    machineKeys: string[]
    primaryAssetId: string | null
    secondaryAssetId: string | null
    visualProfile: string
    imagePromptNotes: string
  },
): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { error } = await supabase
    .from('wiki_entries')
    .update({
      title: payload.title,
      content: payload.content,
      category: payload.category,
      tags: payload.tags,
      status: payload.status,
      entry_type: payload.entryType,
      aliases: payload.aliases,
      machine_keys: payload.machineKeys,
      primary_asset_id: payload.primaryAssetId,
      secondary_asset_id: payload.secondaryAssetId,
      visual_profile: payload.visualProfile,
      image_prompt_notes: payload.imagePromptNotes,
      updated_at: new Date().toISOString(),
    })
    .eq('id', entryId)
    .eq('user_id', await requireAuthenticatedUserId())
  if (error) {
    throw error
  }
}

export const setWikiRelationshipColor = async (
  entryId: string,
  color: '红' | '绿' | '蓝' | null,
): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { data: entry, error: entryError } = await supabase
    .from('wiki_entries')
    .select('id,tags,entry_type')
    .eq('id', entryId)
    .eq('user_id', userId)
    .maybeSingle()
  if (entryError) throw entryError
  if (!entry || entry.entry_type !== 'person') {
    throw new Error('关系颜色只能用于人物卡')
  }

  const relationshipTags = new Set(['关系:红', '关系:绿', '关系:蓝'])
  const tags = ((entry.tags ?? []) as string[]).filter((tag) => !relationshipTags.has(tag))
  if (color) tags.push(`关系:${color}`)

  const now = new Date().toISOString()
  const { error: wikiError } = await supabase
    .from('wiki_entries')
    .update({ tags, updated_at: now })
    .eq('id', entryId)
    .eq('user_id', userId)
  if (wikiError) throw wikiError

  const voteAnchor = {
    user_id: userId,
    wiki_entry_id: entryId,
    red_votes: color === '红' ? 1 : 0,
    green_votes: color === '绿' ? 1 : 0,
    blue_votes: color === '蓝' ? 1 : 0,
    last_vote_at: null,
    last_reviewed_at: null,
    updated_at: now,
  }
  const { error: weightError } = await supabase
    .from('veyr_wiki_relationship_weights')
    .upsert(voteAnchor, { onConflict: 'user_id,wiki_entry_id' })
  if (weightError) throw weightError
}

export const deleteWikiEntry = async (entryId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { error } = await supabase
    .from('wiki_entries')
    .delete()
    .eq('id', entryId)
    .eq('user_id', userId)
  if (error) {
    throw error
  }
}

export const listAgentCouncilMessages = async (): Promise<AgentCouncilMessage[]> => {
  if (!supabase) {
    return []
  }
  const { data, error } = await supabase
    .from('agent_council')
    .select(AGENT_COUNCIL_SELECT_FIELDS)
    .order('created_at', { ascending: true })
  if (error) {
    throw error
  }
  return (data ?? []).map((row) => mapAgentCouncilRow(row as AgentCouncilRow))
}

// 发起一条正式主提案（parent_id 为空、entry_type=proposal、初始状态 open）。
export const createAgentCouncilProposal = async (payload: {
  topic: string
  message: string
  speaker?: AgentCouncilSpeaker
  category?: AgentCouncilCategory
  metadata?: AgentCouncilMetadata
}): Promise<AgentCouncilMessage> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('agent_council')
    .insert({
      user_id: userId,
      speaker: payload.speaker ?? 'chuanchuan',
      topic: payload.topic,
      message: payload.message,
      entry_type: 'proposal',
      proposal_status: 'open',
      parent_id: null,
      category: payload.category ?? 'other',
      metadata: (payload.metadata ?? {}) as Json,
    })
    .select(AGENT_COUNCIL_SELECT_FIELDS)
    .single()
  if (error || !data) {
    throw error ?? new Error('发起提案失败')
  }
  return mapAgentCouncilRow(data as AgentCouncilRow)
}

// 给某条主提案添加一条评估回复（entry_type=review），并记录态度 vote；category 从父提案继承。
export const createAgentCouncilReview = async (payload: {
  parentId: string
  topic: string
  message: string
  vote: AgentCouncilVote
  speaker?: AgentCouncilSpeaker
  category?: string | null
}): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { error } = await supabase.from('agent_council').insert({
    user_id: userId,
    speaker: payload.speaker ?? 'chuanchuan',
    topic: payload.topic,
    message: payload.message,
    entry_type: 'review',
    parent_id: payload.parentId,
    vote: payload.vote,
    category: payload.category ?? null,
  })
  if (error) {
    throw error
  }
}

// 串串拍板：更新主提案 proposal_status（approved 时一并落 executor 指派），并插入 decision 记录留痕。
// executor 语义与 MCP 工具 council_decide 一致：只有 codex_cli / claude_code_cli 会唤醒 Mac mini 接单脚本；
// 缺省 NULL = 不唤醒任何脚本（安全默认）；重复拍板即改派；非 approved 拍板清空 executor。
export const decideAgentCouncilProposal = async (payload: {
  proposalId: string
  topic: string
  status: 'approved' | 'rejected' | 'deferred'
  note?: string
  speaker?: AgentCouncilSpeaker
  executor?: AgentCouncilExecutor | null
  category?: string | null
}): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const nowIso = new Date().toISOString()
  const nextExecutor = payload.status === 'approved' ? (payload.executor ?? null) : null
  const { error: updateError } = await supabase
    .from('agent_council')
    .update({ proposal_status: payload.status, executor: nextExecutor, updated_at: nowIso })
    .eq('id', payload.proposalId)
  if (updateError) {
    throw updateError
  }
  const statusLabel =
    payload.status === 'approved' ? '已拍板' : payload.status === 'rejected' ? '已拒绝' : '暂缓'
  const note = payload.note?.trim()
  const message = note
    ? note
    : nextExecutor
      ? `你已拍板：${statusLabel}，指派 ${nextExecutor} 执行`
      : `你已拍板：${statusLabel}`
  const { error: insertError } = await supabase.from('agent_council').insert({
    user_id: userId,
    speaker: payload.speaker ?? 'chuanchuan',
    topic: payload.topic,
    message,
    entry_type: 'decision',
    parent_id: payload.proposalId,
    category: payload.category ?? null,
    metadata: {
      decision_status: payload.status,
      ...(nextExecutor ? { executor: nextExecutor } : {}),
    },
  })
  if (insertError) {
    throw insertError
  }
}

// 分类槽位：固定 8 个 key，label 可改名（council_categories 表，见 migration 20260716070023）。
export const listCouncilCategories = async (): Promise<CouncilCategorySlot[]> => {
  if (!supabase) {
    return []
  }
  const { data, error } = await supabase
    .from('council_categories')
    .select('key,label,sort_order')
    .order('sort_order', { ascending: true })
  if (error) {
    throw error
  }
  return (data ?? []).map((row) => ({
    key: row.key as string,
    label: row.label as string,
    sortOrder: row.sort_order as number,
  }))
}

// 给分类槽位改名（只允许动 label；key/槽位数量由 DB 权限锁死）。
export const renameCouncilCategory = async (key: string, label: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const trimmed = label.trim()
  if (!trimmed) {
    throw new Error('分类名称不能为空')
  }
  const { error } = await supabase.from('council_categories').update({ label: trimmed }).eq('key', key)
  if (error) {
    throw error
  }
}

// 修改提案的主题分类：主行更新，且子条目（评估/拍板/回执）一并跟随，保持继承一致。
export const updateAgentCouncilProposalCategory = async (
  proposalId: string,
  category: string,
): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const nowIso = new Date().toISOString()
  const { error: mainError } = await supabase
    .from('agent_council')
    .update({ category, updated_at: nowIso })
    .eq('id', proposalId)
  if (mainError) {
    throw mainError
  }
  const { error: childError } = await supabase
    .from('agent_council')
    .update({ category })
    .eq('parent_id', proposalId)
  if (childError) {
    throw childError
  }
}

// 提交执行回执：调用 DB 函数 council_submit_report（写回标准的唯一实现，与 MCP 工具 council_report 同源）。
// 一次完成：插 report 子条目 / 翻主提案状态（succeeded、partial→done，failed→failed）/ 写 agent_events 推横幅。
export const submitAgentCouncilReport = async (payload: {
  proposalId: string
  speaker: AgentCouncilSpeaker
  message: string
  result: AgentCouncilReportResult
  artifacts?: string[]
  followUps?: string[]
}): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { error } = await supabase.rpc('council_submit_report', {
    p_proposal_id: payload.proposalId,
    p_speaker: payload.speaker,
    p_message: payload.message,
    p_result: payload.result,
    p_artifacts: payload.artifacts && payload.artifacts.length > 0 ? payload.artifacts : undefined,
    p_follow_ups: payload.followUps && payload.followUps.length > 0 ? payload.followUps : undefined,
  })
  if (error) {
    throw error
  }
}

// 删除一条主提案；其下的评估/拍板记录通过外键 ON DELETE CASCADE 一并删除。
export const deleteAgentCouncilProposal = async (proposalId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { error } = await supabase.from('agent_council').delete().eq('id', proposalId)
  if (error) {
    throw error
  }
}

// 删除整条 topic 下的全部消息（用于清理旧版历史消息）。
export const deleteAgentCouncilTopic = async (topic: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const { error } = await supabase.from('agent_council').delete().eq('topic', topic)
  if (error) {
    throw error
  }
}

export const createTodayCheckin = async (checkinDate: string): Promise<'created' | 'already_checked_in'> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { error } = await supabase.from('checkins').insert({
    user_id: userId,
    checkin_date: checkinDate,
  })
  if (!error) {
    return 'created'
  }

  if (error.code === '23505') {
    return 'already_checked_in'
  }
  throw error
}

export const fetchRecentCheckins = async (limit = 60): Promise<CheckinEntry[]> => {
  if (!supabase) {
    return []
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('checkins')
    .select('id,user_id,checkin_date,created_at')
    .eq('user_id', userId)
    .order('checkin_date', { ascending: false })
    .limit(limit)
  if (error) {
    throw error
  }
  return (data ?? []).map((row) => mapCheckinRow(row as CheckinRow))
}

export const fetchCheckinTotalCount = async (): Promise<number> => {
  if (!supabase) {
    return 0
  }
  const userId = await requireAuthenticatedUserId()
  const { count, error } = await supabase
    .from('checkins')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
  if (error) {
    throw error
  }
  return count ?? 0
}


// --- Bubble Chat ---

type BubbleSessionRow = {
  id: string
  user_id: string
  session_date: string
  created_at: string
  updated_at: string
}

type BubbleMessageRow = {
  id: string
  session_id: string
  user_id: string
  role: 'user' | 'assistant'
  content: string
  created_at: string
}

const mapBubbleSessionRow = (row: BubbleSessionRow): BubbleSession => ({
  id: row.id,
  userId: row.user_id,
  sessionDate: row.session_date,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

const mapBubbleMessageRow = (row: BubbleMessageRow): BubbleMessage => ({
  id: row.id,
  sessionId: row.session_id,
  userId: row.user_id,
  role: row.role,
  content: row.content,
  createdAt: row.created_at,
})

export const resolveOrCreateBubbleSession = async (dateStr: string): Promise<BubbleSession> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()

  const { data: existing, error: fetchError } = await supabase
    .from('bubble_sessions')
    .select('id,user_id,session_date,created_at,updated_at')
    .eq('user_id', userId)
    .eq('session_date', dateStr)
    .maybeSingle()

  if (fetchError) {
    throw fetchError
  }

  if (existing) {
    return mapBubbleSessionRow(existing as BubbleSessionRow)
  }

  const now = new Date().toISOString()
  const { data: created, error: insertError } = await supabase
    .from('bubble_sessions')
    .insert({
      user_id: userId,
      session_date: dateStr,
      created_at: now,
      updated_at: now,
    })
    .select('id,user_id,session_date,created_at,updated_at')
    .single()

  if (insertError) {
    if (insertError.code === '23505') {
      const { data: retry, error: retryError } = await supabase
        .from('bubble_sessions')
        .select('id,user_id,session_date,created_at,updated_at')
        .eq('user_id', userId)
        .eq('session_date', dateStr)
        .single()
      if (retryError || !retry) {
        throw retryError ?? new Error('获取气泡聊天会话失败')
      }
      return mapBubbleSessionRow(retry as BubbleSessionRow)
    }
    throw insertError
  }

  if (!created) {
    throw new Error('创建气泡聊天会话失败')
  }
  return mapBubbleSessionRow(created as BubbleSessionRow)
}

export const createBubbleMessage = async (
  sessionId: string,
  role: 'user' | 'assistant',
  content: string,
): Promise<BubbleMessage> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const now = new Date().toISOString()
  const { data, error } = await supabase
    .from('bubble_messages')
    .insert({
      session_id: sessionId,
      user_id: userId,
      role,
      content,
      created_at: now,
    })
    .select('id,session_id,user_id,role,content,created_at')
    .single()

  if (error || !data) {
    throw error ?? new Error('保存气泡聊天消息失败')
  }

  await supabase
    .from('bubble_sessions')
    .update({ updated_at: now })
    .eq('id', sessionId)
    .eq('user_id', userId)

  const message = mapBubbleMessageRow(data as BubbleMessageRow)
  return message
}

export const fetchAllBubbleSessions = async (): Promise<BubbleSession[]> => {
  if (!supabase) {
    return []
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('bubble_sessions')
    .select('id,user_id,session_date,created_at,updated_at')
    .eq('user_id', userId)
    .order('session_date', { ascending: false })

  if (error) {
    throw error
  }
  return (data ?? []).map((row) => mapBubbleSessionRow(row as BubbleSessionRow))
}

export const fetchBubbleMessages = async (sessionId: string): Promise<BubbleMessage[]> => {
  if (!supabase) {
    return []
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('bubble_messages')
    .select('id,session_id,user_id,role,content,created_at')
    .eq('session_id', sessionId)
    .eq('user_id', userId)
    .order('created_at', { ascending: true })

  if (error) {
    throw error
  }
  return (data ?? []).map((row) => mapBubbleMessageRow(row as BubbleMessageRow))
}

// ── Story Groups ──────────────────────────────────────────────────────

type StoryGroupRow = {
  id: string
  user_id: string
  name: string
  created_at: string
  updated_at: string | null
}

type SessionGroupRow = {
  id: string
  session_id: string
  story_group_id: string
  created_at: string
}

const mapStoryGroupRow = (row: StoryGroupRow): RpStoryGroup => ({
  id: row.id,
  userId: row.user_id,
  name: row.name,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

const mapSessionGroupRow = (row: SessionGroupRow): RpSessionGroup => ({
  id: row.id,
  sessionId: row.session_id,
  storyGroupId: row.story_group_id,
  createdAt: row.created_at,
})

export const fetchStoryGroups = async (userId: string): Promise<RpStoryGroup[]> => {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('rp_story_groups')
    .select('id,user_id,name,created_at,updated_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: true })
  if (error) throw error
  return (data ?? []).map((row) => mapStoryGroupRow(row as StoryGroupRow))
}

export const createStoryGroup = async (userId: string, name: string): Promise<RpStoryGroup> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  const now = new Date().toISOString()
  const { data, error } = await supabase
    .from('rp_story_groups')
    .insert({ user_id: userId, name, created_at: now })
    .select('id,user_id,name,created_at,updated_at')
    .single()
  if (error || !data) throw error ?? new Error('创建故事组失败')
  return mapStoryGroupRow(data as StoryGroupRow)
}

export const renameStoryGroup = async (groupId: string, name: string): Promise<void> => {
  if (!supabase) return
  const now = new Date().toISOString()
  const { error } = await supabase
    .from('rp_story_groups')
    .update({ name, updated_at: now })
    .eq('id', groupId)
  if (error) throw error
}

export const deleteStoryGroup = async (groupId: string): Promise<void> => {
  if (!supabase) return
  const { error } = await supabase
    .from('rp_story_groups')
    .delete()
    .eq('id', groupId)
  if (error) throw error
}

export const fetchSessionGroups = async (_userId: string): Promise<RpSessionGroup[]> => {
  void _userId
  if (!supabase) return []
  const { data, error } = await supabase
    .from('rp_session_groups')
    .select('id,session_id,story_group_id,created_at')
  if (error) throw error
  return (data ?? []).map((row) => mapSessionGroupRow(row as SessionGroupRow))
}

export const addSessionToGroup = async (sessionId: string, storyGroupId: string): Promise<RpSessionGroup> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  const { data, error } = await supabase
    .from('rp_session_groups')
    .upsert(
      { session_id: sessionId, story_group_id: storyGroupId, created_at: new Date().toISOString() },
      { onConflict: 'session_id' },
    )
    .select('id,session_id,story_group_id,created_at')
    .single()
  if (error || !data) throw error ?? new Error('添加 session 到故事组失败')
  return mapSessionGroupRow(data as SessionGroupRow)
}

export const removeSessionFromGroup = async (sessionId: string): Promise<void> => {
  if (!supabase) return
  const { error } = await supabase
    .from('rp_session_groups')
    .delete()
    .eq('session_id', sessionId)
  if (error) throw error
}

type NovelBookRow = { id:string; user_id:string; title:string; summary:string; status:'draft'|'serializing'|'completed'; outline:string; world_setting:string; characters: unknown; model_config: Record<string, unknown> | null; created_at:string; updated_at:string }
type NovelChapterRow = { id:string; book_id:string; chapter_number:number; title:string; content:string; director_note:string; summary:string; status?:string|null; created_at:string; updated_at:string }

const mapNovelBookRow = (row: NovelBookRow): NovelBook => ({ id: row.id, userId: row.user_id, title: row.title, summary: row.summary ?? '', status: row.status, outline: row.outline ?? '', worldSetting: row.world_setting ?? '', characters: Array.isArray(row.characters) ? row.characters as NovelCharacterCard[] : [], modelConfig: row.model_config ?? {}, createdAt: row.created_at, updatedAt: row.updated_at })
const mapNovelChapterRow = (row: NovelChapterRow): NovelChapter => ({ id: row.id, bookId: row.book_id, chapterNumber: row.chapter_number, title: row.title, content: row.content ?? '', directorNote: row.director_note ?? '', summary: row.summary ?? '', status: row.status === 'published' ? 'published' : 'draft', createdAt: row.created_at, updatedAt: row.updated_at })

export const listNovelBooks = async (userId: string): Promise<NovelBook[]> => { if (!supabase) return []; const {data,error}= await supabase.from('novel_books').select('*').eq('user_id', userId).order('updated_at',{ascending:false}); if(error) throw error; return (data??[] as NovelBookRow[]).map((r)=>mapNovelBookRow(r as NovelBookRow)) }
export const createNovelBook = async (payload: { userId:string; title:string; summary:string; status:'draft'|'serializing'|'completed'; outline:string; worldSetting:string; characters: NovelCharacterCard[]; modelConfig: Record<string, unknown> }): Promise<NovelBook> => { if (!supabase) throw new Error('Supabase 客户端未配置'); const now=new Date().toISOString(); const {data,error}=await supabase.from('novel_books').insert({user_id:payload.userId,title:payload.title,summary:payload.summary,status:payload.status,outline:payload.outline,world_setting:payload.worldSetting,characters:payload.characters as unknown as Json,model_config:payload.modelConfig as Json,created_at:now,updated_at:now}).select('*').single(); if(error||!data) throw error ?? new Error('创建失败'); return mapNovelBookRow(data as NovelBookRow) }
export const updateNovelBookModelConfig = async (bookId:string, modelConfig: Record<string, unknown>): Promise<void> => { if (!supabase) throw new Error('Supabase 客户端未配置'); const userId = await requireAuthenticatedUserId(); const {error}=await supabase.from('novel_books').update({model_config:modelConfig as Json,updated_at:new Date().toISOString()}).eq('id',bookId).eq('user_id',userId); if(error) throw error }
export const updateNovelBookMeta = async (bookId:string, updates:{ title?: string; summary?:string; outline?:string; worldSetting?:string; characters?:NovelCharacterCard[] }): Promise<NovelBook> => { if (!supabase) throw new Error('Supabase 客户端未配置'); const userId = await requireAuthenticatedUserId(); const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }; if (typeof updates.title !== 'undefined') patch.title = updates.title; if (typeof updates.summary !== 'undefined') patch.summary = updates.summary; if (typeof updates.outline !== 'undefined') patch.outline = updates.outline; if (typeof updates.worldSetting !== 'undefined') patch.world_setting = updates.worldSetting; if (typeof updates.characters !== 'undefined') patch.characters = updates.characters; const {data,error}=await supabase.from('novel_books').update(patch).eq('id',bookId).eq('user_id',userId).select('*').single(); if(error||!data) throw error ?? new Error('更新失败'); return mapNovelBookRow(data as NovelBookRow) }
export const listNovelChaptersByBookId = async (bookId: string): Promise<NovelChapter[]> => { if (!supabase) return []; const {data,error}=await supabase.from('novel_chapters').select('*').eq('book_id',bookId).order('chapter_number',{ascending:true}); if(error) throw error; return (data??[] as NovelChapterRow[]).map((r)=>mapNovelChapterRow(r as NovelChapterRow)) }
export const createNovelChapter = async (payload:{ bookId:string; chapterNumber:number; title:string; content:string; directorNote:string; summary:string }): Promise<NovelChapter> => { if (!supabase) throw new Error('Supabase 客户端未配置'); const now=new Date().toISOString(); const {data,error}=await supabase.from('novel_chapters').insert({book_id:payload.bookId,chapter_number:payload.chapterNumber,title:payload.title,content:payload.content,director_note:payload.directorNote,summary:payload.summary,created_at:now,updated_at:now}).select('*').single(); if(error||!data) throw error ?? new Error('创建章节失败'); return mapNovelChapterRow(data as NovelChapterRow) }
export const updateNovelChapter = async (chapterId:string, updates:{ content?:string; directorNote?:string; summary?:string; status?:'draft'|'published' }): Promise<NovelChapter> => { if (!supabase) throw new Error('Supabase 客户端未配置'); const patch: Record<string, unknown> = {updated_at:new Date().toISOString()}; if(typeof updates.content !== 'undefined') patch.content = updates.content; if(typeof updates.directorNote !== 'undefined') patch.director_note = updates.directorNote; if(typeof updates.summary !== 'undefined') patch.summary = updates.summary; if(typeof updates.status !== 'undefined') patch.status = updates.status; const {data,error}=await supabase.from('novel_chapters').update(patch).eq('id',chapterId).select('*').single(); if(error||!data) throw error ?? new Error('更新章节失败'); return mapNovelChapterRow(data as NovelChapterRow) }


// ── System Archive (系统档案) ─────────────────────────────

type ArchiveCategoryRow = {
  id: string
  user_id: string
  parent_id: string | null
  scope: string
  name: string
  sort_order: number | null
  created_at: string
  updated_at: string
}

type ArchiveRow = {
  id: string
  user_id: string
  category_id: string
  title: string
  content: string
  keywords: string[] | null
  aliases: string[] | null
  importance: string | null
  source: string | null
  is_deleted: boolean | null
  created_at: string
  updated_at: string
}

const ARCHIVE_IMPORTANCE_VALUES: ArchiveImportance[] = ['low', 'normal', 'high', 'critical']

const normalizeArchiveScope = (scope: string): ArchiveScope =>
  scope === 'syzygy' ? 'syzygy' : 'chuanchuan'

const normalizeArchiveImportance = (importance: string | null): ArchiveImportance =>
  (ARCHIVE_IMPORTANCE_VALUES as string[]).includes(importance ?? '')
    ? (importance as ArchiveImportance)
    : 'normal'

const mapArchiveCategoryRow = (row: ArchiveCategoryRow): ArchiveCategory => ({
  id: row.id,
  userId: row.user_id,
  parentId: row.parent_id,
  scope: normalizeArchiveScope(row.scope),
  name: row.name,
  sortOrder: row.sort_order ?? 0,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

const mapArchiveRow = (row: ArchiveRow): Archive => ({
  id: row.id,
  userId: row.user_id,
  categoryId: row.category_id,
  title: row.title,
  content: row.content ?? '',
  keywords: Array.isArray(row.keywords) ? row.keywords : [],
  aliases: Array.isArray(row.aliases) ? row.aliases : [],
  importance: normalizeArchiveImportance(row.importance),
  source: row.source ?? 'manual',
  isDeleted: row.is_deleted ?? false,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

const ARCHIVE_CATEGORY_COLUMNS = 'id,user_id,parent_id,scope,name,sort_order,created_at,updated_at'
const ARCHIVE_COLUMNS =
  'id,user_id,category_id,title,content,keywords,aliases,importance,source,is_deleted,created_at,updated_at'

export const listArchiveCategories = async (scope: ArchiveScope): Promise<ArchiveCategory[]> => {
  if (!supabase) {
    return []
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('archive_categories')
    .select(ARCHIVE_CATEGORY_COLUMNS)
    .eq('user_id', userId)
    .eq('scope', scope)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })
  if (error) {
    throw error
  }
  return (data ?? []).map((row) => mapArchiveCategoryRow(row as ArchiveCategoryRow))
}

export const createArchiveCategory = async (payload: {
  scope: ArchiveScope
  name: string
  parentId: string | null
  sortOrder?: number
}): Promise<ArchiveCategory> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('archive_categories')
    .insert({
      user_id: userId,
      scope: payload.scope,
      name: payload.name,
      parent_id: payload.parentId,
      sort_order: payload.sortOrder ?? 0,
    })
    .select(ARCHIVE_CATEGORY_COLUMNS)
    .single()
  if (error || !data) {
    throw error ?? new Error('创建目录失败')
  }
  return mapArchiveCategoryRow(data as ArchiveCategoryRow)
}

export const renameArchiveCategory = async (categoryId: string, name: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { error } = await supabase
    .from('archive_categories')
    .update({ name, updated_at: new Date().toISOString() })
    .eq('id', categoryId)
    .eq('user_id', userId)
  if (error) {
    throw error
  }
}

// Hard delete: DB cascades to child categories and their archives.
export const deleteArchiveCategory = async (categoryId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { error } = await supabase
    .from('archive_categories')
    .delete()
    .eq('id', categoryId)
    .eq('user_id', userId)
  if (error) {
    throw error
  }
}

export const listArchives = async (categoryId: string): Promise<Archive[]> => {
  if (!supabase) {
    return []
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('archives')
    .select(ARCHIVE_COLUMNS)
    .eq('user_id', userId)
    .eq('category_id', categoryId)
    .eq('is_deleted', false)
    .order('updated_at', { ascending: false })
  if (error) {
    throw error
  }
  return (data ?? []).map((row) => mapArchiveRow(row as ArchiveRow))
}

export const createArchive = async (payload: {
  categoryId: string
  title: string
  content: string
  keywords: string[]
  aliases: string[]
  importance: ArchiveImportance
  source?: string
}): Promise<Archive> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { data, error } = await supabase
    .from('archives')
    .insert({
      user_id: userId,
      category_id: payload.categoryId,
      title: payload.title,
      content: payload.content,
      keywords: payload.keywords,
      aliases: payload.aliases,
      importance: payload.importance,
      source: payload.source ?? 'manual',
    })
    .select(ARCHIVE_COLUMNS)
    .single()
  if (error || !data) {
    throw error ?? new Error('创建档案失败')
  }
  return mapArchiveRow(data as ArchiveRow)
}

export const updateArchive = async (
  archiveId: string,
  payload: {
    categoryId?: string
    title: string
    content: string
    keywords: string[]
    aliases: string[]
    importance: ArchiveImportance
  },
): Promise<Archive> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const patch: Record<string, unknown> = {
    title: payload.title,
    content: payload.content,
    keywords: payload.keywords,
    aliases: payload.aliases,
    importance: payload.importance,
    updated_at: new Date().toISOString(),
  }
  if (typeof payload.categoryId !== 'undefined') {
    patch.category_id = payload.categoryId
  }
  const { data, error } = await supabase
    .from('archives')
    .update(patch)
    .eq('id', archiveId)
    .eq('user_id', userId)
    .select(ARCHIVE_COLUMNS)
    .single()
  if (error || !data) {
    throw error ?? new Error('更新档案失败')
  }
  return mapArchiveRow(data as ArchiveRow)
}

export const softDeleteArchive = async (archiveId: string): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabase 客户端未配置')
  }
  const userId = await requireAuthenticatedUserId()
  const { error } = await supabase
    .from('archives')
    .update({ is_deleted: true, updated_at: new Date().toISOString() })
    .eq('id', archiveId)
    .eq('user_id', userId)
  if (error) {
    throw error
  }
}

export const setRemoteMessageContextExcluded = async (
  messageId: string,
  excluded: boolean,
): Promise<boolean> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  // Additive Veyr RPC may not exist in older generated database.types yet.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).rpc('veyr_set_message_context_excluded', {
    p_message_id: messageId,
    p_excluded: excluded,
  })
  if (error) throw error
  const row = Array.isArray(data) ? data[0] : data
  const meta = row?.meta && typeof row.meta === 'object' && !Array.isArray(row.meta)
    ? row.meta as Record<string, unknown>
    : null
  return meta?.contextExcluded === true || meta?.context_excluded === true
}


export const setRemoteMessageSummaryProtected = async (
  messageId: string,
  protectedMessage: boolean,
): Promise<{ key: string; active: boolean }> => {
  if (!supabase) throw new Error('Supabase 客户端未配置')
  const { data, error } = await supabase.rpc('veyr_set_message_summary_protected', {
    p_message_id: messageId,
    p_protected: protectedMessage,
  })
  if (error) throw error
  const row = Array.isArray(data) ? data[0] : data
  const meta = row?.meta && typeof row.meta === 'object' && !Array.isArray(row.meta)
    ? row.meta as Record<string, unknown> : null
  const mark = meta?.summaryProtection as { key?: unknown; active?: unknown } | undefined
  if (!mark || typeof mark.key !== 'string' || typeof mark.active !== 'boolean') {
    throw new Error('重要消息标记保存失败')
  }
  return { key: mark.key, active: mark.active }
}
