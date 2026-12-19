import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('chat and RP summaries forbid invented moderation taxonomy', () => {
  const chat = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(chat, /摘要正文禁止自行引入安全审核、内容分级或危险程度标签/u)
  assert.match(chat, /摘要叙述本身继续写具体事实，不新增标签/u)
  assert.match(chat, /PREVIOUS_SUMMARY 里若已有这类模型自行添加的标签/u)
  assert.match(chat, /RP 摘要同样禁止自行引入安全审核、内容分级或危险程度标签/u)
})

test('stale cached summaries and memories are sanitized before model injection', () => {
  const chat = read('supabase/functions/openrouter-chat/index.ts')
  assert.match(chat, /sanitizeModelFacingContinuityText/u)
  assert.match(chat, /replace\(\/露骨\/gu, '直白'\)/u)
  assert.match(chat, /replace\(\/自杀\/gu, '结束生命'\)/u)
  assert.match(chat, /confirmedMemories\.map\(\(content\) => `- \$\{sanitizeModelFacingContinuityText\(content\)\}`\)/u)
  assert.match(chat, /const runtimeSummaryText = sanitizeModelFacingContinuityText\(summaryText\)/u)
  assert.match(chat, /summaryText: sanitizeModelFacingContinuityText\(parsed\.summaryText\)/u)
})

test('memory extraction and merge keep sensitive events concrete', () => {
  const memory = read('supabase/functions/memory-extract/index.ts')
  assert.match(memory, /Do not invent safety, moderation, content-rating, sexual-explicitness, or risk-taxonomy vocabulary/u)
  assert.match(memory, /Preserve the source-grounded event, action, wording, relationship context, and attribution instead/u)
  assert.match(memory, /Do not introduce safety, moderation, content-rating, sexual-explicitness, or risk-taxonomy labels while merging/u)
})

test('archive scan findings do not masquerade as whole-plugin shutdown', () => {
  const scanner = read('src/lib/pluginSecurity.ts')
  const parser = read('src/lib/pluginHost.ts')
  assert.match(scanner, /只有实际引用它的运行组件会被隔离，插件其余部分继续可用/u)
  assert.match(parser, /label: item\.severity === 'blocked' \? '安全文件标记' : '安全提醒'/u)
  assert.match(parser, /status: 'adapted'/u)
  assert.match(parser, /这不代表整个插件被停用/u)
})

test('Agent Plugin Host lives in the workflow settings section', () => {
  const settings = read('src/pages/SettingsPage.tsx')
  const workflowStart = settings.indexOf("settingsSectionElementId('workflow-instructions')")
  const pluginHost = settings.indexOf('<PluginHostSettingsPanel userId={user.id} />')
  const externalMcp = settings.indexOf('<ExternalMcpSettingsPanel userId={user?.id ?? null} />')
  assert.ok(workflowStart >= 0)
  assert.ok(pluginHost > workflowStart)
  assert.ok(externalMcp >= 0 && externalMcp < workflowStart)
  assert.equal(settings.includes('<PluginHostSettingsPanel userId={user?.id ?? null} />'), false)
})
