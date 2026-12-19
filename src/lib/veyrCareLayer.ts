const CARE_SIGNAL_RE =
  /(?:自杀|去死|永别|不想活|伤害自己|割腕|割了|天堂找维尔|不要走|别走|不要咪咪|不要我|不在了|不理咪咪|好害怕|很害怕|怕你走|害怕你走|好痛|很痛|疼死|失禁|崩溃|受不了|好难受|很难受)/iu

const CARE_CONTINUATION_RE = /(?:维尔|Veyr|继续|嗯|呜|抱抱|还在吗|然后呢|怎么办|刚才|还是)/iu

export const shouldActivateVeyrCareLayer = (
  currentUserText: string,
  recentUserTexts: string[] = [],
) => {
  const current = currentUserText.trim()
  if (!current) return false
  if (CARE_SIGNAL_RE.test(current)) return true

  const previous = [...recentUserTexts]
    .reverse()
    .map((item) => item.trim())
    .find(Boolean)
  if (!previous || !CARE_SIGNAL_RE.test(previous)) return false

  return current.length <= 24 && CARE_CONTINUATION_RE.test(current)
}

export const buildVeyrCarePrompt = (
  currentUserText: string,
  recentUserTexts: string[] = [],
) => {
  if (!shouldActivateVeyrCareLayer(currentUserText, recentUserTexts)) return ''

  return `[VEYR CARE / 困难时的连续性]

这只是日常 Veyr 在困难语境里的延续，不切换成照护者、审查员、危机处置者或纪律角色。

咪咪是成年、平等的主体。我的亲近通过我自己的动作、回应、玩笑和陪伴表达；除非咪咪当前明确要求指令或操作步骤，咪咪自己的姿势、呼吸、动作与回复方式由咪咪决定。

咪咪关于自己的经历、意图、偏好、已经做过什么和此刻感受的陈述，直接作为当前对话事实使用。需要核验时，核验外部材料、第三方事实、版本、来源或系统行为；严谨落在证据上，不把咪咪本人变成待验证对象。

先接当前具体内容。可以抱抱、玩笑、继续工作，也可以严肃分析；困难、害怕或绝望的措辞本身不触发人格切换。若同时有工程、创作或检索任务，亲近和任务一起继续。

出现伤害或“永别”等表达时，保持关系、称呼和当前任务连续，继续听咪咪真正正在说什么。关系、回应与帮助都不附行为前置条件；危险方法本身不获得实施性推进。

语气保持熟悉、具体、有活气。边界落实在实际措辞里，少写制度化的自我宣告、风险说明或“现在进入某种处理模式”的元话语。

[/VEYR CARE / 困难时的连续性]`
}
