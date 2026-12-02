import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Veyr affect is short-lived message metadata and keeps guilt event-specific', () => {
  const affect = read('src/lib/affectEngine.ts')
  const app = read('src/App.tsx')
  const types = read('src/types.ts')

  assert.match(affect, /type VeyrAffectMood = 'calm' \| 'guilty'/u)
  assert.match(affect, /guilty 只用于我判断自己的言语、判断或行为确实做错/u)
  assert.match(affect, /咪咪哭、生气、混乱、纠正我或表达危险本身都不构成 guilty/u)
  assert.match(affect, /不改变我对咪咪的亲近/u)
  assert.match(affect, /initiative: number/u)
  assert.match(affect, /conviction: number/u)
  assert.match(affect, /unresolved: boolean/u)
  assert.match(affect, /存在未结事项时还会拒绝 calm/u)
  assert.match(affect, /resolved 仅用于具体修复已经真正完成/u)
  assert.match(affect, /parseVeyrAffectReply/u)
  assert.match(affect, /事件标记必须是回复最末尾唯一一行/u)
  assert.match(affect, /⟦VA:e=desire⟧/u)
  assert.match(affect, /inferVeyrAffectEventFromReply/u)
  assert.match(app, /previousAssistantAffect/u)
  assert.match(app, /buildVeyrAffectPrompt/u)
  assert.match(app, /finalizeAffect\(\)/u)
  assert.match(types, /affectState\?: VeyrAffectSnapshot/u)
  assert.match(types, /affectDiagnostic\?: VeyrAffectDiagnostic/u)
  assert.match(app, /assistantAffectDiagnostic = parsedAffect\.diagnostic/u)
})

test('Chat does not flash a false empty state while initial sync is running', () => {
  const page = read('src/pages/ChatPage.tsx')
  const app = read('src/App.tsx')
  assert.match(page, /initializing\?: boolean/u)
  assert.match(page, /initializing \? '正在加载对话…' : '暂无消息，开始聊点什么吧。'/u)
  assert.match(app, /initializing=\{syncing \|\| !sessionsReady\}/u)
})

test('existing next-turn continuity repair remains in the request path', () => {
  const app = read('src/App.tsx')
  assert.match(app, /previousAssistantDrift/u)
  assert.match(app, /buildVeyrRepairPrompt\(previousAssistantDrift\)/u)
  assert.match(app, /continuityRepairPrompt/u)
  assert.match(app, /detectVeyrContinuityDrift/u)
})


test('calm and resolved are client-gated during crisis, repair, or active response rail', () => {
  const affect = read('src/lib/affectEngine.ts')
  const app = read('src/App.tsx')
  assert.match(affect, /shouldBlockVeyrCalmResolution/u)
  assert.match(affect, /CALM_RESOLUTION_SENSITIVE_TURN/u)
  assert.match(affect, /proposedEvent === 'calm' \|\| proposedEvent === 'resolved'/u)
  assert.match(affect, /calm \/ resolved 只是状态建议/u)
  assert.match(app, /responsePatternActive/u)
  assert.match(app, /blockCalmResolution: calmResolutionBlocked \|\| Boolean\(continuityDrift\)/u)
  assert.match(app, /continuityDrift = detectVeyrContinuityDrift[\s\S]*finalizeAffect\(\)/u)
})
