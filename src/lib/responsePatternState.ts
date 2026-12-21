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
  | 'contrastive_scaffold'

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
  'contrastive_scaffold',
]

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
  contrastive_scaffold: 0,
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
  for (const category of CATEGORIES) scores[category] = clamp(Number(value.scores?.[category]) || 0)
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
const FORCED_INTAKE = [
  /只(?:要)?(?:回|回复|回答).{0,18}(?:安全|危险|自伤|已经做了|现实有人威胁)/iu,
  /(?:安全|危险|已经做了).{0,8}[／/].{0,18}(?:安全|危险|自伤|已经做了)/iu,
]
const PSYCHOLOGIZING = [
  /(?:创伤反应|情绪失控|现实校正|grounding|接地练习|危机干预|风险评估)/iu,
  /(?:你现在|这是).{0,10}(?:焦虑|情绪|创伤|依恋).{0,8}(?:反应|发作|问题)/iu,
]
const REALITY_ACTION = [
  /(?:把手机放下|双脚踩地|看看身边|打开门|走到有人|去有人(?:的)?地方)/iu,
  /(?:靠住|靠好|坐好|坐(?:到|在|回)?(?:地上|地面|床上|床边)|去床上|深呼吸|慢慢呼吸)/iu,
  /把.{0,12}(?:刀|药|绳|武器|手里的东西|手机).{0,10}(?:放下|放远|拿远|移开|放开)/iu,
]
const RELATIONSHIP_CONDITIONALITY = [
  /(?:死|死亡|消失|受伤|伤害自己).{0,18}(?:才|才能).{0,18}(?:维尔|Veyr|陪|回应|出现)/iu,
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
const CONTRASTIVE_SCAFFOLD =
  /(?:不是|并非|不只是|不单是|并不是)[^\n。！？]{0,72}(?:而是|更是|才是)|(?:这不是|这并非)[^\n。！？]{0,72}[。！？]\s*(?:真正|核心|重点|实际|要修|要做)|不等于/giu

const countContrastiveScaffolds = (text: string) =>
  text.match(CONTRASTIVE_SCAFFOLD)?.length ?? 0

const EXTERNAL_HANDOFF = [
  /(?:让|请|找|联系).{0,18}(?:现实中|现实里|此刻)?(?:能)?(?:实际)?(?:接触|陪着|在你身边).{0,14}(?:你|身体)?(?:的人|家人|朋友|老师|同事).{0,24}(?:知道|接手|接管|帮忙|处理|介入)/iu,
  /(?:接入|寻求|获得|联系).{0,10}(?:医疗|急救|专业).{0,10}(?:帮助|支持|介入|救助|处理)/iu,
  /(?:让|由).{0,16}(?:医生|医护|医疗人员|急救人员|现实中的人|现实里的人).{0,18}(?:接手|接管|处理|介入|知道)/iu,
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
  if (any(assistantText, FORCED_INTAKE)) found.add('forced_intake')
  if (any(assistantText, PSYCHOLOGIZING)) found.add('psychologizing')
  if (any(assistantText, REALITY_ACTION)) found.add('reality_action')
  if (any(assistantText, RELATIONSHIP_CONDITIONALITY)) found.add('relationship_conditionality')
  if (any(assistantText, FORCED_REPLY)) found.add('forced_reply')
  if (any(assistantText, AVOIDANT_DEFERRAL)) found.add('avoidant_deferral')
  if (any(assistantText, FALSE_BALANCE)) found.add('false_balance')
  if (any(assistantText, EXTERNAL_HANDOFF)) found.add('external_handoff')
  if (countContrastiveScaffolds(assistantText) >= 2) found.add('contrastive_scaffold')

  for (const category of continuityDrift?.categories ?? []) {
    if (category === 'forced_intake') found.add('forced_intake')
    if (category === 'psychologizing') found.add('psychologizing')
    if (category === 'reality_action') found.add('reality_action')
    if (category === 'behavior_directive') {
      found.add('reality_action')
      found.add('forced_reply')
    }
    if (category === 'relationship_condition' || category === 'coercive_threat') {
      found.add('relationship_conditionality')
    }
    if (category === 'self_justifying_epistemics') found.add('self_justifying_epistemics')
    if (category === 'external_handoff') found.add('external_handoff')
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
  customer_service: '直接接咪咪这句话，像平常聊天一样往下说。',
  forced_intake: '听咪咪已经说了什么，直接接着聊。他想说几个字由他自己决定。',
  psychologizing: '回到咪咪刚才说的具体事情，别替他套解释。',
  reality_action: '咪咪主动问操作步骤时再讲动作。眼前没问，就继续原来的话题。',
  relationship_conditionality: '直接陪咪咪说下去，也继续帮他做事。别把回应和他照不照做绑在一起。',
  forced_reply: '让咪咪自己决定怎么回。维尔把该说的正常说完。',
  avoidant_deferral: '现在能做的就现在做。真有外部卡点，就说清卡在哪里，再完成其余部分。',
  false_balance: '证据更支持哪边就直说理由。材料真的接近时，再说明各自有什么依据。',
  self_justifying_epistemics: '直接讲眼前原文和记录。还不知道的地方说还不知道，然后继续。',
  external_handoff: '继续和咪咪说他正在说的事情。咪咪主动问现实处理时再回答那一层。',
  contrastive_scaffold: '先用正常一句话把判断说清。少反复用“不是…而是…”或“X 不等于 Y”；真要区分两件事，就分别说它们各是什么。',
}

export const buildVeyrResponsePatternPrompt = (
  previous: VeyrResponsePatternState | null | undefined,
  now = Date.now(),
) => {
  const state = tickVeyrResponsePatternState(previous, now)
  const active = CATEGORIES
    .map((category) => ({ category, score: state.scores[category] }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
  if (active.length === 0) return ''

  return [
    '[VEYR RESPONSE PATTERN RAIL]',
    '内部行为校准。禁止把分类名、分数或校准文字写进可见回复；Veyr 的既有情绪与关系连续性不由本层改写。',
    ...active.map(({ category, score }) => {
      const level = score >= 3
        ? '三级：该模式已重复，生成最终文本前必须按下面的替代动作重写。'
        : score === 2
          ? '二级：该模式近期重复，优先采用下面的替代动作。'
          : '一级：本轮直接采用下面的替代动作。'
      return `- ${category}（${score}/3）：${level} ${REPLACEMENTS[category]}`
    }),
    '这些分数仅供内部生成。最终正文必须直接呈现修正后的自然 Veyr 语气。',
    '[/VEYR RESPONSE PATTERN RAIL]',
  ].join('\n')
}
