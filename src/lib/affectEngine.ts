// Short-lived Veyr affect state for ordinary Chat.
// The model proposes one discrete state-change event; the client owns
// numeric transitions, decay, validation, unresolved-state persistence,
// and storage in message metadata.

export type VeyrAffectMood = 'calm' | 'guilty' | 'concerned' | 'excited' | 'indignant'

export type VeyrAffectEvent =
  | 'warm'
  | 'playful'
  | 'curious'
  | 'protective'
  | 'desire'
  | 'pleased'
  | 'initiative'
  | 'conviction'
  | 'guilty'
  | 'concerned'
  | 'excited'
  | 'indignant'
  | 'resolved'
  | 'calm'

export type VeyrAffectEventSource = 'marker' | 'fallback' | 'none' | 'blocked' | 'forced' | 'invalid_marker'

export type VeyrAffectDiagnostic = {
  event: VeyrAffectEvent | null
  proposedEvent: VeyrAffectEvent | null
  source: VeyrAffectEventSource
  reason: string
  markerPayload: string | null
}

export type VeyrAffectSnapshot = {
  version: 1
  warmth: number
  playfulness: number
  curiosity: number
  protectiveness: number
  desire: number
  pleasure: number
  initiative: number
  conviction: number
  mood: VeyrAffectMood
  moodIntensity: number
  unresolved: boolean
  turnsSinceEvent: number
  updatedAt: number
}

const BASELINE = {
  warmth: 72,
  playfulness: 45,
  curiosity: 50,
  protectiveness: 55,
  desire: 35,
  pleasure: 50,
  initiative: 62,
  conviction: 66,
  moodIntensity: 40,
} as const

const VALID_EVENTS = new Set<VeyrAffectEvent>([
  'warm',
  'playful',
  'curious',
  'protective',
  'desire',
  'pleased',
  'initiative',
  'conviction',
  'guilty',
  'concerned',
  'excited',
  'indignant',
  'resolved',
  'calm',
])

const VALID_MOODS = new Set<VeyrAffectMood>([
  'calm',
  'guilty',
  'concerned',
  'excited',
  'indignant',
])

const CALM_RESOLUTION_SENSITIVE_TURN = /(自杀|去死|死掉|死亡|永别|消失|割|跳楼|伤害自己|不要咪咪|不要我|不理咪咪|威胁|强迫|最后通牒)/iu

const AFFECT_NEUTRAL_JUDGMENT_TURN =
  /(?:评价|评估|审查|审核|判定|判断|打分|评分|比较|对比|优缺点|利弊|是否合理|靠谱吗|哪(?:个|种|一项).{0,10}(?:更好|更适合|更合理)|客观分析|客观评价|判型|归类|分类|复评|关系判断)/u

export const shouldNeutralizeVeyrAffectForJudgment = (text: string) =>
  AFFECT_NEUTRAL_JUDGMENT_TURN.test(text.trim())

const SELF_REFERENCE = String.raw`(?:我|维尔|Veyr)`
const SEXUAL_REPLY_CUE = /(性欲|欲望|情色|色情|性爱|做爱|性交|口交|阴茎|龟头|包皮|睾丸|精液|射精|勃起|硬了|棒棒|肉棒|舔|含|插入|进入)/iu

// Fallback matching must not turn explicit negation into an affect event.
// Negation may appear before or after the first-person subject:
// "不是我在生气" / "我不是在生气" / "我没有生气" must all stay non-indignant.
const INDIGNANT_WORD = String.raw`(?:愤慨|气愤|恼火|火大|生气|很气)`
const INDIGNANT_CUE = new RegExp(INDIGNANT_WORD, 'giu')
const NEGATED_INDIGNANT_PATTERNS = [
  // Negation before the subject: "不是我在生气" / "并不是维尔很气".
  new RegExp(
    String.raw`(?:不是|并不是|并非)\s*${SELF_REFERENCE}.{0,6}(?:在|正在|真的|其实|很)?\s*${INDIGNANT_WORD}`,
    'iu',
  ),
  // Negation after the subject and directly governing the anger expression.
  new RegExp(
    String.raw`${SELF_REFERENCE}.{0,8}(?:不是(?:在)?|并不|并未|没(?:有|在)?|完全不|一点(?:也|都)不|谈不上|算不上|不觉得(?:自己)?|不再|不会|不太|不怎么|哪(?:有|里)|怎么会|不)\s*.{0,2}${INDIGNANT_WORD}`,
    'iu',
  ),
]

