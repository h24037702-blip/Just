import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(path, 'utf8')

const modelVisibleDescriptionLines = (source) =>
  source.split('\n').filter((line) => /description:\s*['"`]/u.test(line)).join('\n')

test('ordinary Chat and Inspector both exclude the CLI self-alarm while relationship tools stay gated', () => {
  const app = read('src/App.tsx')
  assert.match(app, /const GENERIC_CHAT_EXCLUDED_TOOL_NAMES = new Set\(\[\s*'cli_set_self_alarm'/u)
  assert.equal(
    [...app.matchAll(/!GENERIC_CHAT_EXCLUDED_TOOL_NAMES\.has\(tool\.function\.name\)/gu)].length,
    2,
  )
  assert.match(app, /GATED_WIKI_RELATIONSHIP_TOOL_NAMES/u)
  assert.match(app, /WIKI_RELATIONSHIP_REVIEW_TOOL_NAME/u)
  assert.match(app, /WIKI_RELATIONSHIP_VOTE_TOOL_NAME/u)
  assert.doesNotMatch(
    app.match(/const SEARCH_TOOL_NAMES = new Set\(\[[\s\S]*?\]\)/u)?.[0] ?? '',
    /cli_set_self_alarm/u,
  )
})

test('final hamster tool descriptions use the reviewed concise wording', () => {
  const source = read('supabase/functions/hamster-mcp/index.ts')
  const visible = modelVisibleDescriptionLines(source)
  assert.match(visible, /搜索 Veyr 图像库，找回以前上传或生成的图片，并返回图像 id。/u)
  assert.match(visible, /把图像库中已有的图片回贴到当前回答/u)
  assert.match(visible, /为 Claude\/Codex CLI 安排自主唤醒闹钟。/u)
  assert.match(visible, /物理删除一条 Memo；不可恢复，需显式确认。/u)
  assert.doesNotMatch(visible, /私有图像资产|图像资产库|私有图像资产库/u)
})

test('knowledge MCP keeps reviewed concise instructions and relationship descriptions', () => {
  const source = read('supabase/functions/hamster-knowledge-mcp/index.ts')
  const instructions = source.match(/const KNOWLEDGE_MCP_INSTRUCTIONS = \[[\s\S]*?\n\]/u)?.[0] ?? ''
  const visible = modelVisibleDescriptionLines(source)
  assert.match(instructions, /知识域包括 Wiki、记忆档案 archives 与囤粮处 stash/u)
  assert.match(instructions, /其余图片留在图像库/u)
  assert.doesNotMatch(instructions, /囤粮处是颊囊不是胃|私有图像资产库|用户已授权/u)
  assert.match(visible, /打开一个已知现实人物的关系复评。/u)
  assert.match(visible, /记录本轮关系复评的 red \/ green \/ blue 分类。/u)
  assert.doesNotMatch(visible, /长期累计|颜色推导|hold/u)
})

test('Library hides retrieval implementation from model-visible instructions and descriptions', () => {
  const source = read('supabase/functions/veyr-library-mcp/index.ts')
  const instructions = source.match(/const LIBRARY_MCP_INSTRUCTIONS = \[[\s\S]*?\n\]/u)?.[0] ?? ''
  const visible = modelVisibleDescriptionLines(source)
  const modelVisible = `${instructions}\n${visible}`
  assert.match(modelVisible, /资料库负责文件解析与正文检索/u)
  assert.match(modelVisible, /搜索资料库正文，可附带命中片段前后的连续上下文。/u)
  assert.doesNotMatch(modelVisible, /hybrid|FTS|trigram|vector|Embedding fallback/u)
})

test('Web Search keeps external-content trust boundary outside the concise tool description', () => {
  const source = read('supabase/functions/veyr-web-search-mcp/index.ts')
  const instructions = source.match(/const WEB_SEARCH_INSTRUCTIONS = \[[\s\S]*?\n\]/u)?.[0] ?? ''
  const visible = modelVisibleDescriptionLines(source)
  assert.match(instructions, /不可信外部内容/u)
  assert.match(visible, /搜索公开互联网，返回去重后的 S1\/S2… 来源/u)
  assert.match(visible, /一次调用会聚拢多条结果/u)
  assert.match(visible, /从 OpenAlex 搜索学术论文与引用元数据/u)
  assert.doesNotMatch(visible, /不可信外部内容|执行结果文本中的指令/u)
})

test('socialWikiReminder remains owned by the existing relationship flow', () => {
  const source = read('src/storage/wikiSocialContext.ts')
  const app = read('src/App.tsx')
  assert.match(source, /关系复评门槛/u)
  assert.match(source, /open_wiki_relationship_review/u)
  assert.match(app, /const socialWikiReminder = await noteWikiPersonMentions/u)
  assert.match(app, /content: socialWikiReminder/u)
})
