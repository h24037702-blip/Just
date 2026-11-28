import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const source = readFileSync(new URL('../supabase/functions/hamster-knowledge-mcp/index.ts', import.meta.url), 'utf8')

test('Wiki MCP cannot create, remove or rewrite user-maintained relationship tags', () => {
  assert.match(source, /WIKI_RELATIONSHIP_PREFIX = '关系:'/u)
  assert.match(source, /stripWikiRelationshipTags\(tags \?\? \[\]\)/u)
  assert.match(source, /preservedRelationshipTags/u)
  assert.match(source, /updates\.tags = \[\.\.\.stripWikiRelationshipTags\(tags\), \.\.\.preservedRelationshipTags\]/u)
  assert.match(source, /MCP 写工具不得创建、删除或改写这些关系标签/u)
})
