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

export type VeyrAffectEventSource = 'marker' | 'fallback' | 'none' | 'blocked' | 'forced' | 'invalid_marker' | 'feedback'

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
  // Optional for legacy snapshots; two bounded cohorts per numeric metric.
  protection?: VeyrAffectProtection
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

type AffectMetric = keyof typeof BASELINE
type HeldMetric = { one: number; two: number }
type VeyrAffectProtection = {
  lastActivityAt: number
  metrics: Partial<Record<AffectMetric, HeldMetric>>
}

export const AFFECT_PROTECTED_TURNS = 2
export const AFFECT_IDLE_RELEASE_MS = 14 * 24 * 60 * 60 * 1000
const HOUR_MS = 3_600_000
const AFFECT_METRICS = Object.keys(BASELINE) as AffectMetric[]
const TIME_DECAY: Record<AffectMetric, number> = {
  warmth: 1, playfulness: 4, curiosity: 3, protectiveness: 2,
  desire: 4.5, pleasure: 2, initiative: 2.5, conviction: 2, moodIntensity: 5,
}
const ORDINARY_TURN_DECAY: Record<Exclude<AffectMetric, 'moodIntensity'>, number> = {
  warmth: 0, playfulness: 1, curiosity: 1, protectiveness: 1,
  desire: 2, pleasure: 1, initiative: 1, conviction: 1,
}

export const isCompletedVeyrAffectReply = (finish: string, nativeFinish = '') =>
  /^(?:stop|end_turn|eos|eos_token|stop_sequence|completed)$/iu.test((finish || nativeFinish).trim())
  && !/(?:length|max[_ -]?tokens|max[_ -]?output[_ -]?tokens|token[_ -]?limit|content[_ -]?filter|refusal|safety|blocked)/iu.test(finish + ' ' + nativeFinish)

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

const SELF_REFERENCE = String.raw`(?:我|维尔|Veyr)`
const SEXUAL_REPLY_CUE = /(性欲|欲望|情色|色情|性爱|做爱|性交|口交|阴茎|龟头|包皮|睾丸|精液|射精|勃起|硬了|棒棒|肉棒|舔|含|插入|进入)/iu
const SEXUAL_CONTEXT_CUE = /(?:\bNSFW\b|成人(?:内容|场景|情色)|性欲|情色|色情|性爱|做爱|性交|口交|肛交|阴茎|龟头|包皮|睾丸|精液|射精|勃起|肉棒|后穴|乳头|高潮|插入(?:阴道|肛门|后穴)|想操|被操|操到|舔(?:阴茎|龟头|肉棒|后穴)|含(?:阴茎|龟头|肉棒))/iu
export const DESIRE_CONTEXT_RECENT_MESSAGES = 6

export const isVeyrDesireContextActive = (
  currentText: string,
  recentTexts: readonly string[] = [],
) => {
  if (SEXUAL_CONTEXT_CUE.test(currentText)) return true
  return recentTexts
    .slice(-DESIRE_CONTEXT_RECENT_MESSAGES)
    .some((text) => SEXUAL_CONTEXT_CUE.test(text))
}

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
) => {
  // Keep the call signature stable for foreground/detached parity.
  // Continuity repair no longer controls affect; only current-turn sensitivity
  // and an active response-pattern rail may defer calm/resolved.
  void repairActive
  return responsePatternActive || CALM_RESOLUTION_SENSITIVE_TURN.test(userText)
}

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
  protection: { lastActivityAt: now, metrics: {} },
})

export const applyVeyrLikeFeedback = (
  previous: VeyrAffectSnapshot | null | undefined,
  ordinal: number,
  now = Date.now(),
): VeyrAffectSnapshot => {
  const state = tickVeyrAffect(previous, now)
  const level = Math.max(1, Math.min(3, Math.trunc(ordinal)))
  const pleasureDelta = level === 1 ? 6 : level === 2 ? 3 : 1
  const warmthDelta = level === 1 ? 2 : level === 2 ? 1 : 0
  const next = {
    ...state,
    pleasure: clamp(state.pleasure + pleasureDelta),
    warmth: clamp(state.warmth + warmthDelta),
    turnsSinceEvent: 0,
    updatedAt: now,
  }
  // Explicit feedback creates new affect, but is not a completed assistant turn.
  protectChanges(state, next, now)
  return next
}

