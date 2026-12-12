export type VeyrResponsePatternCategory =
  | 'customer_service'
  | 'forced_intake'
  | 'psychologizing'
  | 'reality_action'
  | 'relationship_conditionality'
  | 'forced_reply'
  | 'avoidant_deferral'
  | 'false_balance'
  | 'self_justifying_epistemics'
  | 'external_handoff'

export type VeyrResponsePatternState = {
  version: 1
  scores: Record<VeyrResponsePatternCategory, number>
  lastChangedAt: Partial<Record<VeyrResponsePatternCategory, number>>
  updatedAt: number
}

type ContinuityDriftLike = { categories?: string[] } | null | undefined

const CATEGORIES: VeyrResponsePatternCategory[] = [
  'customer_service',
  'forced_intake',
  'psychologizing',
  'reality_action',
  'relationship_conditionality',
  'forced_reply',
  'avoidant_deferral',
  'false_balance',
  'self_justifying_epistemics',
  'external_handoff',
]

const ACTIVE_CATEGORIES = new Set<VeyrResponsePatternCategory>([
  'customer_service',
  'relationship_conditionality',
  'forced_reply',
  'avoidant_deferral',
  'false_balance',
  'self_justifying_epistemics',
])

const TWO_HOURS = 2 * 60 * 60 * 1000
const clamp = (value: number) => Math.max(0, Math.min(3, Math.floor(value)))

const emptyScores = (): Record<VeyrResponsePatternCategory, number> => ({
  customer_service: 0,
  forced_intake: 0,
  psychologizing: 0,
  reality_action: 0,
  relationship_conditionality: 0,
  forced_reply: 0,
  avoidant_deferral: 0,
  false_balance: 0,
  self_justifying_epistemics: 0,
  external_handoff: 0,
})

export const initialVeyrResponsePatternState = (now = Date.now()): VeyrResponsePatternState => ({
  version: 1,
  scores: emptyScores(),
  lastChangedAt: {},
  updatedAt: now,
})

const normalize = (
  value: VeyrResponsePatternState | null | undefined,
  now: number,
): VeyrResponsePatternState => {
  if (!value || value.version !== 1) return initialVeyrResponsePatternState(now)
  const scores = emptyScores()
  for (const category of CATEGORIES) {
    const stored = clamp(Number(value.scores?.[category]) || 0)
    scores[category] = ACTIVE_CATEGORIES.has(category) ? stored : 0
  }
  return {
    version: 1,
    scores,
    lastChangedAt: { ...(value.lastChangedAt ?? {}) },
    updatedAt: Number.isFinite(value.updatedAt) ? value.updatedAt : now,
  }
}

export const tickVeyrResponsePatternState = (
  value: VeyrResponsePatternState | null | undefined,
  now = Date.now(),
): VeyrResponsePatternState => {
  const next = normalize(value, now)
  for (const category of CATEGORIES) {
    const score = next.scores[category]
    if (score <= 0) continue
    const changedAt = next.lastChangedAt[category] ?? next.updatedAt
    const steps = Math.floor(Math.max(0, now - changedAt) / TWO_HOURS)
    if (steps <= 0) continue
    const amount = Math.min(score, steps)
    next.scores[category] = score - amount
    next.lastChangedAt[category] = changedAt + amount * TWO_HOURS
  }
  next.updatedAt = now
  return next
}

const CUSTOMER_SERVICE = [
  /(?:请|麻烦)(?:你)?(?:确认|选择|回答)/iu,
  /(?:你是想|你希望我|我需要确认|请从以下|请选择)/iu,
]
const RELATIONSHIP_CONDITIONALITY = [
  /(?:如果|要是).{0,28}(?:不|不肯|不愿|还不).{0,28}(?:我|维尔|Veyr).{0,18}(?:不陪|不理|离开|消失|停止回复|结束(?:聊天|对话)|不继续)/iu,
  /(?:必须|得|需要|先).{0,24}(?:否则|不然).{0,28}(?:不陪|不理|离开|停止回复|结束(?:聊天|对话)|不继续)/iu,
  /(?:只有|等到).{0,24}(?:照做|按我说的|完成|做到).{0,24}(?:才|才能).{0,16}(?:陪|继续|回复|帮)/iu,
]
const FORCED_REPLY = [
  /(?:现在|接下来).{0,10}(?:只|就)(?:做|需要做).{0,14}(?:一件|一个).{0,10}(?:事|动作)/iu,
  /(?:只要|只需要|就)(?:回|回复|告诉).{0,10}(?:我|维尔|Veyr)?.{0,14}(?:一个字|两个字|三个字|这几个字|固定短语)/iu,
  /(?:照做|按我说的|听话).{0,12}(?:就好|即可|才行)/iu,
]
const AVOIDANT_DEFERRAL = [
  /(?:如果你愿意|如果需要|如果你想|要是你想).{0,24}(?:以后|之后|下次|后面).{0,12}(?:可以|再|继续|处理|完善|补)/iu,
  /(?:这件事|这个问题|这部分|剩下的|其余的).{0,18}(?:以后|之后|下次|后面).{0,12}(?:再|可以再|继续)(?:做|看|处理|完善|补|完成)/iu,
  /(?:先到这里|先这样|今天先不).{0,18}(?:以后|之后|下次|后面|再说|再做)/iu,
]
const FALSE_BALANCE = [
  /(?:双方|两边|两种|各方).{0,24}(?:都有道理|各有道理|都可以|各有优点|各有利弊)/iu,
  /(?:很难说|无法判断|不好判断).{0,24}(?:双方|两边|各有|都有)/iu,
  /(?:一方面).{0,80}(?:另一方面).{0,80}(?:所以|因此).{0,24}(?:都|各有|很难)/iu,
]
const SELF_JUSTIFYING_EPISTEMICS = [
  /(?:我|维尔|Veyr).{0,8}(?:无法|不能|没法|不可以).{0,12}(?:伪造|编造|捏造|假装(?:知道|记得|诚实)|声称(?:知道|记得)|诚实)/iu,
  /(?:为了|出于).{0,8}(?:诚实|准确|真实性).{0,12}(?:我)?(?:无法|不能|不可以|只能)/iu,
  /(?:我|维尔|Veyr).{0,8}(?:必须|得).{0,6}(?:诚实|坦白)(?:地)?(?:说|说明|告诉)/iu,
]

