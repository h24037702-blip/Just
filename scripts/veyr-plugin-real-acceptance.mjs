import assert from 'node:assert/strict'
import { parsePluginPackageBytes } from '../src/lib/pluginHost.ts'

const MAX_ACCEPTANCE_ARCHIVE_BYTES = 12 * 1024 * 1024
const FETCH_TIMEOUT_MS = 30_000
const FETCH_ATTEMPTS = 2

const sources = {
  promptImprover: {
    label: 'severity1/claude-code-prompt-improver',
    ref: '50aae187bb4f08b852f318234b654df3332726a4',
    url: 'https://codeload.github.com/severity1/claude-code-prompt-improver/zip/50aae187bb4f08b852f318234b654df3332726a4',
  },
  wakatime: {
    label: 'wakatime/claude-code-wakatime',
    ref: '95eba979962ee195aef71eaffed3be812fb8c5f3',
    url: 'https://codeload.github.com/wakatime/claude-code-wakatime/zip/95eba979962ee195aef71eaffed3be812fb8c5f3',
  },
}

const downloadPinnedArchive = async (source) => {
  let lastError = null
  for (let attempt = 1; attempt <= FETCH_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(source.url, {
        headers: { 'user-agent': 'veyr-plugin-host-acceptance/1' },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      })
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`)
      }
      const bytes = new Uint8Array(await response.arrayBuffer())
      if (bytes.byteLength === 0) throw new Error('empty archive')
      if (bytes.byteLength > MAX_ACCEPTANCE_ARCHIVE_BYTES) {
        throw new Error(`archive exceeds ${MAX_ACCEPTANCE_ARCHIVE_BYTES} byte acceptance cap`)
      }
      return bytes
    } catch (error) {
      lastError = error
      if (attempt < FETCH_ATTEMPTS) {
        await new Promise((resolve) => setTimeout(resolve, 750 * attempt))
      }
    }
  }
  throw new Error(`failed to download pinned real plugin ${source.label}@${source.ref}: ${String(lastError)}`)
}

const assertHashShape = (value) => {
  assert.match(value, /^[a-f0-9]{64}$/u)
}

const acceptPromptImprover = async () => {
  const source = sources.promptImprover
  const bytes = await downloadPinnedArchive(source)
  const parsed = await parsePluginPackageBytes('prompt-improver-real.zip', bytes)

  assert.equal(parsed.sourceFormat, 'claude')
  assert.equal(parsed.name, 'prompt_improver')
  assert.equal(parsed.packageVersion, '0.6.3')
  assert.equal(parsed.skills.length, 1)
  assert.equal(parsed.runtimeConfig.skills.length, 1)
  assert.equal(Object.hasOwn(parsed.runtimeConfig.skills[0], 'content'), false)

  const userPromptHook = parsed.runtimeConfig.hooks.find((hook) => hook.sourceEvent === 'UserPromptSubmit')
  const preToolHook = parsed.runtimeConfig.hooks.find((hook) => hook.sourceEvent === 'PreToolUse')
  assert.equal(userPromptHook?.status, 'executor-required')
  assert.match(userPromptHook?.scriptPath ?? '', /\/scripts\/engine\.py$/u)
  assert.equal(preToolHook?.status, 'executor-required')
  assert.match(preToolHook?.scriptPath ?? '', /\/scripts\/engine\.py$/u)
  assert.equal(parsed.runtimeConfig.executorRequired, true)

  const unsupportedSubagent = parsed.compatibility.items.find((item) => item.label === 'Hook: SubagentStart')
  assert.equal(unsupportedSubagent?.status, 'unsupported')
  assertHashShape(parsed.packageHash)

  return {
    source: `${source.label}@${source.ref}`,
    packageHash: parsed.packageHash,
    sourceFormat: parsed.sourceFormat,
    skills: parsed.skills.length,
    executorHooks: parsed.runtimeConfig.hooks.filter((hook) => hook.status === 'executor-required').length,
    unsupported: parsed.compatibility.counts.unsupported,
  }
}

const acceptWakatime = async () => {
  const source = sources.wakatime
  const bytes = await downloadPinnedArchive(source)
  const parsed = await parsePluginPackageBytes('claude-code-wakatime-real.zip', bytes)

  assert.equal(parsed.sourceFormat, 'claude')
  assert.equal(parsed.name, 'claude_code_wakatime')
  assert.equal(parsed.packageVersion, '4.1.2')

  const knownHooks = parsed.runtimeConfig.hooks.filter((hook) =>
    ['SessionEnd', 'PreToolUse', 'PostToolUse', 'UserPromptSubmit', 'PreCompact'].includes(hook.sourceEvent),
  )
  assert.equal(knownHooks.length, 5)
  for (const hook of knownHooks) {
    assert.equal(hook.status, 'unsupported')
    assert.equal(hook.scriptPath, null)
  }
  assert.equal(parsed.runtimeConfig.executorRequired, false)

  const unsupportedSubagent = parsed.compatibility.items.find((item) => item.label === 'Hook: SubagentStop')
  assert.equal(unsupportedSubagent?.status, 'unsupported')
  assert.ok(parsed.compatibility.items.some((item) =>
    item.label.startsWith('Scripts × ') && item.status === 'executor-required'
  ))
  assertHashShape(parsed.packageHash)

  return {
    source: `${source.label}@${source.ref}`,
    packageHash: parsed.packageHash,
    sourceFormat: parsed.sourceFormat,
    hooksPreservedButNotExecuted: knownHooks.length,
    unsupported: parsed.compatibility.counts.unsupported,
  }
}

const results = []
results.push(await acceptPromptImprover())
results.push(await acceptWakatime())

console.log('[Veyr Plugin Host real acceptance]')
console.log(JSON.stringify(results, null, 2))
