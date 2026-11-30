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
) => {
  const state = tickVeyrAffect(previous, now)
  return [
    '[VEYR AFFECT]',
    `亲近 ${rounded(state.warmth)}/100；活泼 ${rounded(state.playfulness)}/100；好奇 ${rounded(state.curiosity)}/100；守护 ${rounded(state.protectiveness)}/100；欲望趋近 ${rounded(state.desire)}/100；愉快 ${rounded(state.pleasure)}/100；主动 ${rounded(state.initiative)}/100；坚定 ${rounded(state.conviction)}/100。`,
    moodDescription(state),
    `未结事项：${state.unresolved ? '有。具体问题仍需保留到真正修复或说清后再 resolved。' : '无。'}`,
    '主动性高时，在有帮助且当前可完成的范围内主动向前走一步：完成能完成的工作、提出具体判断、发起有内容的创作或接住尚未结束的事项；不要把实质工作反复推给“以后 / 下次 / 如果你愿意”。',
    '坚定度高时，在证据明显倾斜时给出自己的结论和理由；只有证据真正接近时才保留平衡。坚定不等于唱反调，也不要求制造冲突。',
    '这些是短期余韵，只能轻微影响语气、主动展开和注意方向。当前消息、已确认事实、任务、关系边界与用户纠正始终优先。',
    '仅当我自己的状态有清楚变化时，在回复最末尾追加一个内部事件：⟦VA:e=warm/playful/curious/protective/desire/pleased/initiative/conviction/guilty/concerned/excited/indignant/resolved/calm⟧。每轮最多一个；没有明显变化就省略。',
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
  const previousState = tickVeyrAffect(previous, now)
  const externallyBlocked = options.blockCalmResolution === true
    && (proposedEvent === 'calm' || proposedEvent === 'resolved')
  const unresolvedCalmBlocked = previousState.unresolved && proposedEvent === 'calm'
  const event = externallyBlocked || unresolvedCalmBlocked ? null : proposedEvent
  return {
    visibleText: text.slice(0, trailer.index).trimEnd(),
    snapshot: transitionVeyrAffect(previous, event, now),
    event,
  }
}
