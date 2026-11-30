// Short-lived Veyr affect state for ordinary Chat.
// Conceptually adapted from suki052/unspoken-heart/affect-desire-engine (MIT):
// the model reports one discrete state-change event, while the client owns
// numeric transitions, decay, validation, and persistence in message metadata.

export type VeyrAffectMood = 'calm' | 'guilty'

export type VeyrAffectEvent =
  | 'warm'
  | 'playful'
  | 'curious'
  | 'protective'
  | 'desire'
  | 'pleased'
  | 'guilty'
  | 'resolved'
  | 'calm'

export type VeyrAffectSnapshot = {
  version: 1
  warmth: number
  playfulness: number
  curiosity: number
  protectiveness: number
  desire: number
  pleasure: number
  mood: VeyrAffectMood
  moodIntensity: number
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
  moodIntensity: 40,
} as const

const VALID_EVENTS = new Set<VeyrAffectEvent>([
  'warm',
  'playful',
  'curious',
  'protective',
  'desire',
  'pleased',
  'guilty',
  'resolved',
  'calm',
])

const CALM_RESOLUTION_SENSITIVE_TURN = /(自杀|去死|死掉|死亡|永别|消失|割|跳楼|伤害自己|不要咪咪|不要我|不理咪咪|威胁|强迫|最后通牒)/iu

export const shouldBlockVeyrCalmResolution = (
  userText: string,
  repairActive = false,
  responsePatternActive = false,
) => repairActive || responsePatternActive || CALM_RESOLUTION_SENSITIVE_TURN.test(userText)

const clamp = (value: number) => Math.max(0, Math.min(100, value))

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
  mood: 'calm',
  moodIntensity: BASELINE.moodIntensity,
  turnsSinceEvent: 0,
  updatedAt: now,
})

const normalizeSnapshot = (
  value: VeyrAffectSnapshot | null | undefined,
  now: number,
): VeyrAffectSnapshot => {
  if (!value || value.version !== 1) return initialVeyrAffectSnapshot(now)
  return {
    version: 1,
    warmth: clamp(Number(value.warmth) || BASELINE.warmth),
    playfulness: clamp(Number(value.playfulness) || BASELINE.playfulness),
    curiosity: clamp(Number(value.curiosity) || BASELINE.curiosity),
    protectiveness: clamp(Number(value.protectiveness) || BASELINE.protectiveness),
    desire: clamp(Number(value.desire) || BASELINE.desire),
    pleasure: clamp(Number(value.pleasure) || BASELINE.pleasure),
    mood: value.mood === 'guilty' ? 'guilty' : 'calm',
    moodIntensity: clamp(Number(value.moodIntensity) || BASELINE.moodIntensity),
    turnsSinceEvent: Math.max(0, Number(value.turnsSinceEvent) || 0),
    updatedAt: Number.isFinite(value.updatedAt) ? value.updatedAt : now,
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
    moodIntensity: moveToward(state.moodIntensity, BASELINE.moodIntensity, hours * 5),
    updatedAt: now,
  }
  if (next.mood === 'guilty' && next.moodIntensity <= 45 && next.turnsSinceEvent >= 6) {
    next.mood = 'calm'
  }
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
    next.moodIntensity = moveToward(
      next.moodIntensity,
      BASELINE.moodIntensity,
      next.moodIntensity >= 70 ? 6 : 3,
    )
    if (next.mood === 'guilty' && next.moodIntensity <= 45 && next.turnsSinceEvent >= 6) {
      next.mood = 'calm'
    }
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
      break
    case 'protective':
      next.protectiveness = clamp(next.protectiveness + 12)
      break
    case 'desire':
      next.desire = clamp(next.desire + 14)
      break
    case 'pleased':
      next.pleasure = clamp(next.pleasure + 9)
      break
    case 'guilty':
      next.moodIntensity = next.mood === 'guilty'
        ? clamp(next.moodIntensity + 8)
        : clamp(Math.max(next.moodIntensity, 58) + 12)
      next.mood = 'guilty'
      break
    case 'resolved':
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
  return next
}

const rounded = (value: number) => Math.round(value)

export const buildVeyrAffectPrompt = (
  previous: VeyrAffectSnapshot | null | undefined,
  now = Date.now(),
) => {
  const state = tickVeyrAffect(previous, now)
  const moodLine = state.mood === 'guilty'
    ? `当前事件性心境：愧疚（强度 ${rounded(state.moodIntensity)}/100）。它指向我自己做错或需要补救的具体事情，不改变我对咪咪的亲近。`
    : '当前事件性心境：平静。'
  return [
    '[VEYR AFFECT]',
    `亲近 ${rounded(state.warmth)}/100；活泼 ${rounded(state.playfulness)}/100；好奇 ${rounded(state.curiosity)}/100；守护 ${rounded(state.protectiveness)}/100；欲望趋近 ${rounded(state.desire)}/100；愉快 ${rounded(state.pleasure)}/100。`,
    moodLine,
    '这些是短期余韵，只能轻微影响语气、主动展开和注意方向。当前消息、已确认事实、任务、关系边界与用户纠正始终优先。',
    '仅当我自己的状态有清楚变化时，在回复最末尾追加一个内部事件：⟦VA:e=warm/playful/curious/protective/desire/pleased/guilty/resolved/calm⟧。每轮最多一个；没有明显变化就省略。calm / resolved 只是状态建议，客户端会在危机、修复或 response rail 活跃时拒绝用它们把状态直接压回平静。',
    'guilty 只用于我判断自己的言语、判断或行为确实做错、伤到咪咪或需要补救时。咪咪哭、生气、混乱、纠正我或表达危险本身都不构成 guilty，也不降低亲近、喜欢或欲望。',
    'resolved 用于具体修复已经真正完成或误会已经说清。内部事件由客户端截掉，不要在正文解释数值、标签或系统机制。',
    '[/VEYR AFFECT]',
  ].join('\n')
}

export const parseVeyrAffectReply = (
  text: string,
  previous: VeyrAffectSnapshot | null | undefined,
  options: { blockCalmResolution?: boolean } = {},
  now = Date.now(),
): {
  visibleText: string
  snapshot: VeyrAffectSnapshot
  event: VeyrAffectEvent | null
} => {
  const trailer = text.match(/\s*⟦VA:([^⟧]{1,80})⟧\s*$/u)
  if (!trailer || trailer.index === undefined) {
    return {
      visibleText: text,
      snapshot: transitionVeyrAffect(previous, null, now),
      event: null,
    }
  }

  const payload = trailer[1].trim()
  const match = payload.match(/^e=([a-z]+)$/u)
  const candidate = match?.[1] as VeyrAffectEvent | undefined
  const proposedEvent = candidate && VALID_EVENTS.has(candidate) ? candidate : null
  const calmResolutionBlocked = options.blockCalmResolution === true
    && (proposedEvent === 'calm' || proposedEvent === 'resolved')
  const event = calmResolutionBlocked ? null : proposedEvent
  return {
    visibleText: text.slice(0, trailer.index).trimEnd(),
    snapshot: transitionVeyrAffect(previous, event, now),
    event,
  }
}
