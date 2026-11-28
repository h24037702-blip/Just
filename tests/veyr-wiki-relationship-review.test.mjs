import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Wiki relationship candidate groups repeated turns without counting the literal Veyr name', () => {
  const social = read('src/storage/wikiSocialContext.ts')
  assert.match(social, /REVIEW_GROUP_THRESHOLD = 4/u)
  assert.match(social, /mentionTurns: Record<string, number>/u)
  assert.match(social, /Math\.ceil\(Math\.max\(0, mentionTurns\) \/ 2\)/u)
  assert.match(social, /IGNORED_MENTION_TOKENS = new Set\(\['维尔'\]\)/u)
  assert.match(social, /relationship-monitor:/u)
  assert.match(social, /getWikiRelationshipMonitorMode\(entry\) === 'auto'/u)
  assert.match(social, /出现频率本身没有褒贬含义/u)
  assert.match(social, /第一扇门不提供关系颜色、累计次数、评分规则或证据摘录/u)
  assert.match(social, /open_wiki_relationship_review/u)
  assert.doesNotMatch(social, /red_push|green_push|blue_push/u)
})

test('daily chat keeps both relationship tools gated and unlocks classification only after an explicit open', () => {
  const app = read('src/App.tsx')
  assert.match(app, /WIKI_RELATIONSHIP_REVIEW_TOOL_NAME = 'open_wiki_relationship_review'/u)
  assert.match(app, /WIKI_RELATIONSHIP_SIGNAL_TOOL_NAME = 'record_wiki_relationship_signal'/u)
  assert.match(app, /GATED_WIKI_RELATIONSHIP_TOOL_NAMES/u)
  assert.match(app, /!GATED_WIKI_RELATIONSHIP_TOOL_NAMES\.has\(tool\.function\.name\)/u)
  assert.match(app, /if \(socialWikiReminder && wikiRelationshipReviewTool\)/u)
  assert.match(app, /openedWikiRelationshipIds = new Set<string>\(\)/u)
  assert.match(app, /openedWikiRelationshipIds\.has\(relationshipId\)/u)
  assert.match(app, /openedWikiRelationshipIds\.add\(relationshipId\)/u)
  assert.match(app, /offeredToolNamesThisRound/u)
  assert.match(app, /offeredToolNamesThisRound\.has\(WIKI_RELATIONSHIP_SIGNAL_TOOL_NAME\)/u)
  assert.match(app, /wikiRelationshipSignalTool/u)
})

test('knowledge MCP uses direct red green blue categories with no directional push semantics', () => {
  const mcp = read('supabase/functions/hamster-knowledge-mcp/index.ts')
  assert.match(mcp, /registerTool\('open_wiki_relationship_review'/u)
  assert.match(mcp, /registerTool\('record_wiki_relationship_signal'/u)
  assert.match(mcp, /独立观察者/u)
  assert.match(mcp, /category: z\.enum\(\['红', '绿', '蓝'\]\)/u)
  assert.match(mcp, /veyr_record_wiki_relationship_category/u)
  assert.doesNotMatch(mcp, /red_push|green_push|blue_push|累计加权制|隐藏权重/u)
  assert.match(mcp, /stripWikiRelationshipTags\(tags \?\? \[\]\)/u)
  assert.match(mcp, /preservedRelationshipTags = currentTags\.filter\(isWikiRelationshipTag\)/u)
})

test('category-count migration preserves legacy weighted data while routing new writes to three direct buckets', () => {
  const migration = read('supabase/migrations/20261128140000_veyr_wiki_relationship_category_counts.sql')
  const schema = read('supabase/schema.sql')
  for (const token of ['red_count', 'green_count', 'blue_count', 'category_migrated_at']) {
    assert.match(migration, new RegExp(token, 'u'))
  }
  assert.match(migration, /set red_count = red_pushes,/u)
  assert.match(migration, /green_count = green_pushes,/u)
  assert.match(migration, /blue_count = blue_pushes,/u)
  assert.match(migration, /p_category not in \('红', '绿', '蓝'\)/u)
  assert.match(migration, /when '红' then v_red := v_red \+ 1/u)
  assert.match(migration, /when '绿' then v_green := v_green \+ 1/u)
  assert.match(migration, /when '蓝' then v_blue := v_blue \+ 1/u)
  assert.doesNotMatch(migration, /v_score :=|p_direction|when 'hold'/u)
  const returnsSection = migration.slice(migration.indexOf('returns table'), migration.indexOf('language plpgsql'))
  assert.doesNotMatch(returnsSection, /red_count|green_count|blue_count|score/u)
  assert.match(schema, /20261128140000_veyr_wiki_relationship_category_counts\.sql/u)
  assert.match(schema, /veyr_record_wiki_relationship_category/u)
})

test('person cards expose stable automatic manual off monitoring without name-prefix exclusions', () => {
  const wiki = read('src/pages/WikiPage.tsx')
  assert.match(wiki, /relationshipMonitorMode/u)
  assert.match(wiki, /<option value="auto">自动<\/option>/u)
  assert.match(wiki, /<option value="manual">仅手动<\/option>/u)
  assert.match(wiki, /<option value="off">关闭<\/option>/u)
  assert.match(wiki, /setWikiRelationshipMonitorModeMachineKeys/u)
})