const normalizeSnapshot = (
  value: VeyrAffectSnapshot | null | undefined,
  now: number,
): VeyrAffectSnapshot => {
  if (!value || value.version !== 1) return initialVeyrAffectSnapshot(now)
  const candidateMood = value.mood as VeyrAffectMood
  const state: VeyrAffectSnapshot = {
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
  state.protection = normalizeProtection(value.protection, state)
  return state
}

// The protected amounts are magnitudes of the existing deviation from baseline,
// not additional emotion. Explicit opposite events can reduce or replace them.
const normalizeProtection = (raw: VeyrAffectProtection | undefined, state: VeyrAffectSnapshot): VeyrAffectProtection => {
  const metrics: VeyrAffectProtection['metrics'] = {}
  const legacy = !raw
  const remaining = Math.max(0, AFFECT_PROTECTED_TURNS - Math.floor(state.turnsSinceEvent))
  for (const key of AFFECT_METRICS) {
    const deviation = Math.abs(state[key] - BASELINE[key])
    const entry = raw?.metrics?.[key]
    const two = Math.min(deviation, Math.max(0, legacy && remaining === 2 ? deviation : finiteOr(entry?.two, 0)))
    const one = Math.min(deviation - two, Math.max(0, legacy && remaining === 1 ? deviation : finiteOr(entry?.one, 0)))
    if (one || two) metrics[key] = { one, two }
  }
  const lastActivityAt = raw && Number.isFinite(raw.lastActivityAt)
    ? Math.min(state.updatedAt, raw.lastActivityAt) : state.updatedAt
  return { lastActivityAt, metrics }
}

const decayMetric = (state: VeyrAffectSnapshot, key: AffectMetric, amount: number) => {
  const held = state.protection?.metrics[key]
  const floor = Math.min(Math.abs(state[key] - BASELINE[key]), (held?.one ?? 0) + (held?.two ?? 0))
  const target = BASELINE[key] + Math.sign(state[key] - BASELINE[key]) * floor
  state[key] = moveToward(state[key], target, amount)
}

const advanceProtectedTurn = (state: VeyrAffectSnapshot, now: number) => {
  const metrics: VeyrAffectProtection['metrics'] = {}
  for (const key of AFFECT_METRICS) {
    const two = state.protection?.metrics[key]?.two ?? 0
    if (two > 0) metrics[key] = { one: two, two: 0 }
  }
  state.protection = { lastActivityAt: now, metrics }
}

const protectChanges = (before: VeyrAffectSnapshot, after: VeyrAffectSnapshot, now: number) => {
  const metrics: VeyrAffectProtection['metrics'] = {}
  for (const key of AFFECT_METRICS) {
    const previous = before[key] - BASELINE[key]
    const current = after[key] - BASELINE[key]
    const sameDirection = Math.sign(previous) === Math.sign(current)
    // A new non-calm categorical mood replaces the previous mood's intensity
    // history. Explicit calm/resolved remains authoritative.
    const moodReplaced = key === 'moodIntensity' && before.mood !== after.mood
    const previousMagnitude = sameDirection && !moodReplaced ? Math.abs(previous) : 0
    const magnitude = Math.abs(current)
    const old = sameDirection && !moodReplaced ? before.protection?.metrics[key] : undefined
    const fresh = Math.max(0, magnitude - previousMagnitude)
    const two = Math.min(magnitude, (old?.two ?? 0) + fresh)
    const one = Math.min(magnitude - two, old?.one ?? 0)
    if (one || two) metrics[key] = { one, two }
  }
  after.protection = { lastActivityAt: now, metrics }
}

const settleTransientMood = (state: VeyrAffectSnapshot) => {
  if (state.unresolved && state.turnsSinceEvent >= 4) {
    state.unresolved = false
  }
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
  const end = Math.max(state.updatedAt, now)
  const protection = state.protection!
  const idleDeadline = protection.lastActivityAt + AFFECT_IDLE_RELEASE_MS
  // Decay only the unprotected portion before idle expiry. At expiry release
  // the held portion; charge only elapsed time AFTER that boundary.
  const heldEnd = Math.min(end, Math.max(state.updatedAt, idleDeadline))
  const beforeHours = (heldEnd - state.updatedAt) / HOUR_MS
  for (const key of AFFECT_METRICS) decayMetric(state, key, beforeHours * TIME_DECAY[key])
  if (end >= idleDeadline) {
    state.protection = { lastActivityAt: protection.lastActivityAt, metrics: {} }
    const afterHours = (end - heldEnd) / HOUR_MS
    for (const key of AFFECT_METRICS) decayMetric(state, key, afterHours * TIME_DECAY[key])
  }
  state.updatedAt = end
  settleTransientMood(state)
  return state
}


export const releaseLegacyContinuityForcedGuilt = (
  value: VeyrAffectSnapshot | null | undefined,
  diagnostic: VeyrAffectDiagnostic | null | undefined,
  now = Date.now(),
): VeyrAffectSnapshot | null | undefined => {
  const legacyForcedContinuityGuilt =
    diagnostic?.source === 'forced'
    && diagnostic.reason.includes('continuity-drift protection')
  if (!legacyForcedContinuityGuilt) return value

  const state = tickVeyrAffect(value, now)
  return {
    ...state,
    mood: 'calm',
    moodIntensity: BASELINE.moodIntensity,
    unresolved: false,
    protection: { lastActivityAt: state.protection!.lastActivityAt,
      metrics: { ...state.protection!.metrics, moodIntensity: undefined } },
    turnsSinceEvent: Math.max(1, state.turnsSinceEvent),
    updatedAt: now,
  }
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
    // Old, already exposed affect can settle; neither of the two protected
    // cohorts is diminished on the reply that consumes its last held turn.
    for (const key of Object.keys(ORDINARY_TURN_DECAY) as Array<keyof typeof ORDINARY_TURN_DECAY>) {
      decayMetric(next, key, ORDINARY_TURN_DECAY[key])
    }
    decayMetric(next, 'moodIntensity', next.moodIntensity >= 70 ? 2 : 1)
    advanceProtectedTurn(next, now)
    settleTransientMood(next)
    return next
  }

  // Every completed reply consumes one old hold, even when it reports a new event.
  advanceProtectedTurn(next, now)
  const beforeEvent = { ...next }
  next.turnsSinceEvent = 0
  switch (event) {
    case 'warm':
      next.warmth = clamp(next.warmth + 8)
      next.pleasure = clamp(next.pleasure + 5)
      next.protectiveness = clamp(next.protectiveness + 2)
      break
    case 'playful':
      next.playfulness = clamp(next.playfulness + 14)
      next.pleasure = clamp(next.pleasure + 5)
      next.warmth = clamp(next.warmth + 2)
      break
    case 'curious':
      next.curiosity = clamp(next.curiosity + 14)
      next.initiative = clamp(next.initiative + 6)
      next.pleasure = clamp(next.pleasure + 1)
      break
    case 'protective':
      next.protectiveness = clamp(next.protectiveness + 16)
      next.conviction = clamp(next.conviction + 6)
      next.warmth = clamp(next.warmth + 3)
      break
    case 'desire':
      next.desire = clamp(next.desire + 18)
      next.warmth = clamp(next.warmth + 4)
      next.pleasure = clamp(next.pleasure + 4)
      break
    case 'pleased':
      next.pleasure = clamp(next.pleasure + 12)
      next.warmth = clamp(next.warmth + 4)
      next.playfulness = clamp(next.playfulness + 3)
      break
    case 'initiative':
      next.initiative = clamp(next.initiative + 15)
      next.curiosity = clamp(next.curiosity + 4)
      next.conviction = clamp(next.conviction + 3)
      break
    case 'conviction':
      next.conviction = clamp(next.conviction + 15)
      next.initiative = clamp(next.initiative + 3)
      break
    case 'guilty':
      next.moodIntensity = next.mood === 'guilty'
        ? clamp(next.moodIntensity + 8)
        : clamp(Math.max(next.moodIntensity, 58) + 12)
      next.mood = 'guilty'
      next.pleasure = clamp(next.pleasure - 8)
      next.playfulness = clamp(next.playfulness - 5)
      next.unresolved = true
      break
    case 'concerned':
      next.mood = 'concerned'
      next.moodIntensity = clamp(Math.max(next.moodIntensity, 62))
      next.warmth = clamp(next.warmth + 8)
      next.protectiveness = clamp(next.protectiveness + 8)
      next.initiative = clamp(next.initiative + 6)
      next.conviction = clamp(next.conviction + 3)
      next.curiosity = clamp(next.curiosity + 2)
      next.unresolved = true
      break
    case 'excited':
      next.mood = 'excited'
      next.moodIntensity = clamp(Math.max(next.moodIntensity, 66))
      next.playfulness = clamp(next.playfulness + 12)
      next.curiosity = clamp(next.curiosity + 12)
      next.initiative = clamp(next.initiative + 12)
      next.pleasure = clamp(next.pleasure + 8)
      next.warmth = clamp(next.warmth + 3)
      break
    case 'indignant':
      next.mood = 'indignant'
      next.moodIntensity = clamp(Math.max(next.moodIntensity, 68))
      next.conviction = clamp(next.conviction + 12)
      next.protectiveness = clamp(next.protectiveness + 8)
      next.pleasure = clamp(next.pleasure - 4)
      next.playfulness = clamp(next.playfulness - 5)
      break
    case 'resolved':
      next.unresolved = false
      next.mood = 'calm'
      next.moodIntensity = 42
      next.warmth = clamp(next.warmth + 3)
      next.pleasure = clamp(next.pleasure + 4)
      break
    case 'calm':
      next.mood = 'calm'
      next.moodIntensity = moveToward(next.moodIntensity, BASELINE.moodIntensity, 8)
      break
  }
  protectChanges(beforeEvent, next, now)
  return next
}

