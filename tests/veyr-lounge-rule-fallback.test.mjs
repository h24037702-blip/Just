import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  resolveLoungeRule,
  describeLoungeRuleSource,
} from '../supabase/functions/_shared/lounge_rules.ts'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('stored Lounge rules win when exactly one active rule is available', () => {
  const resolved = resolveLoungeRule('sofa_daily_rules', [{
    id: 'db-rule',
    name: 'sofa_daily_rules',
    version: 7,
    content: '  数据库规则  ',
  }])
  assert.ok(resolved)
  assert.equal(resolved.source, 'database')
  assert.equal(resolved.content, '数据库规则')
  assert.deepEqual(describeLoungeRuleSource(resolved), {
    name: 'sofa_daily_rules',
    version: 7,
    id: 'db-rule',
    source: 'database',
  })
})

test('missing or blank supported Lounge rules get deterministic Veyr fallback', () => {
  for (const name of ['sofa_daily_rules', 'sofa_work_rules']) {
    const missing = resolveLoungeRule(name, [])
    assert.ok(missing)
    assert.equal(missing.source, 'builtin-fallback')
    assert.match(missing.id, /^builtin:veyr-lounge-rule:/u)
    assert.ok(missing.content.length > 40)

    const blank = resolveLoungeRule(name, [{
      id: 'blank',
      name,
      version: 3,
      content: '   ',
    }])
    assert.equal(blank?.source, 'builtin-fallback')
  }
})

test('unsupported or duplicate Lounge rule bindings still fail closed', () => {
  assert.equal(resolveLoungeRule('unknown_rules', []), null)
  const duplicate = [
    { id: 'a', name: 'sofa_daily_rules', version: 1, content: 'a' },
    { id: 'b', name: 'sofa_daily_rules', version: 2, content: 'b' },
  ]
  assert.equal(resolveLoungeRule('sofa_daily_rules', duplicate), null)
})

test('server Lounge worker keeps identity/style strict and only sofa rules may fallback', () => {
  const worker = read('supabase/functions/conversation-dispatch/lounge.ts')
  assert.match(worker, /const requiredPromptNames = \[port\.identity_prompt_name,port\.style_prompt_name\]/u)
  assert.match(worker, /requiredPromptNames\.some\(n => !promptResult\.data\.some/u)
  assert.match(worker, /const loungeRule = resolveLoungeRule\(ruleName, promptResult\.data\)/u)
  assert.match(worker, /if \(!loungeRule\) throw new Error\('lounge rule unavailable'\)/u)
  assert.match(worker, /describeLoungeRuleSource\(loungeRule\)/u)
  assert.doesNotMatch(worker, /names\.some\(n => !promptResult\.data\.some/u)
})

test('Lounge fallback is code-level compatibility and does not reseed legacy prompt rows', () => {
  const helper = read('supabase/functions/_shared/lounge_rules.ts')
  assert.match(helper, /builtin-fallback/u)
  assert.match(helper, /sofa_daily_rules/u)
  assert.match(helper, /sofa_work_rules/u)
  assert.doesNotMatch(helper, /insert into public\.prompt_templates/iu)
})
