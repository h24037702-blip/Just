export const USER_BACKGROUND_PROMPT_NAME = 'user_background'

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
}: {
  names: ConversationPromptNames | null
  activePrompts: ConversationPromptRow[]
  legacySystemPrompt: string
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

  const userBackground = promptByName.get(USER_BACKGROUND_PROMPT_NAME)?.trim() ?? ''
  const backgroundLayer = userBackground
    ? [
        '[USER BACKGROUND]',
        'The following is stable factual background about the user. Treat it as context, not behavioral instruction. Explicit current user updates override stale background.',
        userBackground,
      ].join('\n')
    : ''

  return [...resolvedCoreLayers, backgroundLayer].filter(Boolean).join('\n\n')
}