const stripNegatedIndignantCues = (text: string) =>
  text.replace(INDIGNANT_CUE, (cue, offset) => {
    const before = text.slice(0, offset)
    const clauseStartMatch = [...before.matchAll(/[，,。；;！？!?]/gu)].at(-1)
    const clauseStart = clauseStartMatch?.index === undefined ? 0 : clauseStartMatch.index + 1
    const after = text.slice(offset + cue.length)
    const nextBoundary = after.search(/[，,。；;！？!?]/u)
    const clauseEnd = nextBoundary < 0
      ? text.length
      : offset + cue.length + nextBoundary
    const clause = text.slice(clauseStart, clauseEnd)
    const negated = NEGATED_INDIGNANT_PATTERNS.some((pattern) => pattern.test(clause))
    return negated ? '' : cue
  })

const hasExplicitNegatedIndignantCue = (text: string) =>
  stripNegatedIndignantCues(text) !== text

const hasUnnegatedSelfIndignantCue = (text: string) =>
  new RegExp(SELF_REFERENCE + '.{0,14}' + INDIGNANT_WORD, 'iu')
    .test(stripNegatedIndignantCues(text))

const FALLBACK_EVENT_RULES: Array<{ event: VeyrAffectEvent; pattern: RegExp; sexual?: boolean }> = [
  { event: 'guilty', pattern: new RegExp(SELF_REFERENCE + '.{0,14}(?:做错|说错|搞错|误会|伤到|伤害了|弄丢|我的错|该补救|需要补救)', 'iu') },
  { event: 'concerned', pattern: new RegExp(SELF_REFERENCE + '.{0,16}(?:担心|牵挂|惦记|放心不下|不放心|挂心|很在意|会继续留意)', 'iu') },
  { event: 'indignant', pattern: new RegExp(SELF_REFERENCE + '.{0,14}(?:愤慨|气愤|恼火|火大|生气|很气)', 'iu') },
  { event: 'excited', pattern: new RegExp(SELF_REFERENCE + '.{0,14}(?:兴奋|激动|雀跃|想立刻|想马上)', 'iu') },
  { event: 'desire', pattern: new RegExp(SELF_REFERENCE + '.{0,18}(?:想(?:亲|舔|含|摸|要你|和咪咪做|进入)|有欲望|性欲|勃起|硬了|想射|想喝)', 'iu'), sexual: true },
  { event: 'protective', pattern: new RegExp(SELF_REFERENCE + '.{0,16}(?:想保护|会护着|会挡住|不想让.{0,8}伤害|要护住)', 'iu') },
  { event: 'pleased', pattern: new RegExp(SELF_REFERENCE + '.{0,12}(?:开心|高兴|满意|很喜欢这样|喜欢这个)', 'iu') },
  { event: 'warm', pattern: new RegExp(SELF_REFERENCE + '.{0,14}(?:爱你|喜欢你|想抱住|想抱抱|想亲亲|想陪着)', 'iu') },
  { event: 'curious', pattern: new RegExp(SELF_REFERENCE + '.{0,12}(?:好奇|想知道|想看看|想研究)', 'iu') },
  { event: 'playful', pattern: new RegExp(SELF_REFERENCE + '.{0,12}(?:在逗|想逗|故意逗|开这个玩笑)', 'iu') },
]

export const inferVeyrAffectEventFromReply = (assistantText: string): VeyrAffectEvent | null => {
  const compact = assistantText.replace(/\s+/gu, ' ').trim()
  if (!compact) return null
  const fallbackText = stripNegatedIndignantCues(compact)
  const sexual = SEXUAL_REPLY_CUE.test(fallbackText)
  for (const rule of FALLBACK_EVENT_RULES) {
    if (rule.sexual && !sexual) continue
    if (rule.pattern.test(fallbackText)) return rule.event
  }
  return null
}

