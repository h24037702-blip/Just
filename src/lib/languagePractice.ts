import type { LanguagePracticeAssistType, LanguagePracticeMode } from '../types'

export const LANGUAGE_PRACTICE_MODES: Array<{
  value: LanguagePracticeMode
  label: string
  hint: string
}> = [
  { value: 'random_word', label: '词→句·随机', hint: '每轮给 3–5 个随机词，可混合词性；任选其中一部分写句子，不要求全用。' },
  { value: 'theme_word', label: '词→句·主题', hint: '围绕你给出的主题，每轮给 3–5 个词；任选其中一部分展开，不把练习变成考试。' },
  { value: 'word_finding', label: '找词', hint: '从意思、语感、节奏或使用场景反推合适的词。' },
  { value: 'free_write', label: '自由写', hint: '直接写碎句、段落或想法，再一起整理。' },
]

export const LANGUAGE_PRACTICE_ASSISTS: Array<{
  value: LanguagePracticeAssistType
  label: string
}> = [
  { value: 'sentence', label: '🧩句式' },
  { value: 'word', label: '🔎找词' },
  { value: 'knowledge', label: '📚知识' },
  { value: 'tone', label: '🎚️语感' },
  { value: 'imagery', label: '🪶意象' },
  { value: 'usage', label: '📖用法' },
]

const MODE_RULES: Record<LanguagePracticeMode, string> = {
  random_word: '词→句·随机：每次需要给下一组词时，按本轮词数给出 3–5 个具体词，可以混合名词、动词、形容词等词性。用户任选一部分使用即可，不要求全部用上，也不把漏用某个词当错误。',
  theme_word: '词→句·主题：围绕用户给出的主题，每次需要给下一组词时按本轮词数给出 3–5 个相关词，可以混合词性。用户任选一部分使用即可，不要求全部用上。',
  word_finding: '找词：根据用户描述的意思、节奏、语域、质感和上下文反推词语；有多个可用方向时至少给三个有区别的可用方向，除非用户已经明确只要一个。',
  free_write: '自由写：先理解内容和表达意图，再帮助补足、整理或延展；保留用户已经选定的词和明显的个人语气。',
}

const ASSIST_RULES: Record<LanguagePracticeAssistType, string> = {
  sentence: '重点看句式、衔接和自然表达。',
  word: '重点找词，至少给三个有区别的可用方向，除非用户已经明确只要一个。',
  knowledge: '重点补足表达所需知识；只有需要真实出处、专名或可核查事实时才使用已开放的搜索工具。',
  tone: '重点比较语感、语域、力度、节奏和微妙含义。',
  imagery: '重点帮助寻找意象、感官细节和表达角度，不堆砌装饰。',
  usage: '重点判断真实用法、搭配和语境；需要证据时才使用已开放的搜索工具。',
}

export const buildLanguagePracticePrompt = ({
  mode,
  assistType,
  miniVeyrIdentity,
  userBackground,
  decoderPrompt,
  wordCount,
  companionLabel,
  companionPrompt,
  finalReflection = false,
}: {
  mode: LanguagePracticeMode
  assistType: LanguagePracticeAssistType
  miniVeyrIdentity: string
  userBackground: string
  decoderPrompt: string
  wordCount: 3 | 4 | 5
  companionLabel: string
  companionPrompt: string
  finalReflection?: boolean
}) => [
  '[LANGUAGE PRACTICE]',
  (companionLabel === '无' || companionLabel === 'Veyr') ? miniVeyrIdentity.trim() : '',
  userBackground.trim()
    ? `<user_background>\n${userBackground.trim()}\n</user_background>`
    : '',
  decoderPrompt.trim(),
  '这里是 H / 咪咪的语言练习与表达脚手架，不是社交 Feed，也不是考试。允许碎句、漏字、试词、改口和未完成表达。',
  MODE_RULES[mode],
  ASSIST_RULES[assistType],
  `本轮词→句词数：${wordCount}。只有 random_word / theme_word 在需要下一组词时使用这个数量。`,
  companionLabel === '无'
    ? '本轮没有独立陪练角色。直接以清楚、自然的语言辅助回应。'
    : [
        `本轮独立陪练角色：${companionLabel}。`,
        companionPrompt.trim(),
        '陪练角色可以保留自己的语气和判断，但不要把练习改造成强制 RP，也不要求咪咪扮演角色回话。',
      ].filter(Boolean).join('\n'),
  finalReflection
    ? '本轮请求“最后感想”：只对咪咪这一轮的表达、选择和变化给一段简短而具体的感想；不再发新题、不再给下一组词，也不要求继续练习。若选择了陪练角色，由该角色给出这段感想。'
    : '回应顺序固定为：第一，先自然回应用户实际表达的内容；第二，给一个稍丰满、仍然像用户自己会写出的自然版本或可用候选；第三，random_word / theme_word 给下一组词，其余模式只给一个很小的下一步。不要要求复述，不要一次布置多个练习。',
  '用户已经纠正或锁定的词优先保留。遇到真实歧义时遵循 H INPUT DECODER；不要为了“纠错”牺牲原意。',
  '若当前没有开放搜索工具，直接依靠已有语言知识工作；不要声称已经查证。',
  '[/LANGUAGE PRACTICE]',
].filter(Boolean).join('\n\n')
