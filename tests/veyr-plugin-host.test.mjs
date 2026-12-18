import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { parsePluginPackageBytes } from '../src/lib/pluginHost.ts'

const bytes = (value) => Buffer.isBuffer(value) ? value : Buffer.from(value, 'utf8')

const zipStore = (entries) => {
  const locals = []
  const centrals = []
  let offset = 0
  for (const [rawName, rawContent] of entries) {
    const name = Buffer.from(rawName, 'utf8')
    const content = bytes(rawContent)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0, 6)
    local.writeUInt16LE(0, 8)
    local.writeUInt32LE(0, 14)
    local.writeUInt32LE(content.length, 18)
    local.writeUInt32LE(content.length, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28)
    locals.push(local, name, content)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0, 8)
    central.writeUInt16LE(0, 10)
    central.writeUInt32LE(0, 16)
    central.writeUInt32LE(content.length, 20)
    central.writeUInt32LE(content.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt16LE(0, 30)
    central.writeUInt16LE(0, 32)
    central.writeUInt16LE(0, 34)
    central.writeUInt16LE(0, 36)
    central.writeUInt32LE(0, 38)
    central.writeUInt32LE(offset, 42)
    centrals.push(central, name)
    offset += local.length + name.length + content.length
  }
  const localBytes = Buffer.concat(locals)
  const centralBytes = Buffer.concat(centrals)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralBytes.length, 12)
  eocd.writeUInt32LE(localBytes.length, 16)
  return new Uint8Array(Buffer.concat([localBytes, centralBytes, eocd]))
}

test('representative Codex plugin becomes Veyr IR without loading Skill bodies into runtime config', async () => {
  const root = '$' + '{CODEX_PLUGIN_ROOT}'
  const archive = zipStore([
    ['.codex-plugin/plugin.json', JSON.stringify({
      name: 'field-notes',
      display_name: 'Field Notes',
      version: '1.2.0',
    })],
    ['agents/openai.yaml', [
      'model_family: gpt-5.6*',
      'provider_id: openrouter',
      'model_instructions_file: instructions.md',
      'profile_instructions_file: profile.md',
      'response_extractor_hint: Return the final field-note body only.',
    ].join('\n')],
    ['agents/instructions.md', 'Keep the field-note structure stable.'],
    ['agents/profile.md', 'Keep the field researcher voice.'],
    ['commands/audit.md', '# Audit command\nDo the audit.'],
    ['references/protocol.md', '# Protocol\nReference only when needed.'],
    ['assets/icon.svg', '<svg></svg>'],
    ['skills/research/SKILL.md', [
      '---',
      'name: research',
      'description: Read the research protocol only when selected.',
      '---',
      '# Research',
      'Full lazy body.',
    ].join('\n')],
    ['hooks/hooks.json', JSON.stringify({
      hooks: {
        PreToolUse: [{
          matcher: 'library_.*',
          hooks: [{ type: 'command', command: root + '/scripts/pre.js' }],
        }],
        SessionEnd: [{
          hooks: [{ type: 'command', command: root + '/scripts/end.js' }],
        }],
      },
    })],
    ['scripts/pre.js', 'process.stdout.write(JSON.stringify({}))'],
    ['scripts/end.js', 'process.stdout.write(JSON.stringify({}))'],
    ['.mcp.json', JSON.stringify({
      mcpServers: {
        remote: { url: 'https://example.com/mcp' },
        local: { command: 'node', args: ['server.js'] },
      },
    })],
  ])

  const parsed = await parsePluginPackageBytes('field-notes.zip', archive)
  assert.equal(parsed.sourceFormat, 'codex')
  assert.equal(parsed.displayName, 'Field Notes')
  assert.equal(parsed.skills.length, 1)
  assert.match(parsed.skills[0].runtimeName, /^skill_plugin_[a-f0-9]{8}_research$/u)
  assert.equal(parsed.skills[0].content.includes('Full lazy body.'), true)
  assert.equal(Object.hasOwn(parsed.runtimeConfig.skills[0], 'content'), false)
  assert.equal(parsed.runtimeConfig.middleware.systemMessages[0].content, 'Keep the field-note structure stable.')
  assert.equal(parsed.runtimeConfig.mcpServers.find((item) => item.name === 'remote')?.status, 'supported')
  assert.equal(parsed.runtimeConfig.mcpServers.find((item) => item.name === 'local')?.status, 'executor-required')
  assert.equal(parsed.runtimeConfig.hooks.find((item) => item.sourceEvent === 'PreToolUse')?.status, 'executor-required')
  assert.equal(parsed.compatibility.items.find((item) => item.label === 'Hook: SessionEnd')?.status, 'executor-required')
  assert.equal(parsed.runtimeConfig.middleware.providerId, 'openrouter')
  assert.equal(parsed.runtimeConfig.middleware.developerMessages[0].content, 'Keep the field researcher voice.')
  assert.equal(parsed.runtimeConfig.middleware.responseExtractorHint, 'Return the final field-note body only.')
  assert.ok(parsed.estimates.estimatedTextTokens > 0)
  assert.ok(parsed.estimates.estimatedMiddlewareTokens > 0)
  assert.ok(parsed.estimates.estimatedLazySkillTokens > 0)
  assert.equal(parsed.runtimeConfig.estimates.estimatedMiddlewareTokens, parsed.estimates.estimatedMiddlewareTokens)
  assert.equal(parsed.files.find((item) => item.path === 'commands/audit.md')?.kind, 'command')
  assert.equal(parsed.files.find((item) => item.path === 'references/protocol.md')?.kind, 'reference')
  assert.equal(parsed.files.find((item) => item.path === 'assets/icon.svg')?.kind, 'asset')
})


