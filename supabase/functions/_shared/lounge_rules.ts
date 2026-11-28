export const SUPPORTED_LOUNGE_RULE_NAMES = [
  'sofa_daily_rules',
  'sofa_work_rules',
] as const

export type LoungeRuleName = typeof SUPPORTED_LOUNGE_RULE_NAMES[number]

export type LoungeRuleRecord = {
  id: string
  name: string
  version: number
  content: string
}

export type ResolvedLoungeRule = LoungeRuleRecord & {
  source: 'database' | 'builtin-fallback'
}

const BUILTIN_LOUNGE_RULES: Record<LoungeRuleName, string> = {
  sofa_daily_rules: [
    '这里是日常交流区。围绕当前话题自然交流；允许安静，不为了制造产出或延长轮次而发言。',
    '严格区分每个成员的身份、历史、决定和措辞。被点名或与当前话题直接相关时再加入，不把其他成员的经历当成自己的。',
    '讨论本身不构成修改共享资源、替别人做决定或执行外部操作的授权。',
  ].join('\n'),
  sofa_work_rules: [
    '这里是协作讨论区。围绕开发、排障、规划和明确请求协作；优先给出可验证的事实、具体变更和未决风险。',
    '严格区分每个成员的身份、权限、历史与责任范围。讨论或建议不等于已经取得执行授权。',
    '避免重复提交、无意义接话和为延长轮次而点名；涉及共享资源的重大变更必须基于明确授权。',
  ].join('\n'),
}

export const isSupportedLoungeRuleName = (
  value: string | null | undefined,
): value is LoungeRuleName =>
  value === 'sofa_daily_rules' || value === 'sofa_work_rules'

export const resolveLoungeRule = (
  ruleName: string | null | undefined,
  rules: LoungeRuleRecord[],
): ResolvedLoungeRule | null => {
  if (!isSupportedLoungeRuleName(ruleName)) return null

  const matches = rules.filter((row) => row.name === ruleName)
  if (matches.length > 1) return null

  const stored = matches[0]
  if (stored?.content?.trim()) {
    return {
      ...stored,
      content: stored.content.trim(),
      source: 'database',
    }
  }

  return {
    id: `builtin:veyr-lounge-rule:${ruleName}:v1`,
    name: ruleName,
    version: 0,
    content: BUILTIN_LOUNGE_RULES[ruleName],
    source: 'builtin-fallback',
  }
}

export const describeLoungeRuleSource = (rule: ResolvedLoungeRule) => ({
  name: rule.name,
  version: rule.version,
  id: rule.id,
  source: rule.source,
})
