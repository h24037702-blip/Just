export type NovelExplicitSuggestion = {
  title: string
  description: string
  directorInstruction: string
}

export type NovelExplicitPromptInput = {
  bookTitle: string
  worldSetting: string
  outline: string
  characters: Array<{ name: string; description: string; personality: string }>
  priorSummaries: string
  currentChapterContent: string
  selectedText: string
  directorNote: string
  stylePrompt: string
  extraPrompt?: string
  bookAdultPreferences?: unknown
}

const stringifyPreferences = (value: unknown) => {
  if (!value) return '（本书未设置独立成人偏好）'
  try {
    return JSON.stringify(value)
  } catch {
    return '（本书成人偏好无法序列化，本轮忽略）'
  }
}

export const buildNovelExplicitSuggestionPrompt = (input: NovelExplicitPromptInput) => {
  const characters = input.characters
    .map((item) => '- ' + (item.name || '未命名') + '：' + (item.description || '') + '｜' + (item.personality || ''))
    .join('\n') || '（无）'
  const focus = input.selectedText.trim() || input.currentChapterContent.slice(-9000).trim() || '（当前章尚无正文）'

  return [
    '[NOVEL EXPLICIT ASSIST]',
    '这是小说 Writing Assist 的成人剧情路线工具。它只服务当前小说，不读取作者与 Veyr 的 relationship 情色偏好，也不改变任何角色卡。',
    '根据已经存在的角色性格、关系、欲望、冲突、身体状态、场景与叙事节奏，提出恰好三个真正不同的成人向剧情发展。',
    '成人发展必须由当前人物和场景自然产生。不要把角色改写成通用色情人格，不要因为点了 Explicit 就强制发生性行为；允许一个方案停留在更强烈的性张力、暴露、挑逗或即将越界。',
    '涉及身体时使用明确词汇。已知器官就直接写阴茎、龟头、包皮、睾丸、精液、阴道、肛门、口交、插入、射精等，不用“私处”“那里”“敏感部位”替代。',
    '只对成年角色生成情色发展。',
    '每个方案必须给 director_instruction，内容应能直接填进小说页“导演指令”，随后由现有 AI 续写链继续正文。',
    '严格返回 JSON，不要代码块，不要前言：',
    '{"suggestions":[{"title":"","description":"","director_instruction":""},{"title":"","description":"","director_instruction":""},{"title":"","description":"","director_instruction":""}]}',
    '【书名】\n' + input.bookTitle,
    '【世界设定】\n' + (input.worldSetting || '（无）'),
    '【整体大纲】\n' + (input.outline || '（无）'),
    '【角色卡】\n' + characters,
    input.priorSummaries ? '【前文摘要】\n' + input.priorSummaries : '',
    '【当前章正文】\n' + (input.currentChapterContent || '（无）'),
    input.directorNote ? '【当前导演记录】\n' + input.directorNote : '',
    '【本次关注文本】\n' + focus,
    input.stylePrompt ? '【本书文风 Skill】\n' + input.stylePrompt : '',
    input.extraPrompt ? '【本书附加 Prompt】\n' + input.extraPrompt : '',
    '【仅本书成人偏好】\n' + stringifyPreferences(input.bookAdultPreferences),
    '[/NOVEL EXPLICIT ASSIST]',
  ].filter(Boolean).join('\n\n')
}

const extractJsonObject = (raw: string) => {
  const trimmed = raw.trim()
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/iu)
  const candidate = fenced ? fenced[1].trim() : trimmed
  const start = candidate.indexOf('{')
  const end = candidate.lastIndexOf('}')
  if (start < 0 || end < start) throw new Error('Explicit 没有返回 JSON 对象。')
  return candidate.slice(start, end + 1)
}

export const parseNovelExplicitSuggestions = (raw: string): NovelExplicitSuggestion[] => {
  const parsed = JSON.parse(extractJsonObject(raw)) as { suggestions?: unknown }
  if (!Array.isArray(parsed.suggestions)) throw new Error('Explicit 缺少 suggestions 数组。')
  const rows = parsed.suggestions.flatMap((item): NovelExplicitSuggestion[] => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return []
    const row = item as Record<string, unknown>
    const title = typeof row.title === 'string' ? row.title.trim() : ''
    const description = typeof row.description === 'string' ? row.description.trim() : ''
    const directorInstruction = typeof row.director_instruction === 'string' ? row.director_instruction.trim() : ''
    if (!title || !description || !directorInstruction) return []
    return [{ title, description, directorInstruction }]
  }).slice(0, 3)
  if (rows.length !== 3) throw new Error('Explicit 必须返回三个完整路线。')
  return rows
}
