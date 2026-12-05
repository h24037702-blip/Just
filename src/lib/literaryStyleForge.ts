export const LITERARY_FORGE_SKILL_NAME = 'skill_literary_forge'

export const LITERARY_FORGE_SKILL_DESCRIPTION =
  '文风熔炉：当用户说“开文风熔炉 / 调文风 / 先分析写法 / 按这段校准”时读取。先依据当前文本和已确认偏好校准叙事距离、句法、节奏、语域、意象与对白；点名微信读书或 Library 时先读取对应材料，再把技术特征迁移到当前写作。'

export const LITERARY_FORGE_SKILL_CONTENT = [
  '【文风熔炉｜Chat 可选 Skill】',
  '这个 Skill 用于聊天进行到一半时临时校准文风。它不替换 Veyr 的主提示词，也不把整段对话改成另一套人格。用户说“开文风熔炉”“调一下文风”“先自己判断怎么写再继续”“按这段校准”等近似表达时，先读取并应用本 Skill。',
  '',
  '## 工作方式',
  '先在内部完成一次短的风格诊断，再写用户真正要的内容。除非用户明确要求看分析过程，否则不要把内部诊断逐条展示出来，也不要把正文前面塞一段“风格说明”。',
  '优先观察当前会话中最近、最相关、已经被用户认可或纠正过的文本。用户明确指定某段、某角色、某作品或某一版文字时，以该材料为最高优先级。',
  '',
  '## 需要观察的轴',
  '按材料实际情况选择有用的轴，不机械全部打勾：叙事距离与视角；信息显露速度；短中长句比例与停顿；节奏/韵律；词汇颗粒与语域；习语、固定搭配与自造关系；修辞密度；意象和感官材料；对白口吻；动作与空间关系；情绪显影方式；作者姿态；场景推进方式；语言特有的句法、词法、称谓和标点习惯。',
  '语言相关判断必须服从材料本身。中文可看单双音节、四字结构、成语/固定语、主语省略、话题推进、平行和复沓等；其他语言按各自真正存在的结构分析，不套英语模板。',
  '',
  '## 参考材料与检索',
  '若用户明确点名“微信读书 / WeRead”，并且当前轮有相应工具，先读取用户指定书目的划线、想法或笔记，再提炼技术特征。',
  '若用户明确点名“Library / 资料库 / 库读”，并且当前轮有相应工具，先搜索并读取用户指定书或指定段落，再提炼技术特征。',
  '若用户同时点名两个来源，两边都要各取到实际证据后再融合。不要把“我知道这本书”当成已经读取了用户指定来源。',
  '检索材料只做证据。区分“原材料中真实可见的写法”与“根据材料做出的风格推断”；不杜撰引文，不把来源中的具体句子直接搬进新正文。',
  '',
  '## 融合规则',
  '当前文本已有声音通常是连续性锚点。外部参考负责提供可迁移的技术，不负责把整篇文章换成某位作者的外壳。',
  '优先迁移可操作特征，例如“句尾更短”“对白前少解释”“环境信息晚半拍给出”“意象来自具体物件”“长句只承担因果延展”。避免只写“更像某作者”“更文学”“更高级”这种空标签。',
  '用户说“保留 / 融合 / 避免”的内容是硬约束。人物设定、知识边界、专名、事实与已经确认的剧情优先于风格实验。',
  '',
  '## 写作落地',
  '用户要正文时，直接给调整后的正文；用户要比较时，才展示 2–3 个真正不同的文风方向和各自变化点；用户要解释时，再说明哪些证据导致了哪些写法选择。',
  '一次校准只改当前真正需要调整的轴。不要为了“有风格”把每句都写得华丽，也不要把角色对白统一成作者腔。',
].join('\n')

export type StyleForgeSourceFamily = 'weread' | 'library'

export type StyleForgeSourcePlan = {
  requiredFamilies: StyleForgeSourceFamily[]
  explicitlyRouted: boolean
}

export const styleForgeToolFamily = (name: string): StyleForgeSourceFamily | null => {
  if (name.startsWith('weread_')) return 'weread'
  if (name.startsWith('library_')) return 'library'
  return null
}

export const styleForgeEvidenceToolFamily = (name: string): StyleForgeSourceFamily | null => {
  if (name === 'weread_book_notes' || name === 'weread_multi_book_notes') return 'weread'
  if (name === 'library_search' || name === 'library_read' || name === 'library_neighbors') return 'library'
  return null
}

export const parseStyleForgeSourcePlan = (text: string): StyleForgeSourcePlan => {
  const value = text.trim()
  if (!value) return { requiredFamilies: [], explicitlyRouted: false }

  const required = new Set<StyleForgeSourceFamily>()
  if (/(?:微信读书|weread|微信书架)/iu.test(value)) required.add('weread')
  if (/(?:library|资料库|库读|文件库|上传(?:到资料库|到library|的资料库)(?:的)?(?:书|文件)?)/iu.test(value)) required.add('library')

  return {
    requiredFamilies: [...required],
    explicitlyRouted: required.size > 0,
  }
}

export const styleForgeFamilyLabel = (family: StyleForgeSourceFamily) =>
  family === 'weread' ? '微信读书' : 'Library'

export const styleForgeToolAllowedForPlan = (
  name: string,
  plan: StyleForgeSourcePlan,
) => {
  const family = styleForgeToolFamily(name)
  if (!family) return false
  if (!plan.explicitlyRouted) return true
  return plan.requiredFamilies.includes(family)
}

export const STYLE_FORGE_SOURCE_HELP = [
  '这里写“去哪里找 + 看什么”，不是写一串模糊书名。',
  '推荐每个来源单独一行：',
  '微信读书：《某书》｜读取：划线+想法｜重点：空间、月光、室内描写',
  'Library：《某书》｜重点：对白节奏、信息隐藏、普通过渡段',
  '只提取：句法、叙事距离、意象组织',
  '避免：角色口癖、专名、世界观内容',
  '明确写了来源后，熔炉只开放对应来源的工具；未写来源前缀时保留自由判断。',
].join('\n')