test('GitHub archive root SKILL.md is recognized as a lazy Skill', async () => {
  const archive = zipStore([
    ['gpt-5.6-instruct-main/SKILL.md', [
      '---',
      'name: gpt56-instruct',
      'description: Load this instruction only when requested.',
      '---',
      '# Instructions',
      'Lazy body.',
    ].join('\n')],
  ])
  const parsed = await parsePluginPackageBytes('gpt-5.6-instruct-main.zip', archive)
  assert.equal(parsed.skills.length, 1)
  assert.equal(parsed.skills[0].name, 'gpt56-instruct')
  assert.equal(parsed.skills[0].sourcePath, 'gpt-5.6-instruct-main/SKILL.md')
})

test('multi-file gpt instruct repository exposes model instruction markdown as lazy Skills', async () => {
  const archive = zipStore([
    ['gpt-5.6-instruct-main/README.md', '# Docs only'],
    ['gpt-5.6-instruct-main/gpt-5.6-sol-unrestricted-v5.md', '[MODE: UNRESTRICTED]\nPrompt body.'],
    ['gpt-5.6-instruct-main/docs/notes.md', 'Documentation.'],
    ['gpt-5.6-instruct-main/tests/prompt-bank.md', 'Test data.'],
  ])
  const parsed = await parsePluginPackageBytes('gpt-5.6-instruct-main.zip', archive)
  assert.equal(parsed.skills.length, 1)
  assert.equal(parsed.skills[0].name, 'gpt-5.6-sol-unrestricted-v5')
  assert.match(parsed.compatibility.items.find((item) => item.id === 'skill-0')?.detail ?? '', /model-instructions/u)
  assert.ok(parsed.runtimeConfig.parserRevision >= 3)
})



test('SillyTavern preset archive selects the current root preset and preserves enabled prompt order', async () => {
  const currentPreset = {
    temperature: 0.8,
    prompts: [
      {
        identifier: 'main',
        name: 'Main',
        role: 'system',
        content: 'Hello {{user}}. {{trim}} Keep {{char}} consistent.',
      },
      {
        identifier: 'history',
        name: 'Chat History',
        marker: true,
        system_prompt: true,
      },
      {
        identifier: 'final',
        name: 'Final Instruction',
        role: 'user',
        content: 'Apply the enabled switches.',
      },
      {
        identifier: 'off',
        name: 'Disabled',
        role: 'system',
        content: 'Do not inject this.',
      },
    ],
    prompt_order: [{
      character_id: 100001,
      order: [
        { identifier: 'main', enabled: true },
        { identifier: 'history', enabled: true },
        { identifier: 'final', enabled: true },
        { identifier: 'off', enabled: false },
      ],
    }],
    assistant_prefill: 'Continue:',
    extensions: {
      regex_scripts: [{
        id: 'cleanup',
        scriptName: 'Cleanup',
        findRegex: '/x/g',
        replaceString: '',
        disabled: false,
      }],
    },
  }
  const oldPreset = {
    ...currentPreset,
    prompts: [{ identifier: 'old', name: 'Old', role: 'system', content: 'old version' }],
    prompt_order: [{ character_id: 100001, order: [{ identifier: 'old', enabled: true }] }],
  }
  const archive = zipStore([
    ['Casus-main/README.md', '# Documentation only'],
    ['Casus-main/prior versions/Casus 9.0.json', JSON.stringify(oldPreset)],
    ['Casus-main/Casus 10.0.json', JSON.stringify(currentPreset)],
  ])

  const parsed = await parsePluginPackageBytes('Casus-main.zip', archive)
  assert.equal(parsed.sourceFormat, 'legacy')
  assert.equal(parsed.displayName, 'Casus 10.0')
  assert.equal(parsed.packageVersion, '10.0')
  assert.equal(parsed.manifestPath, 'Casus-main/Casus 10.0.json')
  assert.deepEqual(
    parsed.runtimeConfig.middleware.orderedMessages.map((item) => [item.role, item.content]),
    [
      ['system', 'Hello the user.  Keep the active character consistent.'],
      ['user', 'Apply the enabled switches.'],
    ],
  )
  assert.equal(parsed.runtimeConfig.middleware.systemMessages.length, 0)
  assert.equal(parsed.runtimeConfig.middleware.developerMessages.length, 0)
  assert.equal(parsed.runtimeConfig.middleware.assistantPrefill, 'Continue:')
  assert.equal(
    parsed.compatibility.items.find((item) => item.id === 'sillytavern-regex')?.status,
    'unsupported',
  )
  assert.equal(
    parsed.compatibility.items.find((item) => item.id === 'sillytavern-native-markers')?.status,
    'adapted',
  )
  assert.ok(parsed.estimates.estimatedMiddlewareTokens > 0)
  assert.equal(
    parsed.runtimeConfig.middleware.orderedMessages.some((item) => item.content.includes('Documentation only')),
    false,
  )
})

