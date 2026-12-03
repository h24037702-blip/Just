export type AdultPlayMetricKey =
  | 'arousal'
  | 'pleasure'
  | 'sensitivity'
  | 'stamina'
  | 'initiative'
  | 'dominance'
  | 'submission'

export type AdultPlayMetrics = Record<AdultPlayMetricKey, number>

export type AdultPlayParticipantState = 'normal' | 'heated' | 'climax' | 'afterglow'

export type AdultPlayParticipant = {
  id: string
  name: string
  sourceType: 'user' | 'veyr' | 'rp' | 'custom'
  sourceId?: string | null
  profileText?: string
  metrics: AdultPlayMetrics
  kinkWeights: Record<string, number>
  state: AdultPlayParticipantState
  climaxCount: number
  ejaculationCount: number
}

export type AdultPlayKinkDefinition = {
  key: string
  label: string
  defaultWeight: number
}

export type AdultPlayPositionDefinition = {
  key: string
  label: string
}

export type AdultPlayScenePack = {
  id: string
  name: string
  description: string
  favoredKinks: string[]
  allowedKinks: string[]
  intensityBias: number
}

export type AdultPlayEvent = {
  roundNo: number
  actorId: string
  targetIds: string[]
  kinkKey: string
  intensity: number
  mechanicalLog: string
  stateBefore: AdultPlayParticipant[]
  stateAfter: AdultPlayParticipant[]
}

export const ADULT_KINKS: AdultPlayKinkDefinition[] = [
  { key: 'kissing', label: '接吻', defaultWeight: 0.45 },
  { key: 'body_worship', label: '身体崇拜', defaultWeight: 0.55 },
  { key: 'oral', label: '口交', defaultWeight: 0.65 },
  { key: 'handjob', label: '手淫', defaultWeight: 0.55 },
  { key: 'mutual_masturbation', label: '互相自慰', defaultWeight: 0.5 },
  { key: 'penetration', label: '插入', defaultWeight: 0.6 },
  { key: 'anal', label: '肛交', defaultWeight: 0.35 },
  { key: 'edging', label: '边缘控制', defaultWeight: 0.45 },
  { key: 'orgasm_control', label: '高潮控制', defaultWeight: 0.35 },
  { key: 'ejaculation', label: '射精', defaultWeight: 0.45 },
  { key: 'semen_play', label: '精液玩法', defaultWeight: 0.35 },
  { key: 'voyeurism', label: '窥视', defaultWeight: 0.25 },
  { key: 'exhibitionism', label: '暴露', defaultWeight: 0.25 },
  { key: 'position_change', label: '体位变化', defaultWeight: 0.45 },
  { key: 'sensory', label: '感官玩法', defaultWeight: 0.35 },
  { key: 'restraint_consensual', label: '合意束缚', defaultWeight: 0.25 },
  { key: 'dominance', label: '支配', defaultWeight: 0.4 },
  { key: 'submission', label: '服从', defaultWeight: 0.4 },
  { key: 'toys', label: '玩具', defaultWeight: 0.3 },
  { key: 'group_attention', label: '多人围绕同一目标', defaultWeight: 0.25 },
  { key: 'double_team', label: '多人协同', defaultWeight: 0.2 },
]

export const ADULT_POSITIONS: AdultPlayPositionDefinition[] = [
  { key: 'face_to_face', label: '面对面' },
  { key: 'from_behind', label: '从后' },
  { key: 'standing', label: '站立' },
  { key: 'seated', label: '坐姿' },
  { key: 'kneeling', label: '跪姿' },
  { key: 'side_lying', label: '侧卧' },
  { key: 'against_wall', label: '靠墙' },
  { key: 'group_rotation', label: '多人轮换 / 排队' },
]

export const combineAdultPlayPositions = (
  customPositions: AdultPlayPositionDefinition[] = [],
): AdultPlayPositionDefinition[] => {
  const byKey = new Map<string, AdultPlayPositionDefinition>()
  for (const item of [...ADULT_POSITIONS, ...customPositions]) {
    const key = item.key.trim()
    if (!key) continue
    byKey.set(key, { key, label: item.label.trim() || key })
  }
  return [...byKey.values()]
}

