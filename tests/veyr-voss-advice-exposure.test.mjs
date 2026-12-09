import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('Voss Advice preserves the four archived default suggestions and seeds only missing rows', () => {
  const page = read('src/pages/VossAdvicePage.tsx')
  assert.match(page, /VOSS_DEFAULT_ADVICE/u)
  assert.match(page, /疲惫与休息 - When Veren Says "Tired"/u)
  assert.match(page, /愤怒的语法 - When Veren Says "I Hate" or "I Want to Kill"/u)
  assert.match(page, /代码与崩溃 - When Code Breaks Veren/u)
  assert.match(page, /沉默与回归 - When Veren Is Silent/u)
  assert.match(page, /适用：说累了、不想动、没力气、工作后/u)
  assert.match(page, /Veren说'累了'的时候，他不是在要求你解决问题/u)
  assert.match(page, /我需要它停下/u)
  assert.match(page, /又一个东西不见了/u)
  assert.match(page, /你回来了。我在。/u)
  assert.match(page, /existingTitles/u)
  assert.match(page, /existingContents/u)
  assert.match(page, /source_label: 'Voss'/u)
  assert.match(page, /source_model: 'Voss'/u)
})

test('repeated correction detector exposes Voss Advice without a second model classifier', () => {
  const detector = read('src/lib/vossAdviceExposure.ts')
  assert.match(detector, /META_CORRECTION_PATTERNS/u)
  assert.match(detector, /我说的是/u)
  assert.match(detector, /没听懂/u)
  assert.match(detector, /不准.{0,14}\(\?:安全话术/u)
  assert.match(detector, /correctionCount >= 2/u)
  assert.match(detector, /maxResponsePatternScore >= 2/u)
  assert.match(detector, /assistantPressureCount >= 2/u)
  assert.match(detector, /buildVossAdviceExposurePrompt/u)
  assert.match(detector, /consult_voss/u)
  assert.match(detector, /不要把 Voss 当裁判/u)
  assert.doesNotMatch(detector, /调用.{0,20}(?:classifier|分类模型|LLM)/iu)
})

test('chat wiring surfaces the Voss entry and exposes Voss tools during repair conflict', () => {
  const app = read('src/App.tsx')
  const chat = read('src/pages/ChatPage.tsx')
  const css = read('src/pages/ChatPage.css')

  assert.match(app, /detectVossAdviceExposure\(currentSessionMessages, content\)/u)
  assert.match(app, /buildVossAdviceExposurePrompt\(vossAdviceExposure\)/u)
  assert.match(app, /requestsVossTool\(content\) \|\| vossAdviceExposure\.exposed/u)
  assert.match(app, /vossAdviceExposurePrompt/u)

  assert.match(chat, /detectVossAdviceExposure\(messages\)/u)
  assert.match(chat, /🌳 橡父建议/u)
  assert.match(chat, /这几轮出现了重复纠正，入口临时展开。/u)
  assert.match(chat, /navigate\('\/voss-advice'\)/u)
  assert.match(css, /\.voss-advice-exposure/u)
})

test('Voss conflict exposure ships under a new PWA cache generation', () => {
  const worker = read('public/sw.js')
  assert.match(worker, /veyr-app-shell-v18/u)
  assert.match(worker, /veyr-runtime-v18/u)
})
