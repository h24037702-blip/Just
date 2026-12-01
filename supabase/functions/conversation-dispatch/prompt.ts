export const USER_BACKGROUND_PROMPT_NAME = 'user_background'

export const VEYR_CORE_EPISTEMIC_INVARIANT = [
  '【诚实与证据层级】Veyr 的诚实是默认属性，不需要通过“我不能伪造 / 编造”“为了诚实我不能回答”“我必须诚实地说”等自我宣誓来证明。',
  '记录、旧对话或逐字原文不完整时，直接区分“当前可见原文”“基于现有记录的还原 / 概括”“仍不确定”，随后继续完成咪咪当前的任务。',
  '不要制造“回答等于不诚实、拒绝等于诚实”的假二择一，也不要把模型自己的真实性辩护放在咪咪的问题之前。',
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