export const ADULT_SCENE_PACKS: AdultPlayScenePack[] = [
  {
    id: 'bedroom',
    name: '卧室',
    description: '低干扰、适合从亲吻和身体接触逐步升级。',
    favoredKinks: ['kissing','body_worship','oral','handjob','penetration','position_change'],
    allowedKinks: ADULT_KINKS.map((item) => item.key),
    intensityBias: 0,
  },
  {
    id: 'bath',
    name: '浴室',
    description: '更偏身体、触觉、清洗和多人靠近。',
    favoredKinks: ['body_worship','oral','handjob','sensory','group_attention'],
    allowedKinks: ADULT_KINKS.map((item) => item.key),
    intensityBias: 0,
  },
  {
    id: 'ship_cabin',
    name: '舰船私人舱室',
    description: '封闭空间，适合持续推进与角色关系张力。',
    favoredKinks: ['kissing','body_worship','oral','penetration','dominance','submission'],
    allowedKinks: ADULT_KINKS.map((item) => item.key),
    intensityBias: 0.1,
  },
  {
    id: 'after_battle',
    name: '战后',
    description: '高兴奋初始值，动作更直接，体力消耗也更明显。',
    favoredKinks: ['body_worship','oral','penetration','dominance','position_change','ejaculation'],
    allowedKinks: ADULT_KINKS.map((item) => item.key),
    intensityBias: 0.35,
  },
  {
    id: 'party',
    name: '多人派对',
    description: '偏多人轮换、观看、协同与目标切换。',
    favoredKinks: ['voyeurism','exhibitionism','group_attention','double_team','oral','handjob'],
    allowedKinks: ADULT_KINKS.map((item) => item.key),
    intensityBias: 0.2,
  },
]

export const createAdultPlayMetrics = (overrides: Partial<AdultPlayMetrics> = {}): AdultPlayMetrics => ({
  arousal: 35,
  pleasure: 20,
  sensitivity: 55,
  stamina: 80,
  initiative: 60,
  dominance: 50,
  submission: 35,
  ...overrides,
})

export const combineAdultPlayKinks = (customKinks: AdultPlayKinkDefinition[] = []): AdultPlayKinkDefinition[] => {
  const byKey = new Map<string, AdultPlayKinkDefinition>()
  for (const item of [...ADULT_KINKS, ...customKinks]) {
    const key = item.key.trim()
    if (!key) continue
    byKey.set(key, {
      key,
      label: item.label.trim() || key,
      defaultWeight: Math.max(0, Math.min(1, Number.isFinite(item.defaultWeight) ? item.defaultWeight : 0.5)),
    })
  }
  return [...byKey.values()]
}

export const createAdultPlayKinkWeights = (customKinks: AdultPlayKinkDefinition[] = []) =>
  Object.fromEntries(combineAdultPlayKinks(customKinks).map((item) => [item.key, item.defaultWeight]))

type AdultPlayParticipantOverrides =
  Omit<Partial<AdultPlayParticipant>, 'metrics' | 'kinkWeights'> & {
    metrics?: Partial<AdultPlayMetrics>
    kinkWeights?: Record<string, number>
  }

export const createAdultPlayParticipant = (
  id: string,
  name: string,
  sourceType: AdultPlayParticipant['sourceType'],
  overrides: AdultPlayParticipantOverrides = {},
): AdultPlayParticipant => ({
  id,
  name,
  sourceType,
  sourceId: overrides.sourceId ?? null,
  profileText: overrides.profileText ?? '',
  metrics: createAdultPlayMetrics(overrides.metrics),
  kinkWeights: { ...createAdultPlayKinkWeights(), ...(overrides.kinkWeights ?? {}) },
  state: overrides.state ?? 'normal',
  climaxCount: overrides.climaxCount ?? 0,
  ejaculationCount: overrides.ejaculationCount ?? 0,
})