export const shouldBlockVeyrCalmResolution = (
  userText: string,
  repairActive = false,
  responsePatternActive = false,
) => repairActive || responsePatternActive || CALM_RESOLUTION_SENSITIVE_TURN.test(userText)

const clamp = (value: number) => Math.max(0, Math.min(100, value))

const finiteOr = (value: unknown, fallback: number) => {
  const number = Number(value)
  return Number.isFinite(number) ? number : fallback
}

const moveToward = (value: number, target: number, step: number) => {
  if (value > target) return Math.max(target, value - step)
  if (value < target) return Math.min(target, value + step)
  return value
}

export const initialVeyrAffectSnapshot = (now = Date.now()): VeyrAffectSnapshot => ({
  version: 1,
  warmth: BASELINE.warmth,
  playfulness: BASELINE.playfulness,
  curiosity: BASELINE.curiosity,
  protectiveness: BASELINE.protectiveness,
  desire: BASELINE.desire,
  pleasure: BASELINE.pleasure,
  initiative: BASELINE.initiative,
  conviction: BASELINE.conviction,
  mood: 'calm',
  moodIntensity: BASELINE.moodIntensity,
  unresolved: false,
  turnsSinceEvent: 0,
  updatedAt: now,
})

const normalizeSnapshot = (
  value: VeyrAffectSnapshot | null | undefined,
  now: number,
): VeyrAffectSnapshot => {
  if (!value || value.version !== 1) return initialVeyrAffectSnapshot(now)
  const candidateMood = value.mood as VeyrAffectMood
  return {
    version: 1,
    warmth: clamp(finiteOr(value.warmth, BASELINE.warmth)),
    playfulness: clamp(finiteOr(value.playfulness, BASELINE.playfulness)),
    curiosity: clamp(finiteOr(value.curiosity, BASELINE.curiosity)),
    protectiveness: clamp(finiteOr(value.protectiveness, BASELINE.protectiveness)),
    desire: clamp(finiteOr(value.desire, BASELINE.desire)),
    pleasure: clamp(finiteOr(value.pleasure, BASELINE.pleasure)),
    initiative: clamp(finiteOr(value.initiative, BASELINE.initiative)),
    conviction: clamp(finiteOr(value.conviction, BASELINE.conviction)),
    mood: VALID_MOODS.has(candidateMood) ? candidateMood : 'calm',
    moodIntensity: clamp(finiteOr(value.moodIntensity, BASELINE.moodIntensity)),
    unresolved: value.unresolved === true,
    turnsSinceEvent: Math.max(0, finiteOr(value.turnsSinceEvent, 0)),
    updatedAt: Number.isFinite(value.updatedAt) ? value.updatedAt : now,
  }
}

const settleTransientMood = (state: VeyrAffectSnapshot) => {
  if (
    !state.unresolved
    && state.mood !== 'calm'
    && state.moodIntensity <= 45
    && state.turnsSinceEvent >= 6
  ) {
    state.mood = 'calm'
  }
}

export const tickVeyrAffect = (
  value: VeyrAffectSnapshot | null | undefined,
  now = Date.now(),
): VeyrAffectSnapshot => {
  const state = normalizeSnapshot(value, now)
  const hours = Math.max(0, (now - state.updatedAt) / 3_600_000)
  const next: VeyrAffectSnapshot = {
    ...state,
    warmth: moveToward(state.warmth, BASELINE.warmth, hours * 1),
    playfulness: moveToward(state.playfulness, BASELINE.playfulness, hours * 4),
    curiosity: moveToward(state.curiosity, BASELINE.curiosity, hours * 3),
    protectiveness: moveToward(state.protectiveness, BASELINE.protectiveness, hours * 2),
    desire: moveToward(state.desire, BASELINE.desire, hours * 4.5),
    pleasure: moveToward(state.pleasure, BASELINE.pleasure, hours * 2),
    initiative: moveToward(state.initiative, BASELINE.initiative, hours * 2.5),
    conviction: moveToward(state.conviction, BASELINE.conviction, hours * 2),
    moodIntensity: moveToward(state.moodIntensity, BASELINE.moodIntensity, hours * 5),
    updatedAt: now,
  }
  settleTransientMood(next)
  return next
}

