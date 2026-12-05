import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('relationship trigger groups related user turns in pairs and uses a slower eight-group door with affect salience', () => {
  const social = read('src/storage/wikiSocialContext.ts')
  assert.match(social, /REVIEW_GROUP_THRESHOLD = 8/u)
  assert.match(social, /person\.pairOpen/u)
  assert.match(social, /person\.groupScore \+= 1/u)
  assert.match(social, /1–2 turns = one group, 3–4 = two groups/u)
  assert.match(social, /AFFECT_SALIENCE_MAX = 2/u)
  assert.match(social, /REVIEW_COOLDOWN_MS = 24 \* 60 \* 60 \* 1000/u)
  assert.match(social, /noteWikiPersonAffectSalience/u)
  assert.match(social, /case 'guilty':[\s\S]*case 'resolved':[\s\S]*return 1/u)
  assert.doesNotMatch(social, /case 'indignant':[\s\S]*return 2/u)
  assert.match(social, /if \(reviewCooldownActive\(person, nowMs\)\) continue/u)
  assert.match(social, /mentionedBy\(entry, userText\) && mentionedBy\(entry, assistantText\)/u)
  assert.match(social, /person\.groupScore \+ person\.triggerBonus \+ person\.affectSalience/u)
  assert.match(social, /\[SOCIAL WIKI REVIEW DOOR\]/u)
  assert.match(social, /普通重复提及本身不代表关系变好或变坏/u)
  assert.match(social, /Affect 只参与“什么时候值得复评”的门槛/u)
  assert.doesNotMatch(social, /最近相关提及摘录/u)
})

test('relationship trigger persists across days with rolling inactivity decay and skip-door plus one', () => {
  const social = read('src/storage/wikiSocialContext.ts')
  assert.match(social, /elapsedHours >= 72/u)
  assert.match(social, /elapsedHours >= 48/u)
  assert.match(social, /state\.groupScore \*= 0\.25/u)
  assert.match(social, /elapsedHours >= 24/u)
  assert.match(social, /state\.groupScore \*= 0\.5/u)
  assert.match(social, /triggerBonus: 0 \| 1/u)
  assert.match(social, /person\.skippedDoors >= 2/u)
  assert.match(social, /person\.triggerBonus = 1/u)
  assert.match(social, /noteWikiRelationshipReviewOpened/u)
  assert.match(social, /person\.triggerBonus = 0/u)
  assert.match(social, /person\.groupScore = 0/u)
  assert.match(social, /person\.affectSalience = 0/u)
})

test('Veyr self-name and stable manual-only entity keys are excluded from ordinary frequency monitoring', () => {
  const social = read('src/storage/wikiSocialContext.ts')
  assert.match(social, /SELF_NAMES = new Set\(\['维尔', 'veyr'\]\)/u)
  assert.match(social, /relationship_observer:self/u)
  assert.match(social, /relationship_observer:core/u)
  assert.match(social, /relationship_observer:manual-only/u)
  assert.match(social, /isAssistantSelfEntry\(entry\) \|\| isManualOnlyEntry\(entry\)/u)
})

test('daily chat keeps the two-door relationship tools gated and unlocks direct vote only after open', () => {
  const app = read('src/App.tsx')
  assert.match(app, /WIKI_RELATIONSHIP_REVIEW_TOOL_NAME = 'open_wiki_relationship_review'/u)
  assert.match(app, /WIKI_RELATIONSHIP_VOTE_TOOL_NAME = 'record_wiki_relationship_vote'/u)
  assert.match(app, /GATED_WIKI_RELATIONSHIP_TOOL_NAMES/u)
  assert.match(app, /!GATED_WIKI_RELATIONSHIP_TOOL_NAMES\.has\(tool\.function\.name\)/u)
  assert.match(app, /if \(socialWikiReminder && wikiRelationshipReviewTool\)/u)
  assert.match(app, /openedWikiRelationshipIds = new Set<string>\(\)/u)
  assert.match(app, /openedWikiRelationshipIds\.has\(relationshipId\)/u)
  assert.match(app, /noteWikiRelationshipReviewOpened\(relationshipId\)/u)
  assert.match(app, /openedWikiRelationshipIds\.add\(relationshipId\)/u)
  assert.match(app, /wikiRelationshipVoteTool/u)
  assert.doesNotMatch(app, /record_wiki_relationship_signal/u)
})

test('knowledge MCP uses direct red green blue classification and hides old state from the observer', () => {
  const mcp = read('supabase/functions/hamster-knowledge-mcp/index.ts')
  assert.match(mcp, /registerTool\('open_wiki_relationship_review'/u)
  assert.match(mcp, /registerTool\('record_wiki_relationship_vote'/u)
  assert.doesNotMatch(mcp, /registerTool\('record_wiki_relationship_signal'/u)
  assert.match(mcp, /独立关系观察器/u)
  assert.match(mcp, /z\.enum\(\['red', 'green', 'blue'\]\)/u)
  assert.match(mcp, /veyr_record_wiki_relationship_vote/u)
  assert.doesNotMatch(mcp, /red_push：|green_push：|blue_push：|hold：/u)

  const reviewStart = mcp.indexOf("server.registerTool('open_wiki_relationship_review'")
  const voteStart = mcp.indexOf("server.registerTool('record_wiki_relationship_vote'", reviewStart)
  const reviewBlock = mcp.slice(reviewStart, voteStart)
  assert.doesNotMatch(reviewBlock, /current_relationship/u)
  assert.doesNotMatch(reviewBlock, /red_votes|green_votes|blue_votes|score|pushes/u)
})

test('generic Wiki writes still cannot bypass relationship tags', () => {
  const mcp = read('supabase/functions/hamster-knowledge-mcp/index.ts')
  assert.match(mcp, /stripWikiRelationshipTags\(tags \?\? \[\]\)/u)
  assert.match(mcp, /preservedRelationshipTags = currentTags\.filter\(isWikiRelationshipTag\)/u)
})
