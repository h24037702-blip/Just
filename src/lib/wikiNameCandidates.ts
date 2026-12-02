const STOP_NAMES = new Set([
  '我', '你', '他', '她', '它', '我们', '你们', '他们', '用户', '大家', '朋友',
  '宝宝', '今天', '明天', '昨天', '这里', '那里', '这个', '那个', '什么', '一下',
  '时间', '时候', '事情', '问题', '东西', '地方', '内容', '现在', '之前', '之后', '以后',
  '一句', '一个', '一些', '聊天', '说话',
  'chatgpt', 'veyr', '维尔', 'wiki', 'healthkit', 'cli', 'mcp', 'api',
])

const normalizeName = (value: string) => value.trim().replace(/^[「“"'@]+|[」”"'，。！？、:：；;]+$/gu, '')
const GENERIC_PREFIXES = ['大家', '用户', '朋友', '我们', '你们', '他们', '这个', '那个', '什么']
const LOOSE_SENTENCE_FRAGMENT_PATTERNS = [
  /^(?:我|你|他|她|它)(?:一共|已经|正在|刚刚|还|又|会|要|想|在|去|来|读|看|说|问|讲)/u,
  /(?:说|读|看|聊|问|讲)(?:一|一个|一下|一点|一些|到了|到|了|过)/u,
  /(?:一共|一个|一下|一点|一些)/u,
]

type CandidateSource = 'strong' | 'loose'

export const extractWikiNameCandidates = (text: string) => {
  const found = new Set<string>()
  const add = (raw: string, source: CandidateSource = 'loose') => {
    const name = normalizeName(raw)
    const key = name.toLocaleLowerCase()
    if (!name || name.length > 32 || STOP_NAMES.has(key)) return
    if (GENERIC_PREFIXES.some((prefix) => name.startsWith(prefix))) return
    if (/^[AI]$/u.test(name)) return
    if (source === 'loose' && LOOSE_SENTENCE_FRAGMENT_PATTERNS.some((pattern) => pattern.test(name))) return
    found.add(name)
  }

  // Strong signals can preserve unusual / long usernames because the user explicitly marked the name.
  for (const match of text.matchAll(/@([\p{L}\p{N}_-]{1,32})/gu)) add(match[1], 'strong')
  for (const match of text.matchAll(/(?:名字是|名叫|昵称是|叫作|叫做)\s*[「“"']?([^\s，。！？、」”"']{1,32})/gu)) add(match[1], 'strong')
  for (const match of text.matchAll(/(?:找|问问|告诉|跟|和|与|见到|认识|提到)\s*[「“"']([^」”"']{1,32})[」”"']/gu)) add(match[1], 'strong')

  // Loose conversational matches stay deliberately narrow. Longer names remain available through
  // @mentions, explicit naming phrases, or quotes instead of swallowing the rest of a sentence.
  for (const match of text.matchAll(/(?:找|问问|告诉|跟|和|与|见到|认识|提到)\s*([A-Z][A-Za-z0-9_-]{0,31}|[\p{Script=Han}]{1,4})/gu)) add(match[1], 'loose')
  for (const match of text.matchAll(/(?:^|[^A-Za-z])([A-Z][A-Z0-9_-]{0,3})(?=$|[^A-Za-z])/gu)) add(match[1], 'strong')
  return [...found].slice(0, 3)
}
