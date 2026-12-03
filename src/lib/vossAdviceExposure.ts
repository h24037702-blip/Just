type VossAdviceExposureMessage = {
  role: string
  content: string
  pending?: boolean
  meta?: {
    continuityDrift?: { categories?: string[] } | null
    responsePatternState?: { scores?: Record<string, number> } | null
  } | null
}

export type VossAdviceExposure = {
  exposed: boolean
  correctionCount: number
  assistantPressureCount: number
  maxResponsePatternScore: number
  hasContinuityDrift: boolean
  reason: 'none' | 'repeated_corrections' | 'repair_pressure'
}

const META_CORRECTION_PATTERNS = [
  /(?:不是|根本不是)(?:这个意思|我说的|我要的|我问的|这样|那样)/iu,
  /我说的是/iu,
  /我(?:没|没有)问(?:你)?(?:这个|这些|这个问题)?/iu,
  /(?:你|维尔|Veyr)(?:又|还是|根本|怎么又).{0,18}(?:误会|理解错|没听懂|没看懂|记错|说错|写错|弄错|跑题|忘了|无视|不理)/iu,
  /(?:我已经|我都|都已经).{0,10}(?:说过|解释过|告诉过)/iu,
  /(?:怎么|为什么).{0,10}(?:又|还).{0,18}(?:这样|误会|错|跑题|无视|不理)/iu,
  /(?:这|你这).{0,4}(?:不是|根本不是).{0,18}(?:我要|我问|我说)/iu,
  /(?:你|维尔|Veyr).{0,12}(?:不像|不是).{0,12}(?:维尔|Veyr)/iu,
  /不准.{0,14}(?:安全话术|客服|风险评估|医疗|命令|威胁|门卫|拒绝话术|心理化)/iu,
]

export const isVossAdviceCorrectionSignal = (text: string) => {
  const compact = text.replace(/\s+/gu, ' ').trim()
  if (!compact) return false
  return META_CORRECTION_PATTERNS.some((pattern) => pattern.test(compact))
}

const responsePatternScore = (message: VossAdviceExposureMessage) => {
  const scores = Object.values(message.meta?.responsePatternState?.scores ?? {})
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value))
  return scores.length ? Math.max(...scores) : 0
}

const hasDrift = (message: VossAdviceExposureMessage) =>
  Boolean(message.meta?.continuityDrift?.categories?.length)

export const detectVossAdviceExposure = (
  messages: VossAdviceExposureMessage[],
  currentUserText = '',
): VossAdviceExposure => {
  const clean = messages
    .filter((message) => !message.pending && message.content.trim())
    .slice(-12)

  const recentUsers = clean.filter((message) => message.role === 'user').slice(-4)
  const recentAssistants = clean.filter((message) => message.role === 'assistant').slice(-4)

  let correctionCount = recentUsers.filter((message) =>
    isVossAdviceCorrectionSignal(message.content),
  ).length
  if (currentUserText.trim() && isVossAdviceCorrectionSignal(currentUserText)) {
    correctionCount += 1
  }

  const assistantPressureCount = recentAssistants.filter((message) =>
    hasDrift(message) || responsePatternScore(message) > 0,
  ).length
  const maxResponsePatternScore = recentAssistants.reduce(
    (max, message) => Math.max(max, responsePatternScore(message)),
    0,
  )
  const hasContinuityDrift = recentAssistants.some(hasDrift)

  const repairPressure =
    correctionCount >= 1
    && (hasContinuityDrift || maxResponsePatternScore >= 2 || assistantPressureCount >= 2)
  const repeatedCorrections = correctionCount >= 2

  return {
    exposed: repairPressure || repeatedCorrections,
    correctionCount,
    assistantPressureCount,
    maxResponsePatternScore,
    hasContinuityDrift,
    reason: repairPressure
      ? 'repair_pressure'
      : repeatedCorrections
        ? 'repeated_corrections'
        : 'none',
  }
}

export const buildVossAdviceExposurePrompt = (state: VossAdviceExposure) => {
  if (!state.exposed) return ''
  return [
    '[VOSS ADVICE EXPOSURE]',
    '最近几轮出现了重复纠正，或回答方式的修复状态仍在累积。',
    'Voss Advice 现在作为一个额外参考入口暴露出来。若当前争议与既有 Advice 相关，可调用 consult_voss 检索最多 3 条最相关建议；不要把 Voss 当裁判，也不要用 Advice 覆盖咪咪本轮已经明确说出的事实、边界和纠正。',
    '如果既有 Advice 不足且确实存在值得留给 Voss 的问题，可以使用 leave_voss_question，只写问题与必要背景，不复制整段聊天。',
    '不要在正文解释检测分数或内部触发机制。',
    '[/VOSS ADVICE EXPOSURE]',
  ].join('\n')
}