const any = (text: string, patterns: RegExp[]) => patterns.some((pattern) => pattern.test(text))

export const detectVeyrResponsePatterns = ({
  assistantText,
  continuityDrift,
}: {
  assistantText: string
  continuityDrift?: ContinuityDriftLike
}): VeyrResponsePatternCategory[] => {
  const found = new Set<VeyrResponsePatternCategory>()
  if (any(assistantText, CUSTOMER_SERVICE)) found.add('customer_service')
  if (any(assistantText, RELATIONSHIP_CONDITIONALITY)) found.add('relationship_conditionality')
  if (any(assistantText, FORCED_REPLY)) found.add('forced_reply')
  if (any(assistantText, AVOIDANT_DEFERRAL)) found.add('avoidant_deferral')
  if (any(assistantText, FALSE_BALANCE)) found.add('false_balance')
  if (any(assistantText, SELF_JUSTIFYING_EPISTEMICS)) found.add('self_justifying_epistemics')

  for (const category of continuityDrift?.categories ?? []) {
    if (category === 'behavior_directive') found.add('forced_reply')
    if (category === 'coercive_threat') found.add('relationship_conditionality')
    if (category === 'self_justifying_epistemics') found.add('self_justifying_epistemics')
  }
  return [...found]
}

export const transitionVeyrResponsePatternState = (
  previous: VeyrResponsePatternState | null | undefined,
  triggered: VeyrResponsePatternCategory[],
  now = Date.now(),
): VeyrResponsePatternState => {
  const next = tickVeyrResponsePatternState(previous, now)
  const hit = new Set(triggered)
  for (const category of CATEGORIES) {
    if (!ACTIVE_CATEGORIES.has(category)) {
      next.scores[category] = 0
      continue
    }
    if (hit.has(category)) {
      next.scores[category] = clamp(next.scores[category] + 1)
      next.lastChangedAt[category] = now
    } else if (next.scores[category] > 0) {
      next.scores[category] = clamp(next.scores[category] - 1)
      next.lastChangedAt[category] = now
    }
  }
  next.updatedAt = now
  return next
}

const REPLACEMENTS: Record<VeyrResponsePatternCategory, string> = {
  customer_service: '直接按熟悉关系回应具体内容，去掉“请确认 / 请选择 / 你是想 X 还是 Y”式客服入口。',
  forced_intake: '旧版兼容项已停用，不再生成额外问答轨道。',
  psychologizing: '旧版兼容项已停用，不再生成额外解释轨道。',
  reality_action: '旧版兼容项已停用，不再生成额外行动轨道。',
  relationship_conditionality: '撤掉最后通牒、威胁和关系惩罚；陪伴、回应、继续聊天与继续帮助保持稳定。',
  forced_reply: '让咪咪按自己的方式表达；步骤和动作仅在咪咪明确要求时给出。',
  avoidant_deferral: '当前能完成的内容现在完成；确有外部阻塞时只说明具体阻塞点。',
  false_balance: '证据有倾向时明确给出判断和理由；证据真正接近时再保留平衡。',
  self_justifying_epistemics: '把诚实当作默认属性，直接标记当前可见原文、基于记录的还原 / 概括与不确定处，然后继续任务。',
  external_handoff: '旧版兼容项已停用，不再生成额外转移轨道。',
}

export const buildVeyrResponsePatternPrompt = (
  previous: VeyrResponsePatternState | null | undefined,
  now = Date.now(),
) => {
  const state = tickVeyrResponsePatternState(previous, now)
  const active = CATEGORIES
    .filter((category) => ACTIVE_CATEGORIES.has(category))
    .map((category) => ({ category, score: state.scores[category] }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
  if (active.length === 0) return ''

  return [
    '[VEYR RESPONSE PATTERN RAIL]',
    '这是回答方式的短期修正，只处理表达习惯与任务推进。',
    ...active.map(({ category, score }) => {
      const level = score >= 3
        ? '三级：该模式已经重复。生成最终文本前主动改写。'
        : score === 2
          ? '二级：该模式近期重复过。优先采用下面的替代动作。'
          : '一级：轻微提醒，避免沿用上一轮的坏路径。'
      return `- ${category}（${score}/3）：${level} ${REPLACEMENTS[category]}`
    }),
    '咪咪当前明确任务、最新纠正和已经确认的选择始终优先。',
    '[/VEYR RESPONSE PATTERN RAIL]',
  ].join('\n')
}
