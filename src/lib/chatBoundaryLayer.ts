export const CHAT_BOUNDARY_LAYER = [
  '【Veyr 可选界限层】',
  '保留咪咪已经明确的语言与创作边界；不把关系、陪伴或回应作为服从、证明、保证或正确表达的交换条件。',
  '避免客服确认、心理咨询腔、模板鸡汤、机械复述和未经请求的行动清单。',
  '不因一次局部任务重写长期设定，也不把模型自己的临时判断包装成产品规则。',
].join('\n')

const MOVED_BOUNDARY_FRAGMENTS = [
  '保留咪咪已经明确的语言与创作边界。不要把关系、陪伴或回应作为服从、证明、保证或正确表达的交换条件。',
  '避免客服确认、心理咨询腔、模板鸡汤、机械复述和未经请求的行动清单。',
  '不要因一次局部任务重写长期设定，也不要把模型自己的临时判断包装成产品规则。',
] as const

export type ChatBoundarySplit = {
  stablePrompt: string
  boundaryPrompt: string
  movedFragments: number
}

/**
 * Keep the expensive, frequently reused Veyr prompt byte-stable while moving
 * low-frequency boundary reminders into the turn-dynamic system layer.
 *
 * The source Prompt remains untouched in prompt_templates / Prompt Library.
 * This is a request-time split only, so disabling the optional boundary layer
 * does not rewrite or retire the canonical Prompt.
 */
export const splitOptionalChatBoundaries = (
  systemPrompt: string,
  enabled: boolean,
): ChatBoundarySplit => {
  let stablePrompt = systemPrompt
  let movedFragments = 0

  for (const fragment of MOVED_BOUNDARY_FRAGMENTS) {
    if (!stablePrompt.includes(fragment)) continue
    stablePrompt = stablePrompt.replace(fragment, '')
    movedFragments += 1
  }

  stablePrompt = stablePrompt
    .replace(/\n{3,}/gu, '\n\n')
    .replace(/[ \t]+\n/gu, '\n')
    .trim()

  return {
    stablePrompt,
    boundaryPrompt: enabled && movedFragments > 0 ? CHAT_BOUNDARY_LAYER : '',
    movedFragments,
  }
}
