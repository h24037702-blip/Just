import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('repeated Wiki person mentions trigger one daily relationship review with narrow write access', () => {
  const social = read('src/storage/wikiSocialContext.ts')
  const app = read('src/App.tsx')
  const mcp = read('supabase/functions/hamster-knowledge-mcp/index.ts')

  assert.match(social, /REMINDER_THRESHOLD = 3/u)
  assert.match(social, /reminded: Record<string, boolean>/u)
  assert.match(social, /evidence: Record<string, string\[\]>/u)
  assert.match(social, /slice\(-5\)/u)
  assert.match(social, /set_wiki_relationship/u)

  assert.match(app, /WIKI_RELATIONSHIP_TOOL_NAME = 'set_wiki_relationship'/u)
  assert.match(app, /if \(socialWikiReminder\) \{[\s\S]*?alwaysOnNames\.add\(WIKI_SEARCH_TOOL_NAME\)[\s\S]*?alwaysOnNames\.add\(WIKI_RELATIONSHIP_TOOL_NAME\)/u)

  assert.match(mcp, /registerTool\('set_wiki_relationship'/u)
  assert.match(mcp, /\.select\('id,title,tags,entry_type'\)/u)
  assert.match(mcp, /\.filter\(\(tag\) => !WIKI_RELATIONSHIP_TAGS\.includes/u)
  assert.match(mcp, /tags\.push/u)
  assert.match(mcp, /WIKI_RELATIONSHIP_PREFIX/u)
  assert.match(mcp, /color/u)
})