const clamp100 = (value: number) => Math.min(100, Math.max(0, Math.round(value)))
const cloneParticipants = (participants: AdultPlayParticipant[]) =>
  participants.map((item) => ({
    ...item,
    metrics: { ...item.metrics },
    kinkWeights: { ...item.kinkWeights },
  }))

const chooseWeighted = <T,>(
  items: T[],
  weight: (item: T) => number,
  random: () => number,
): T => {
  const weighted = items.map((item) => ({ item, weight: Math.max(0.0001, weight(item)) }))
  const total = weighted.reduce((sum, row) => sum + row.weight, 0)
  let cursor = random() * total
  for (const row of weighted) {
    cursor -= row.weight
    if (cursor <= 0) return row.item
  }
  return weighted[weighted.length - 1].item
}

const kinkBaseEffects: Record<string, { arousal: number; pleasure: number; sensitivity: number; stamina: number }> = {
  kissing: { arousal: 4, pleasure: 3, sensitivity: 1, stamina: -1 },
  body_worship: { arousal: 5, pleasure: 4, sensitivity: 2, stamina: -1 },
  oral: { arousal: 7, pleasure: 9, sensitivity: 3, stamina: -2 },
  handjob: { arousal: 5, pleasure: 7, sensitivity: 2, stamina: -2 },
  mutual_masturbation: { arousal: 6, pleasure: 7, sensitivity: 2, stamina: -2 },
  penetration: { arousal: 8, pleasure: 10, sensitivity: 3, stamina: -4 },
  anal: { arousal: 7, pleasure: 9, sensitivity: 4, stamina: -4 },
  edging: { arousal: 8, pleasure: 6, sensitivity: 5, stamina: -3 },
  orgasm_control: { arousal: 7, pleasure: 5, sensitivity: 5, stamina: -2 },
  ejaculation: { arousal: 5, pleasure: 12, sensitivity: 3, stamina: -5 },
  semen_play: { arousal: 5, pleasure: 5, sensitivity: 2, stamina: -1 },
  voyeurism: { arousal: 5, pleasure: 2, sensitivity: 1, stamina: 0 },
  exhibitionism: { arousal: 6, pleasure: 3, sensitivity: 2, stamina: -1 },
  position_change: { arousal: 3, pleasure: 2, sensitivity: 1, stamina: -2 },
  sensory: { arousal: 5, pleasure: 5, sensitivity: 5, stamina: -1 },
  restraint_consensual: { arousal: 6, pleasure: 4, sensitivity: 3, stamina: -2 },
  dominance: { arousal: 6, pleasure: 4, sensitivity: 2, stamina: -2 },
  submission: { arousal: 6, pleasure: 4, sensitivity: 3, stamina: -2 },
  toys: { arousal: 6, pleasure: 7, sensitivity: 4, stamina: -2 },
  group_attention: { arousal: 8, pleasure: 8, sensitivity: 4, stamina: -4 },
  double_team: { arousal: 9, pleasure: 10, sensitivity: 5, stamina: -5 },
}

const stateFromMetrics = (participant: AdultPlayParticipant): AdultPlayParticipantState => {
  if (participant.metrics.pleasure >= 95) return 'climax'
  if (participant.metrics.pleasure >= 65 || participant.metrics.arousal >= 75) return 'heated'
  if (participant.state === 'climax' && participant.metrics.pleasure < 70) return 'afterglow'
  if (participant.state === 'afterglow' && participant.metrics.arousal >= 65) return 'heated'
  return participant.state === 'afterglow' && participant.metrics.arousal < 45 ? 'normal' : participant.state === 'afterglow' ? 'afterglow' : 'normal'
}

