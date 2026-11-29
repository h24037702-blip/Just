const STOP_NAMES = new Set([
  '我', '你', '他', '她', '它', '我们', '你们', '他们', '用户', '大家', '朋友',
  '宝宝', '今天', '明天', '昨天', '这里', '那里', '这个', '那个', '什么', '一下',
  'chatgpt', 'veyr', '维尔', 'wiki', 'healthkit', 'cli', 'mcp', 'api',
])

const normalizeName = (value: string) => value.trim().replace(/^[「“"'@]+|[」”"'，。！？、:：；;]+$/gu, '')
const GENERIC_PREFIXES = ['大家', '用户', '朋友', '我们', '你们', '他们', '这个', '那个', '什么']

export const extractWikiNameCandidates = (text: string) => {
  const found = new Set<string>()
  const add = (raw: string) => {
    const name = normalizeName(raw)
    const key = name.toLocaleLowerCase()
    if (!name || name.length > 32 || STOP_NAMES.has(key)) return
    if (GENERIC_PREFIXES.some((prefix) => name.startsWith(prefix))) return
    if (/^[AI]$/u.test(name)) return
    found.add(name)
  }

  for (const match of text.matchAll(/@([\p{L}\p{N}_-]{1,32})/gu)) add(match[1])
  for (const match of text.matchAll(/(?:名字是|名叫|昵称是|叫作|叫做)\s*[「“"']?([^\s，。！？、」”"']{1,32})/gu)) add(match[1])
  for (const match of text.matchAll(/(?:找|问问|告诉|跟|和|与|见到|认识|提到)\s*([A-Z][A-Za-z0-9_-]{0,31}|[\p{Script=Han}]{1,6})/gu)) add(match[1])
  for (const match of text.matchAll(/(?:^|[^A-Za-z])([A-Z][A-Z0-9_-]{0,3})(?=$|[^A-Za-z])/gu)) add(match[1])
  return [...found].slice(0, 3)
}
