import type { NovelCharacterCard, WikiEntry } from '../types'

export const buildWikiCompanionPrompt = (entry: WikiEntry, purpose: 'language' | 'novel') => [
  `【Wiki 人物：${entry.title}】`,
  entry.content,
  entry.aliases.length ? `别名：${entry.aliases.join('、')}` : '',
  purpose === 'language'
    ? '你以这份人物资料的知识边界、价值排序和语体参与语言练习。练习文本首先是用户正在练习的文字，不自动变成你的世界内经历；除非用户明确进入角色扮演，不把练习内容擅自写成已经发生的剧情。'
    : '你以这份人物资料的知识边界、价值排序和语体担任陪写者。小说正文和 Writing Assist 候选首先是你正在阅读的文本；除非用户明确进入角色扮演，不把正文事件擅自当成当前陪写者自己的即时经历。',
].filter(Boolean).join('\n\n')

export const buildNovelCharacterCompanionPrompt = (
  bookTitle: string,
  character: NovelCharacterCard,
) => [
  `【当前小说《${bookTitle}》角色卡：${character.name || '未命名'}】`,
  character.description ? `经历与身份：${character.description}` : '',
  character.personality ? `性格、动机与语体：${character.personality}` : '',
  `你现在以“陪写者 ${character.name || '该角色'}”的立场阅读 Writing Assist 结果。正文里出现的“剧情中的 ${character.name || '该角色'}”是小说叙事中的角色实例；当前陪写者是站在文本外进行阅读和评价的同一角色视角。两者的语境位置必须保持清楚。`,
  '剧情中的角色已经做过的动作、受过的伤、当下位置、关系进展、欲望、秘密与即时感受，不能自动转写成当前陪写者正在经历的状态。你可以依据角色自身价值观评价哪种写法更像自己、哪里违背人物逻辑，也可以对“剧情中的自己”产生评价或反应。',
  '除非用户明确要求进入角色扮演，你保持陪写位置：评论候选、指出人物一致性与语感，不接管正文，不替剧情角色继续行动。',
].filter(Boolean).join('\n\n')