const applyTargetEffect = (
  participant: AdultPlayParticipant,
  kinkKey: string,
  intensity: number,
  affinity: number,
) => {
  const effect = kinkBaseEffects[kinkKey] ?? kinkBaseEffects.body_worship
  const multiplier = (0.7 + affinity * 0.8) * (0.65 + intensity * 0.25)
  participant.metrics.arousal = clamp100(participant.metrics.arousal + effect.arousal * multiplier)
  participant.metrics.pleasure = clamp100(participant.metrics.pleasure + effect.pleasure * multiplier)
  participant.metrics.sensitivity = clamp100(participant.metrics.sensitivity + effect.sensitivity * multiplier)
  participant.metrics.stamina = clamp100(participant.metrics.stamina + effect.stamina * (0.75 + intensity * 0.2))
}

const applyActorEffect = (participant: AdultPlayParticipant, kinkKey: string, intensity: number) => {
  const effect = kinkBaseEffects[kinkKey] ?? kinkBaseEffects.body_worship
  participant.metrics.arousal = clamp100(participant.metrics.arousal + Math.max(2, effect.arousal * 0.55) * (0.7 + intensity * 0.18))
  participant.metrics.pleasure = clamp100(participant.metrics.pleasure + Math.max(1, effect.pleasure * 0.35) * (0.7 + intensity * 0.18))
  participant.metrics.stamina = clamp100(participant.metrics.stamina - Math.max(1, Math.abs(effect.stamina) * 0.55))
}