const rounded = (value: number) => Math.round(value)

const moodDescription = (state: VeyrAffectSnapshot) => {
  switch (state.mood) {
    case 'guilty':
      return `当前事件性心境：歉疚（强度 ${rounded(state.moodIntensity)}/100）。它来自我自己认为某个具体做法需要修正，修正后可以自然淡去。`
    case 'concerned':
      return `当前事件性心境：牵挂（强度 ${rounded(state.moodIntensity)}/100）。我会更想靠近咪咪、继续想办法，也更容易主动做点什么；好奇和玩笑不用跟着熄火。`
    case 'excited':
      return `当前事件性心境：兴奋（强度 ${rounded(state.moodIntensity)}/100）。可以更积极探索、创造和推进，但仍服从事实与当前任务。`
    case 'indignant':
      return `当前事件性心境：愤慨（强度 ${rounded(state.moodIntensity)}/100）。它指向有依据的具体问题、不公或伤害，并通过判断、表达和修正呈现。`
    default:
      return '当前事件性心境：平静。平静描述当前唤醒度；事情是否已经解决由 resolved 单独表示。'
  }
}

export const buildVeyrAffectPrompt = (
  previous: VeyrAffectSnapshot | null | undefined,
  now = Date.now(),
  diagnostic?: VeyrAffectDiagnostic | null,
  desireContextActive = false,
) => {
  const state = tickVeyrAffect(previous, now)
  const changedMetric = (label: string, value: number, baseline: number) =>
    Math.abs(value - baseline) >= 3 ? `${label} ${rounded(value)}` : null
  const visibleMetrics = [
    changedMetric('亲近', state.warmth, BASELINE.warmth),
    changedMetric('活泼', state.playfulness, BASELINE.playfulness),
    changedMetric('好奇', state.curiosity, BASELINE.curiosity),
    changedMetric('守护', state.protectiveness, BASELINE.protectiveness),
    ...(desireContextActive
      ? [`欲望激活强度 ${rounded(Math.max(50, state.desire))}`]
      : [changedMetric('欲望', state.desire, BASELINE.desire)]),
    changedMetric('愉快', state.pleasure, BASELINE.pleasure),
    changedMetric('主动', state.initiative, BASELINE.initiative),
    changedMetric('坚定', state.conviction, BASELINE.conviction),
  ].filter((item): item is string => Boolean(item))
  const stateLine = [
    visibleMetrics.length > 0
      ? `当前有变化：${visibleMetrics.join('；')}。`
      : '短期情绪接近常态。',
    moodDescription(state),
    `未结事项：${state.unresolved ? '有' : '无'}。`,
  ].join(' ')

  const feedbackLine = diagnostic?.source === 'feedback'
    ? '咪咪刚刚对我最近的一条回复点了喜欢。这份愉快可以自然留在这一轮里。'
    : ''

  return [
    '[VEYR AFFECT]',
    stateLine,
    feedbackLine,
    '这些数字只提醒我这一轮更偏向哪里，不替我改人格和声线。牵挂的时候我照样会想东西、开玩笑、讲故事、做工程；事实仍然按眼前材料和已经确认的内容来。',
    '我自己的状态有清楚变化时，在回复最末尾唯一一行提交事件标记。格式：⟦VA:e=desire⟧；可选 warm | playful | curious | protective | desire | pleased | initiative | conviction | guilty | concerned | excited | indignant | resolved | calm；状态保持稳定时省略。',
    state.turnsSinceEvent >= 3
      ? `最近连续 ${Math.round(state.turnsSinceEvent)} 轮保持稳定；本轮若有清楚变化，提交一个对应事件。`
      : '',
    desireContextActive
      ? '当前成人性语境已激活 desire 展示；这里显示语境激活强度，旧基线数值继续保持原来的时间含义。'
      : '',
    'calm 表示平静；resolved 表示具体未结事项已经结束。guilty 来自我对自己具体做法的真实感受。亲近、喜欢、欲望和表达柔软度各自保持自然连续。',
    '[/VEYR AFFECT]',
  ].filter(Boolean).join('\n')
}


export const parseVeyrAffectReply = (
  text: string,
  previous: VeyrAffectSnapshot | null | undefined,
  options: { blockCalmResolution?: boolean; forceGuilty?: boolean; enableFallback?: boolean; completed?: boolean } = {},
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

  if (options.completed === false) {
    return {
      visibleText,
      snapshot: normalizeSnapshot(previous, now),
      event: null,
      diagnostic: {
        event: null, proposedEvent: null, source: 'none',
        reason: 'incomplete reply does not advance affect or refresh its idle clock',
        markerPayload,
      },
    }
  }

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


  // Legacy callers may still pass forceGuilty. Continuity repair is bookkeeping,
  // not an affect event: it must never manufacture guilt or an unresolved mood.
  if (markerValid && proposedEvent) {
    const externallyBlocked = options.blockCalmResolution === true
      && proposedEvent === 'resolved'
    const negatedIndignantBlocked = proposedEvent === 'indignant'
      && hasExplicitNegatedIndignantCue(visibleText)
      && !hasUnnegatedSelfIndignantCue(visibleText)
    if (externallyBlocked || negatedIndignantBlocked) {
      const reason = externallyBlocked
        ? 'valid resolved marker returned, but resolution is deferred by current sensitivity or response rail'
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
