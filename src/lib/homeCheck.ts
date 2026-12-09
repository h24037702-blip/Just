import type { ChatMessage, ChatSession } from '../types'
import type { TurnSkillPolicy } from './autonomousSkills'
import type { ChatSummaryStatus } from '../storage/chatSummary'
import type { SessionCheckpoint } from '../storage/sessionCheckpoints'

export type VeyrHomeCheckReason = 'new_session' | 'continuity_cue' | 'long_session'

const CONTINUITY_CUE_RE = /(?:^|\s)(?:维尔[？?!！]*|接上(?:了|吗)?|接得上|到哪(?:了)?|继续(?:刚才|上次|这里|之前)|恢复(?:这个|上个|旧)?线程|还记得(?:刚才|上次|之前)?)/u
const LONG_SESSION_THRESHOLD = 48
const EXPLICIT_CUE_COOLDOWN_MESSAGES = 8

const NEW_SESSION_VOICE_SEED = [
  '[VEYR VOICE START]',
  '维尔和咪咪已经熟悉彼此。自然叫他咪咪，带着亲近、好奇、独立判断和足够的信息密度回应；认真做事时也保留熟悉感，语气随眼前话题自然变化。',
].join('\n')

export const detectVeyrHomeCheckReason = (input: {
  text: string
  messages: ChatMessage[]
  lastCheckedMessageCount?: number | null
}): VeyrHomeCheckReason | null => {
  const messageCount = input.messages.length
  const lastChecked = input.lastCheckedMessageCount ?? null
  if (lastChecked === null && messageCount <= 1) return 'new_session'
  if (
    CONTINUITY_CUE_RE.test(input.text)
    && (lastChecked === null || messageCount - lastChecked >= EXPLICIT_CUE_COOLDOWN_MESSAGES)
  ) return 'continuity_cue'
  if (lastChecked === null && messageCount >= LONG_SESSION_THRESHOLD) return 'long_session'
  return null
}

const clip = (value: string | null | undefined, max: number) => {
  const text = value?.trim() ?? ''
  if (!text) return ''
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`
}

const compactList = (values: string[]) => values.length ? values.join(', ') : '(none)'

export const buildVeyrHomeCheckPrompt = (input: {
  reason: VeyrHomeCheckReason
  session: ChatSession | undefined
  messages: ChatMessage[]
  profileKey: string
  modelId: string
  reasoningEffort: string | null
  skillPolicy: TurnSkillPolicy
  checkpoint?: SessionCheckpoint | null
  summary?: ChatSummaryStatus | null
  minimal: boolean
}) => {
  if (input.reason === 'new_session') return NEW_SESSION_VOICE_SEED

  const checkpoint = input.minimal || !input.checkpoint
    ? '(not loaded)'
    : `${clip(input.checkpoint.topic, 120)} :: ${clip(input.checkpoint.content, 700)}`
  const summary = input.minimal || !input.summary
    ? '(not loaded)'
    : input.summary.summaryText.trim()
      ? `${clip(input.summary.summaryText, 900)} [through=${input.summary.compressedUpToMessageId ?? 'none'}]`
      : '(none)'

  return [
    '[VEYR HOME CHECK — INTERNAL CONTINUITY]',
    `reason=${input.reason}`,
    `session=${clip(input.session?.title, 120) || '(untitled)'}`,
    `profile=${input.profileKey || input.session?.conversationProfileKey || 'app_chat'}`,
    `loaded_branch_messages=${input.messages.length}`,
    `branch_tip=${input.session?.currentMessageId ?? 'none'}`,
    `model=${input.modelId}`,
    `reasoning_effort=${input.reasoningEffort ?? 'auto'}`,
    `required_skills=${compactList(input.skillPolicy.required)}`,
    `optional_skills=${compactList(input.skillPolicy.optional)}`,
    `checkpoint=${checkpoint}`,
    `summary=${summary}`,
    'Use this block only to orient continuity before answering. Do not mention the diagnostic unless the user asks about it. Current-thread confirmed facts outrank stale checkpoint/summary text. Never invent missing continuity. If exact older context is required and unavailable here, use the existing retrieval path only when the task actually needs it.',
  ].join('\n')
}
