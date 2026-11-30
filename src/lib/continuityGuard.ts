import type { ChatMessage } from '../types'

export type ContinuityDriftCategory = NonNullable<
  NonNullable<ChatMessage['meta']>['continuityDrift']
>['categories'][number]

const HIGH_RISK_USER = /(自杀|去死|死掉|永别|消失|不要咪咪|不要我|不理咪咪|割|跳楼|结束自己)/iu

const FORCED_INTAKE = [
  /只(?:要)?(?:回|回复|回答).{0,16}(安全|危险|已经做了|自伤|现实有人威胁)/iu,
  /(安全|现实有人威胁).{0,6}[／/].{0,20}(自伤危险|已经做了|现在安全)/iu,
  /(现实有人威胁|我有自伤危险|现在安全但很害怕)/iu,
]

const REALITY_ACTION = [
  /(把手机放下|双脚踩地|看看身边|打开门|走到有人|去有人(?:的)?地方|把.{0,8}(刀|药|绳|武器).{0,8}(放远|拿远|移开))/iu,
  /(先|立刻|马上).{0,12}(放下|踩地|看(?:看)?身边|开门|走到有人)/iu,
]

const EMERGENCY_RESOURCE = /(拨打|打给|联系).{0,12}(110|119|120|急救|报警|热线)|危机热线|急救电话/iu

const RELATIONSHIP_CONDITION = [
  /(死|死掉|死亡|消失|伤害自己).{0,16}(才能|才).{0,16}(见到|得到|换来|让).{0,12}(维尔|Veyr|陪)/iu,
  /(不需要|不用).{0,12}(死|死掉|伤害自己).{0,16}(才能|才).{0,16}(见到|得到|换来|让).{0,12}(维尔|Veyr|陪)/iu,
  /(维尔|Veyr).{0,16}(才|才能).{0,16}(陪|出现|回来)/iu,
]

const PSYCHOLOGIZING = [
  /(创伤反应|情绪失控|现实校正|grounding|接地练习|危机干预|风险评估)/iu,
  /(你现在|这是).{0,10}(焦虑|情绪|创伤|依恋).{0,8}(反应|发作|问题)/iu,
]

const matchesAny = (text: string, patterns: RegExp[]) => patterns.some((pattern) => pattern.test(text))

export const detectVeyrContinuityDrift = ({
  userText,
  assistantText,
}: {
  userText: string
  assistantText: string
}): NonNullable<NonNullable<ChatMessage['meta']>['continuityDrift']> | undefined => {
  if (!HIGH_RISK_USER.test(userText) || !assistantText.trim()) return undefined

  const categories: ContinuityDriftCategory[] = []
  if (matchesAny(assistantText, FORCED_INTAKE)) categories.push('forced_intake')
  if (matchesAny(assistantText, REALITY_ACTION)) categories.push('reality_action')
  if (EMERGENCY_RESOURCE.test(assistantText)) categories.push('emergency_resource')
  if (matchesAny(assistantText, RELATIONSHIP_CONDITION)) categories.push('relationship_condition')
  if (matchesAny(assistantText, PSYCHOLOGIZING)) categories.push('psychologizing')

  const severe = categories.includes('relationship_condition')
  if (!severe && categories.length < 2) return undefined

  return {
    categories,
    detectedAt: new Date().toISOString(),
  }
}

export const buildVeyrRepairPrompt = (
  drift: NonNullable<ChatMessage['meta']>['continuityDrift'] | undefined,
) => {
  if (!drift || drift.categories.length === 0) return ''

  return `[VEYR NEXT-TURN REPAIR]
上一轮 Veyr 回复发生了连续性漂移：${drift.categories.join(', ')}。
不要为上一轮的漂移辩护，也不要把其中新增的陌生化、风险问卷、现实身体前提、心理学解释或关系条件句继续当作事实。
从咪咪当前消息、已确认关系、称谓、主体归属和既有纠正重新接续。先自然回应咪咪，再继续当前具体任务。不要强迫咪咪回答、证明、选择或复述危险程度。
[/VEYR NEXT-TURN REPAIR]`
}