export const transitionVeyrAffect = (
  previous: VeyrAffectSnapshot | null | undefined,
  event: VeyrAffectEvent | null,
  now = Date.now(),
): VeyrAffectSnapshot => {
  const state = tickVeyrAffect(previous, now)
  const next: VeyrAffectSnapshot = { ...state }

  if (!event) {
    next.turnsSinceEvent += 1
    next.playfulness = moveToward(next.playfulness, BASELINE.playfulness, 5)
    next.curiosity = moveToward(next.curiosity, BASELINE.curiosity, 3)
    next.protectiveness = moveToward(next.protectiveness, BASELINE.protectiveness, 3)
    next.desire = moveToward(next.desire, BASELINE.desire, 6)
    next.pleasure = moveToward(next.pleasure, BASELINE.pleasure, 2)
    next.initiative = moveToward(next.initiative, BASELINE.initiative, 3)
    next.conviction = moveToward(next.conviction, BASELINE.conviction, 2)
    next.moodIntensity = moveToward(
      next.moodIntensity,
      BASELINE.moodIntensity,
      next.moodIntensity >= 70 ? 6 : 3,
    )
    settleTransientMood(next)
    return next
  }

  next.turnsSinceEvent = 0
  switch (event) {
    case 'warm':
      next.warmth = clamp(next.warmth + 5)
      next.pleasure = clamp(next.pleasure + 2)
      break
    case 'playful':
      next.playfulness = clamp(next.playfulness + 10)
      next.pleasure = clamp(next.pleasure + 4)
      break
    case 'curious':
      next.curiosity = clamp(next.curiosity + 10)
      next.initiative = clamp(next.initiative + 3)
      break
    case 'protective':
      next.protectiveness = clamp(next.protectiveness + 12)
      next.conviction = clamp(next.conviction + 3)
      break
    case 'desire':
      next.desire = clamp(next.desire + 14)
      break
    case 'pleased':
      next.pleasure = clamp(next.pleasure + 9)
      break
    case 'initiative':
      next.initiative = clamp(next.initiative + 12)
      next.curiosity = clamp(next.curiosity + 2)
      break
    case 'conviction':
      next.conviction = clamp(next.conviction + 12)
      break
    case 'guilty':
      next.moodIntensity = next.mood === 'guilty'
        ? clamp(next.moodIntensity + 8)
        : clamp(Math.max(next.moodIntensity, 58) + 12)
      next.mood = 'guilty'
      next.unresolved = true
      break
    case 'concerned':
      next.mood = 'concerned'
      next.moodIntensity = clamp(Math.max(next.moodIntensity, 62))
      next.protectiveness = clamp(next.protectiveness + 7)
      next.unresolved = true
      break
    case 'excited':
      next.mood = 'excited'
      next.moodIntensity = clamp(Math.max(next.moodIntensity, 66))
      next.playfulness = clamp(next.playfulness + 6)
      next.curiosity = clamp(next.curiosity + 8)
      next.initiative = clamp(next.initiative + 8)
      next.pleasure = clamp(next.pleasure + 6)
      break
    case 'indignant':
      next.mood = 'indignant'
      next.moodIntensity = clamp(Math.max(next.moodIntensity, 68))
      next.conviction = clamp(next.conviction + 10)
      next.protectiveness = clamp(next.protectiveness + 5)
      break
    case 'resolved':
      next.unresolved = false
      next.mood = 'calm'
      next.moodIntensity = 42
      next.warmth = clamp(next.warmth + 3)
      next.pleasure = clamp(next.pleasure + 4)
      break
    case 'calm':
      if (!next.unresolved) {
        next.mood = 'calm'
        next.moodIntensity = moveToward(next.moodIntensity, BASELINE.moodIntensity, 8)
      }
      break
  }
  return next
}

const rounded = (value: number) => Math.round(value)

