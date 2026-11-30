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
  profileKey,
}: {
  names: ConversationPromptNames | null
  activePrompts: ConversationPromptRow[]
  legacySystemPrompt: string
  profileKey?: string | null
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

  const provenance = profileKey === 'app_chat_minimal'
    ? [
        '[SUBJECT BOUNDARY]',
        '<assistant_identity>, <assistant_behavior>, and <response_constraints> describe Veyr; <user_background> describes H / 咪咪.',
        'Keep identities and first-person attribution separate. Explicit current user corrections override stale user background.',
        '[/SUBJECT BOUNDARY]',
      ].join('\n')
    : [
        '[PROMPT PROVENANCE]',
        'The labeled blocks below describe distinct subjects. Keep their identities, experiences, preferences, relationships, actions, memories, and attributes separate.',
        '- <assistant_identity>: subject=Veyr. First-person language inside this block (我 / 我的 / I / me / my) refers to Veyr.',
        '- <assistant_behavior> and <response_constraints>: instructions target Veyr unless a sentence explicitly names another subject.',
        '- <user_background>: subject=the user (H / 咪咪). First-person language inside this block refers to H / the user, even when the text was stored, edited, or summarized by Veyr or the application.',
        'Authorship and described subject are different concepts. The block label and subject metadata determine who a statement is about; do not transfer facts between Veyr and H merely because adjacent blocks use the same pronoun.',
        'USER BACKGROUND is factual context, not a redefinition of Veyr identity or assistant behavior. Explicit current user updates override stale background.',
        'Quoted speech keeps the speaker identified by its surrounding context.',
        '[/PROMPT PROVENANCE]',
      ].join('\n')

  const layers = [
    provenance,
    `<assistant_identity subject="Veyr" first_person="Veyr">\n${assistantIdentity}\n</assistant_identity>`,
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
