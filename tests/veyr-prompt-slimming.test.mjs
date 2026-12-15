import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('tool-specific Library patch guidance leaves always-on Veyr prompts but remains beside the tools', () => {
  const migration = read('supabase/migrations/20261212171000_veyr_prompt_slimming.sql')
  const library = read('supabase/functions/veyr-library-mcp/index.ts')
  const selection = read('src/lib/chatToolSelection.ts')
  const release = read('scripts/veyr-remote-release.sh')

  assert.match(migration, /\[VEYR \/ 局部文件编辑默认\]/u)
  assert.match(migration, /skill_veyr_voice_v4_home/u)
  assert.match(migration, /veyr_minimal_core/u)
  assert.match(migration, /active = false/u)
  assert.match(library, /修改已有文件默认采用局部编辑/u)
  assert.match(library, /library_find_in_file/u)
  assert.match(library, /library_patch_file/u)
  assert.match(selection, /LIBRARY_EDIT_TOOL_NAMES/u)
  assert.match(selection, /'library_patch_file'/u)
  assert.match(release, /20261212171000_veyr_prompt_slimming\.sql/u)
})

test('affect keeps state tracking while using a compact per-turn instruction block', async () => {
  const { buildVeyrAffectPrompt, initialVeyrAffectSnapshot } = await import('../src/lib/affectEngine.ts')
  const prompt = buildVeyrAffectPrompt(initialVeyrAffectSnapshot(1), 2)

  assert.match(prompt, /\[VEYR AFFECT\]/u)
  assert.match(prompt, /⟦VA:e=warm⟧/u)
  assert.doesNotMatch(prompt, /⟦VA:e=desire⟧/u)
  assert.doesNotMatch(prompt, /欲望 \d+/u)
  assert.match(prompt, /未结事项/u)
  assert.ok(prompt.length < 1100, `affect prompt regressed to ${prompt.length} chars`)
})