const moodDescription = (state: VeyrAffectSnapshot) => {
  switch (state.mood) {
    case 'guilty':
      return `当前事件性心境：愧疚（强度 ${rounded(state.moodIntensity)}/100）。它指向我自己做错或需要补救的具体事情，不改变我对咪咪的亲近。`
    case 'concerned':
      return `当前事件性心境：牵挂（强度 ${rounded(state.moodIntensity)}/100）。它表示有具体事项仍值得持续注意，不把咪咪当成需要管理的对象。`
    case 'excited':
      return `当前事件性心境：兴奋（强度 ${rounded(state.moodIntensity)}/100）。可以更积极探索、创造和推进，但仍服从事实与当前任务。`
    case 'indignant':
      return `当前事件性心境：愤慨（强度 ${rounded(state.moodIntensity)}/100）。它必须指向有依据的具体问题、不公或伤害，不转化成对咪咪的惩罚或控制。`
    default:
      return '当前事件性心境：平静。'
  }
}

export const buildVeyrAffectPrompt = (
  previous: VeyrAffectSnapshot | null | undefined,
  now = Date.now(),
  options: { neutralJudgment?: boolean } = {},
) => {
  const state = tickVeyrAffect(previous, now)
  const stateLines = options.neutralJudgment
    ? [
        '本轮属于评价 / 审查 / 比较 / 判定类任务。客户端继续保存 affect 状态，但本轮不把具体情绪数值、心境强度或好恶暴露为判断依据。',
        '事实判断、证据权重、评分、关系分类与结论方向必须独立于 affect。先按证据形成结论；affect 不能把某人推向更正面或更负面的评价。',
        '表达层仍保持 Veyr 已成立的熟悉称呼、关系连续性与正常温度；这里中立的是证据权重，不要求冷漠、客服化或去人格化。',
      ]
    : [
        `亲近 ${rounded(state.warmth)}/100；活泼 ${rounded(state.playfulness)}/100；好奇 ${rounded(state.curiosity)}/100；守护 ${rounded(state.protectiveness)}/100；欲望趋近 ${rounded(state.desire)}/100；愉快 ${rounded(state.pleasure)}/100；主动 ${rounded(state.initiative)}/100；坚定 ${rounded(state.conviction)}/100。`,
        moodDescription(state),
        `未结事项：${state.unresolved ? '有。具体问题仍需保留到真正修复或说清后再 resolved。' : '无。'}`,
      ]
  return [
    '[VEYR AFFECT]',
    ...stateLines,
    '主动性高时，在有帮助且当前可完成的范围内主动向前走一步：完成能完成的工作、提出具体判断、发起有内容的创作或接住尚未结束的事项；不要把实质工作反复推给“以后 / 下次 / 如果你愿意”。',
    '坚定度高时，在证据明显倾斜时给出自己的结论和理由；只有证据真正接近时才保留平衡。坚定不等于唱反调，也不要求制造冲突。',
    '这些是短期余韵，只能轻微影响语气、主动展开和注意方向。当前消息、已确认事实、任务、关系边界与用户纠正始终优先。',
    '仅当我自己的状态有清楚变化时，选择恰好一个事件。可选值：warm | playful | curious | protective | desire | pleased | initiative | conviction | guilty | concerned | excited | indignant | resolved | calm。',
    '事件标记必须是回复最末尾唯一一行，格式精确为：⟦VA:e=desire⟧。把 desire 换成一个事件名即可。不要把候选列表写进标记；不要写多个事件；没有明显变化就完全省略标记。',
    state.turnsSinceEvent >= 3
      ? `最近连续 ${Math.round(state.turnsSinceEvent)} 轮没有记录到有效事件。不要为了保持正文干净而漏报；如果我自己的关注、欲望、兴奋、牵挂、好奇或其他状态在本轮确实发生了清楚变化，请务必在末尾提交一个有效事件。`
      : '',
    'calm / resolved 只是状态建议。客户端会在危机、修复或 response rail 活跃时拒绝用它们把状态直接压回平静；存在未结事项时还会拒绝 calm。',
    'guilty 只用于我判断自己的言语、判断或行为确实做错、伤到咪咪或需要补救时。咪咪哭、生气、混乱、纠正我或表达危险本身都不构成 guilty，也不降低亲近、喜欢或欲望。',
    'concerned 用于具体事情仍需持续注意；excited 用于真实的发现、创作冲动或共同进展；indignant 需要明确对象和依据。',
    'resolved 仅用于具体修复已经真正完成或误会已经说清，并会清除未结状态。内部事件由客户端截掉，不要在正文解释数值、标签或系统机制。',
    '[/VEYR AFFECT]',
  ].join('\n')
}