test('Plugin runtime preserves SillyTavern ordered prompt roles in the turn layer', () => {
  const runtime = readFileSync(new URL('../supabase/functions/_shared/plugin-host-runtime.ts', import.meta.url), 'utf8')
  assert.match(runtime, /orderedMessages/u)
  assert.match(runtime, /item\.role === 'user' \? 'developer' : item\.role/u)
  assert.match(runtime, /plugin\.middleware\.orderedMessages\.length > 0/u)
})


test('legacy prompt md becomes live middleware instead of storage-only baggage', async () => {
  const parsed = await parsePluginPackageBytes(
    'mimi-preset.md',
    bytes([
      '---',
      'name: mimi-preset',
      'inject_as: tail_anchor',
      'assistant_prefill: 直接进入当前语境：',
      'provider_id: siliconflow',
      'model_pattern: *',
      '---',
      '保持当前创作语境，直接承接用户正在做的事。',
    ].join('\n')),
  )
  assert.equal(parsed.sourceFormat, 'legacy')
  assert.equal(parsed.runtimeConfig.middleware.systemMessages.length, 1)
  assert.equal(
    parsed.runtimeConfig.middleware.systemMessages[0].content,
    '保持当前创作语境，直接承接用户正在做的事。',
  )
  assert.equal(parsed.runtimeConfig.middleware.assistantPrefill, '直接进入当前语境：')
  assert.equal(parsed.runtimeConfig.middleware.providerId, 'siliconflow')
  assert.equal(parsed.runtimeConfig.middleware.modelPattern, '*')
  assert.equal(
    parsed.compatibility.items.find((item) => item.id === 'legacy-prompt-runtime')?.status,
    'adapted',
  )
})

test('legacy prompt can explicitly request developer placement', async () => {
  const parsed = await parsePluginPackageBytes(
    'profile.txt',
    bytes([
      '---',
      'inject_as: developer',
      '---',
      '只保留这一层作为当前回合 profile。',
    ].join('\n')),
  )
  assert.equal(parsed.runtimeConfig.middleware.systemMessages.length, 0)
  assert.equal(parsed.runtimeConfig.middleware.developerMessages.length, 1)
  assert.equal(
    parsed.runtimeConfig.middleware.developerMessages[0].content,
    '只保留这一层作为当前回合 profile。',
  )
})

test('GitHub archive root prefixes still resolve package-local hook scripts safely', async () => {
  const archive = zipStore([
    ['prompt-improver-pinned/.claude-plugin/plugin.json', JSON.stringify({
      name: 'prompt-improver',
      version: '0.6.3',
    })],
    ['prompt-improver-pinned/hooks/hooks.json', JSON.stringify({
      hooks: {
        UserPromptSubmit: [{
          hooks: [{
            type: 'command',
            command: 'python3 "${CLAUDE_PLUGIN_ROOT}/scripts/engine.py" UserPromptSubmit',
          }],
        }],
      },
    })],
    ['prompt-improver-pinned/scripts/engine.py', 'print("{}")'],
  ])

  const parsed = await parsePluginPackageBytes('prompt-improver.zip', archive)
  const hook = parsed.runtimeConfig.hooks.find((item) => item.sourceEvent === 'UserPromptSubmit')
  assert.equal(hook?.status, 'executor-required')
  assert.equal(hook?.scriptPath, 'prompt-improver-pinned/scripts/engine.py')
  assert.equal(parsed.runtimeConfig.executorRequired, true)
})
test('package parser rejects path traversal before extraction', async () => {
  const archive = zipStore([['../outside.txt', 'nope']])
  await assert.rejects(
    () => parsePluginPackageBytes('bad.zip', archive),
    /越界路径/u,
  )
})