export const runAdultPlayRound = (
  participants: AdultPlayParticipant[],
  options: {
    roundNo: number
    scenePackId: string
    kinkPool: string[]
    baseIntensity: number
    random?: () => number
    customKinks?: AdultPlayKinkDefinition[]
    customScene?: AdultPlayScenePack | null
    positionPool?: string[]
    customPositions?: AdultPlayPositionDefinition[]
    forcedPositionKey?: string | null
  },
): AdultPlayEvent => {
  if (participants.length < 2) throw new Error('成人小游戏至少需要两名成年参与者。')
  const random = options.random ?? Math.random
  const customKinks = options.customKinks ?? []
  const kinkDefinitions = combineAdultPlayKinks(customKinks)
  const scene = options.customScene ?? ADULT_SCENE_PACKS.find((item) => item.id === options.scenePackId) ?? ADULT_SCENE_PACKS[0]
  const allowedKinks = new Set([...scene.allowedKinks, ...customKinks.map((item) => item.key)])
  const pool = options.kinkPool.filter((key) => allowedKinks.has(key) && kinkDefinitions.some((item) => item.key === key))
  if (pool.length === 0) throw new Error('当前场景没有可用 kink。')

  const before = cloneParticipants(participants)
  const after = cloneParticipants(participants)

  const mutualKinks = (actor: AdultPlayParticipant, target: AdultPlayParticipant) =>
    pool.filter((key) => (actor.kinkWeights[key] ?? 0) > 0 && (target.kinkWeights[key] ?? 0) > 0)

  const eligibleActors = after.filter((candidate) =>
    after.some((target) => target.id !== candidate.id && mutualKinks(candidate, target).length > 0),
  )
  if (eligibleActors.length === 0) throw new Error('当前参与者之间没有共同允许的 kink。边界值为 0 的项目不会进入抽取池。')

  const actor = chooseWeighted(
    eligibleActors,
    (item) => 1 + item.metrics.initiative * 0.65 + item.metrics.arousal * 0.25 + item.metrics.stamina * 0.1,
    random,
  )
  const possibleTargets = after.filter((item) => item.id !== actor.id && mutualKinks(actor, item).length > 0)
  const primaryTarget = chooseWeighted(
    possibleTargets,
    (item) => 1 + item.metrics.arousal * 0.45 + item.metrics.sensitivity * 0.25 + item.metrics.submission * 0.2 + item.metrics.stamina * 0.1,
    random,
  )
  const mutualPool = mutualKinks(actor, primaryTarget)
  const kinkKey = chooseWeighted(
    mutualPool,
    (key) => {
      const actorWeight = actor.kinkWeights[key] ?? 0
      const targetWeight = primaryTarget.kinkWeights[key] ?? 0
      const favored = scene.favoredKinks.includes(key) ? 1.35 : 1
      return (actorWeight * 0.65 + targetWeight * 0.55) * favored
    },
    random,
  )

  const targetIds = [primaryTarget.id]
  if ((kinkKey === 'double_team' || kinkKey === 'group_attention') && possibleTargets.length >= 2) {
    const secondaries = possibleTargets.filter(
      (item) => item.id !== primaryTarget.id && (item.kinkWeights[kinkKey] ?? 0) > 0,
    )
    if (secondaries.length > 0) {
      targetIds.push(chooseWeighted(secondaries, (item) => 1 + item.metrics.arousal + item.metrics.sensitivity * 0.25, random).id)
    }
  }

  const intensity = Math.min(4, Math.max(1, Math.round(options.baseIntensity + scene.intensityBias + (random() - 0.5) * 1.2)))
  const positions = combineAdultPlayPositions(options.customPositions ?? [])
  const availablePositions = positions.filter((item) => (options.positionPool ?? positions.map((row) => row.key)).includes(item.key))
  const forcedPosition = options.forcedPositionKey
    ? availablePositions.find((item) => item.key === options.forcedPositionKey) ?? null
    : null
  const position = forcedPosition ?? (availablePositions.length ? availablePositions[Math.floor(random() * availablePositions.length)] : null)
  const targets = targetIds.map((id) => after.find((item) => item.id === id)).filter(Boolean) as AdultPlayParticipant[]

  applyActorEffect(actor, kinkKey, intensity)
  for (const target of targets) {
    const affinity = Math.max(0, Math.min(1, ((actor.kinkWeights[kinkKey] ?? 0.3) + (target.kinkWeights[kinkKey] ?? 0.3)) / 2))
    applyTargetEffect(target, kinkKey, intensity, affinity)
  }

  const touched = [actor, ...targets]
  for (const participant of touched) {
    const previousState = participant.state
    participant.state = stateFromMetrics(participant)
    if (participant.state === 'climax' && previousState !== 'climax') {
      participant.climaxCount += 1
      participant.metrics.pleasure = 62
      participant.metrics.arousal = clamp100(participant.metrics.arousal - 12)
      participant.metrics.sensitivity = clamp100(participant.metrics.sensitivity + 8)
      participant.state = 'afterglow'
    }
  }
  if (kinkKey === 'ejaculation') actor.ejaculationCount += 1

  const actorName = actor.name
  const targetNames = targets.map((item) => item.name).join('、')
  const label = kinkDefinitions.find((item) => item.key === kinkKey)?.label ?? kinkKey
  const positionLabel = position?.label ? '｜体位 ' + position.label : ''
  const mechanicalLog = '第 ' + options.roundNo + ' 轮：' + actorName + ' → ' + targetNames + '｜' + label + positionLabel + '｜强度 ' + intensity + '/4'

  return {
    roundNo: options.roundNo,
    actorId: actor.id,
    targetIds,
    kinkKey,
    intensity,
    mechanicalLog,
    stateBefore: before,
    stateAfter: after,
  }
}

export const runAdultPlayRounds = (
  participants: AdultPlayParticipant[],
  options: Omit<Parameters<typeof runAdultPlayRound>[1], 'roundNo'> & { startRound: number; count: number },
): AdultPlayEvent[] => {
  const events: AdultPlayEvent[] = []
  let current = cloneParticipants(participants)
  for (let index = 0; index < Math.max(1, Math.min(20, options.count)); index++) {
    const event = runAdultPlayRound(current, {
      scenePackId: options.scenePackId,
      kinkPool: options.kinkPool,
      baseIntensity: options.baseIntensity,
      random: options.random,
      customKinks: options.customKinks,
      customScene: options.customScene,
      positionPool: options.positionPool,
      customPositions: options.customPositions,
      forcedPositionKey: options.forcedPositionKey,
      roundNo: options.startRound + index,
    })
    events.push(event)
    current = event.stateAfter
  }
  return events
}