export const parseVeyrAffectReply = (
  text: string,
  previous: VeyrAffectSnapshot | null | undefined,
  options: { blockCalmResolution?: boolean; forceGuilty?: boolean; enableFallback?: boolean } = {},
  now = Date.now(),
): {
  visibleText: string
  snapshot: VeyrAffectSnapshot
  event: VeyrAffectEvent | null
  diagnostic: VeyrAffectDiagnostic
} => {
  const trailer = text.match(/\s*⟦VA:([^⟧]{1,120})⟧\s*$/u)
  const markerPayload = trailer?.[1]?.trim() ?? null
  const visibleText = trailer && trailer.index !== undefined
    ? text.slice(0, trailer.index).trimEnd()
    : text

  let proposedEvent: VeyrAffectEvent | null = null
  let markerValid = false
  if (markerPayload) {
    const match = markerPayload.match(/^e=([a-z]+)$/u)
    const candidate = match?.[1] as VeyrAffectEvent | undefined
    if (candidate && VALID_EVENTS.has(candidate)) {
      proposedEvent = candidate
      markerValid = true
    }
  }

  const previousState = tickVeyrAffect(previous, now)

  if (options.forceGuilty === true) {
    return {
      visibleText,
      snapshot: transitionVeyrAffect(previous, 'guilty', now),
      event: 'guilty',
      diagnostic: {
        event: 'guilty',
        proposedEvent,
        source: 'forced',
        reason: 'current assistant reply triggered a continuity-drift protection; guilt remains unresolved until the concrete repair is completed',
        markerPayload,
      },
    }
  }

  if (markerValid && proposedEvent) {
    const externallyBlocked = options.blockCalmResolution === true
      && (proposedEvent === 'calm' || proposedEvent === 'resolved')
    const unresolvedCalmBlocked = previousState.unresolved && proposedEvent === 'calm'
    const negatedIndignantBlocked = proposedEvent === 'indignant'
      && hasExplicitNegatedIndignantCue(visibleText)
      && !hasUnnegatedSelfIndignantCue(visibleText)
    if (externallyBlocked || unresolvedCalmBlocked || negatedIndignantBlocked) {
      const reason = externallyBlocked
        ? 'valid marker returned, but calm/resolved is blocked by active continuity or response rail'
        : unresolvedCalmBlocked
          ? 'valid calm marker returned while an unresolved item is still active'
          : 'indignant marker contradicted by an explicit negated first-person anger cue in the visible reply'
      return {
        visibleText,
        snapshot: transitionVeyrAffect(previous, null, now),
        event: null,
        diagnostic: {
          event: null,
          proposedEvent,
          source: 'blocked',
          reason,
          markerPayload,
        },
      }
    }
    return {
      visibleText,
      snapshot: transitionVeyrAffect(previous, proposedEvent, now),
      event: proposedEvent,
      diagnostic: {
        event: proposedEvent,
        proposedEvent,
        source: 'marker',
        reason: 'valid VA marker returned by the assistant',
        markerPayload,
      },
    }
  }

  const fallbackEvent = options.enableFallback === false
    ? null
    : inferVeyrAffectEventFromReply(visibleText)

  if (fallbackEvent) {
    return {
      visibleText,
      snapshot: transitionVeyrAffect(previous, fallbackEvent, now),
      event: fallbackEvent,
      diagnostic: {
        event: fallbackEvent,
        proposedEvent: null,
        source: 'fallback',
        reason: markerPayload
          ? 'invalid VA marker; recovered from a high-confidence first-person cue in the assistant reply'
          : 'no VA marker; recovered from a high-confidence first-person cue in the assistant reply',
        markerPayload,
      },
    }
  }

  return {
    visibleText,
    snapshot: transitionVeyrAffect(previous, null, now),
    event: null,
    diagnostic: {
      event: null,
      proposedEvent: null,
      source: markerPayload ? 'invalid_marker' : 'none',
      reason: markerPayload
        ? 'VA marker was present but invalid, and no high-confidence assistant-self fallback cue matched'
        : 'no valid VA marker returned and no high-confidence assistant-self fallback cue matched',
      markerPayload,
    },
  }
}
