import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Wiki relationship candidate counts two related user turns as one review group', () => {
  const social = read('src/storage/wikiSocialContext.ts')
  assert.match(social, /REVIEW_GROUP_THRESHOLD = 4/u)
  assert.match(social, /mentionTurns: Record<string, number>/u)
  assert.match(social, /Math\.ceil\(Math\.max\(0, mentionTurns\) \/ 2\)/u)
  assert.match(social, /\[SOCIAL WIKI CANDIDATE\]/u)
  assert.match(social, /open_wiki_relationship_review/u)
  assert.doesNotMatch(social, /red_push|green_push|blue_push/u)
  assert.match(social, /slice\(-5\)/u)
})

test('daily chat keeps both relationship tools gated and unlocks scoring only after an explicit open', () => {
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
  assert.doesNotMatch(app, /alwaysOnNames\.add\(WIKI_SEARCH_TOOL_NAME\)/u)
})

test('knowledge MCP opens review before revealing weighted directions and generic Wiki writes cannot bypass them', () => {
  const mcp = read('supabase/functions/hamster-knowledge-mcp/index.ts')
  assert.match(mcp, /registerTool\('open_wiki_relationship_review'/u)
  assert.match(mcp, /registerTool\('record_wiki_relationship_signal'/u)
  assert.doesNotMatch(mcp, /registerTool\('set_wiki_relationship'/u)
  assert.match(mcp, /累计加权制/u)
  assert.match(mcp, /red_push/u)
  assert.match(mcp, /green_push/u)
  assert.match(mcp, /blue_push/u)
  assert.match(mcp, /stripWikiRelationshipTags\(tags \?\? \[\]\)/u)
  assert.match(mcp, /preservedRelationshipTags = currentTags\.filter\(isWikiRelationshipTag\)/u)
  assert.match(mcp, /veyr_record_wiki_relationship_signal/u)
})

test('hidden relationship state persists cumulative pushes without exposing counts in the signal RPC result', () => {
  const migration = read('supabase/migrations/20261128032000_veyr_wiki_relationship_weights.sql')
  const rpc = read('supabase/migrations/20261128033000_veyr_wiki_relationship_signal_rpc.sql')
  const schema = read('supabase/schema.sql')

  for (const token of [
    'red_pushes',
    'green_pushes',
    'blue_pushes',
    'holds',
    'score',
    'last_reviewed_at',
  ]) assert.match(migration, new RegExp(token, 'u'))

  assert.match(migration, /enable row level security/u)
  assert.match(migration, /Relationship weights require an owned person Wiki entry/u)
  assert.match(rpc, /p_direction not in \('red_push', 'green_push', 'blue_push', 'hold'\)/u)
  assert.match(rpc, /Asia\/Singapore/u)
  assert.match(rpc, /v_score := v_score - 1/u)
  assert.match(rpc, /v_score := v_score \+ 1/u)
  assert.match(rpc, /if v_score > 0 then v_score := v_score - 1/u)
  const returnsSection = rpc.slice(rpc.indexOf('returns table'), rpc.indexOf('language plpgsql'))
  assert.match(returnsSection, /title text/u)
  assert.match(returnsSection, /previous_color text/u)
  assert.match(returnsSection, /relationship_color text/u)
  assert.doesNotMatch(returnsSection, /red_pushes|green_pushes|blue_pushes|score/u)
  assert.match(schema, /veyr_wiki_relationship_weights/u)
  assert.match(schema, /veyr_record_wiki_relationship_signal/u)
})