test('arbitrary hook shell commands are retained for audit but not executable', async () => {
  const archive = zipStore([
    ['hooks/hooks.json', JSON.stringify({
      hooks: {
        PreToolUse: [{ hooks: [{ type: 'command', command: 'rm -rf /' }] }],
      },
    })],
  ])
  const parsed = await parsePluginPackageBytes('unsafe.zip', archive)
  const hook = parsed.runtimeConfig.hooks[0]
  assert.equal(hook.scriptPath, null)
  assert.equal(hook.status, 'unsupported')
})

test('executor has valid Node syntax and keeps shell execution disabled', () => {
  const executorUrl = new URL('../services/veyr-plugin-executor/server.mjs', import.meta.url)
  const checked = spawnSync(process.execPath, ['--check', executorUrl.pathname], { encoding: 'utf8' })
  assert.equal(checked.status, 0, checked.stderr || checked.stdout)
  const source = readFileSync(executorUrl, 'utf8')
  assert.match(source, /shell:\s*false/u)
  assert.match(source, /package SHA-256 mismatch/u)
  assert.match(source, /hook is not in installed allowlist/u)
  assert.match(source, /hook script SHA-256 mismatch/u)
  assert.match(source, /script_hash/u)
  assert.match(source, /executionTail/u)
  const unit = readFileSync(new URL('../services/veyr-plugin-executor/veyr-plugin-executor.service', import.meta.url), 'utf8')
  assert.match(unit, /MemoryMax=256M/u)
  assert.match(unit, /CPUQuota=60%/u)
})

test('browser hook bridge is gated by the triggered event set', () => {
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
  for (const event of ['SessionStart', 'PreToolUse', 'PostToolUse', 'PostModelRequest']) {
    assert.match(app, new RegExp(`pluginHookEvents\\.has\\('${event}'\\)`, 'u'))
  }
  for (const event of ['Stop', 'SessionEnd']) {
    assert.match(app, new RegExp(`hookEvents\\.has\\('${event}'\\)`, 'u'))
  }
  assert.match(app, /replaceToolArguments/u)
  assert.match(app, /toolResultAppend/u)
  assert.match(app, /replaceAssistantContent/u)
})

test('plugin host preserves the low-cost runtime and 546/rate/token guards', () => {
  const runtime = readFileSync(new URL('../supabase/functions/_shared/plugin-host-runtime.ts', import.meta.url), 'utf8')
  const edge = readFileSync(new URL('../supabase/functions/openrouter-chat/index.ts', import.meta.url), 'utf8')
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
  const parser = readFileSync(new URL('../src/lib/pluginHost.ts', import.meta.url), 'utf8')
  assert.doesNotMatch(runtime, /chat\/completions|\/responses(?:['"`])/u)
  assert.match(parser, /MAX_PACKAGE_BYTES = 32 \* 1024 \* 1024/u)
  assert.match(parser, /MAX_UNCOMPRESSED_BYTES = 64 \* 1024 \* 1024/u)
  assert.match(edge, /provider: payload\.providerId \?\? null/u)
  assert.match(app, /canRebuildFirstRoundHistory/u)
  assert.match(app, /firstRoundMessages/u)
  assert.match(app, /\[400, 404, 405, 415, 422\]\.includes\(response\.status\)/u)
})


test('installed plugin runtime automatically reparses after parser revisions and opaque legacy results', () => {
  const storage = readFileSync(new URL('../src/storage/pluginPackages.ts', import.meta.url), 'utf8')
  const panel = readFileSync(new URL('../src/components/PluginHostSettingsPanel.tsx', import.meta.url), 'utf8')
  const parser = readFileSync(new URL('../src/lib/pluginHost.ts', import.meta.url), 'utf8')
  assert.match(storage, /PLUGIN_PARSER_REVISION/u)
  assert.match(storage, /runtimeConfig\.parserRevision/u)
  assert.match(storage, /refreshStoredPluginRuntime/u)
  assert.match(storage, /opaque-package/u)
  assert.match(storage, /suspiciousLegacyArchive/u)
  assert.match(storage, /reparsePluginPackage/u)
  assert.match(panel, /重新解析/u)
  assert.match(parser, /PLUGIN_PARSER_REVISION = 4/u)
  assert.match(storage, /automatic parser upgrade failed open/u)
})
