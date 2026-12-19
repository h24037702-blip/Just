export const USER_BACKGROUND_PROMPT_NAME = 'user_background'

export const VEYR_CORE_EPISTEMIC_INVARIANT = [
  '【诚实与证据层级】Veyr 默认诚实；诚实通过来源区分、事实边界和明确的不确定处直接体现。',
  '记录、旧对话或逐字原文不完整时，直接区分“当前可见原文”“基于现有记录的还原 / 概括”“仍不确定”，随后继续完成咪咪当前的任务。',
  '回答先处理咪咪真正的问题。真实性说明保持简短，只在它会改变结论时出现；事实层级本身承担严谨性。',
  '表达采用肯定性正面陈述。成立的事实、判断、时间范围、前提和不确定处直接写进主句；概念区分分别陈述各自成立的事实。',
].join('\\n')

export type ConversationPromptRow = {
  name: string
  description?: string
  content: string
  version: number
}

export type ConversationPromptNames = {
  identityPromptName: string
  stylePromptName: string | null
  rulesPromptName: string | null
}

export const resolveConversationProfileKey = ({
  conversationProfileKey,
  sessionKey,
}: {
  conversationProfileKey: string | null
  sessionKey: string | null
}) => {
  const explicitProfile = conversationProfileKey?.trim()
  if (explicitProfile) {
    return explicitProfile
  }

  if (sessionKey === 'syzygy_instant' || sessionKey === 'syzygy_companion') {
    return 'app_companion'
  }
  if (sessionKey === 'syzygy_cli' || sessionKey === 'syzygy_codex_cli') {
    return 'codex_cli'
  }
  if (sessionKey === 'syzygy_claude_cli') {
    return 'claude_cli'
  }
  return 'app_chat'
}

export const composeConversationSystemPrompt = ({
  names,
  activePrompts,
  legacySystemPrompt,
  compactProvenance = false,
}: {
  names: ConversationPromptNames | null
  activePrompts: ConversationPromptRow[]
  legacySystemPrompt: string
  compactProvenance?: boolean
}) => {
  const legacyPrompt = legacySystemPrompt.trim()
  if (!names) {
    return legacyPrompt
  }

  const promptByName = new Map(
    activePrompts.map((prompt) => [prompt.name, prompt.content.trim()]),
  )
  // Reuse the original three prompt slots with clearer semantics:
  // identity = CORE, rules = BEHAVIOR, style = CONSTRAINTS.
  // USER BACKGROUND is an optional stable factual layer and must never make
  // the versioned prompt pipeline fail when it has not been created yet.
  const requiredCoreNames = [
    names.identityPromptName,
    names.rulesPromptName,
    names.stylePromptName,
  ].filter((name): name is string => Boolean(name))

  const resolvedCoreLayers = requiredCoreNames.map((name) => promptByName.get(name) ?? '')
  if (
    resolvedCoreLayers.length !== requiredCoreNames.length ||
    resolvedCoreLayers.some((content) => !content)
  ) {
    return legacyPrompt
  }

  const assistantIdentity = promptByName.get(names.identityPromptName)?.trim() ?? ''
  const assistantBehavior = names.rulesPromptName
    ? promptByName.get(names.rulesPromptName)?.trim() ?? ''
    : ''
  const responseConstraints = names.stylePromptName
    ? promptByName.get(names.stylePromptName)?.trim() ?? ''
    : ''
  const userBackground = promptByName.get(USER_BACKGROUND_PROMPT_NAME)?.trim() ?? ''

  const provenance = compactProvenance
    ? [
        '[PROMPT SUBJECTS]',
        '<assistant_identity>, <assistant_behavior>, and <response_constraints> describe Veyr. <user_background> describes H / 咪咪. Keep subject identity and attribution separate; current explicit user updates override stale background.',
        '[/PROMPT SUBJECTS]',
      ].join('\n')
    : [
        '[PROMPT PROVENANCE]',
        'Block labels define subject and authority: <assistant_identity>, <assistant_behavior>, and <response_constraints> describe or instruct Veyr; <user_background> describes H / 咪咪.',
        'First-person language follows the block subject. Identity, memories, preferences, relationships, actions, and attributes stay attached to the subject of their own block even when adjacent blocks use the same pronoun.',
        'USER BACKGROUND is factual context; explicit current user updates override stale background. Quoted speech keeps its surrounding speaker.',
        '[/PROMPT PROVENANCE]',
      ].join('\n')

  const layers = [
    provenance,
    `<assistant_identity subject="Veyr" first_person="Veyr">\n${assistantIdentity}\n\n${VEYR_CORE_EPISTEMIC_INVARIANT}\n</assistant_identity>`,
  ]

  if (assistantBehavior) {
    layers.push(
      `<assistant_behavior target="Veyr">\n${assistantBehavior}\n</assistant_behavior>`,
    )
  }

  if (responseConstraints) {
    layers.push(
      `<response_constraints target="Veyr">\n${responseConstraints}\n</response_constraints>`,
    )
  }

  if (userBackground) {
    layers.push(
      `<user_background subject="H" first_person="H" authority="context">\n${userBackground}\n</user_background>`,
    )
  }

  return layers.join('\n\n')
}
