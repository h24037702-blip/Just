import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(path, 'utf8')

test('home defaults to the user high-frequency Veyr surfaces', () => {
  const source = read('src/storage/homeLayout.ts')
  assert.match(source, /\['chat', 'rp', 'watch', 'draw', 'library', 'memory', 'veyr-self', 'to-veyr', 'adult-play', 'cottage', 'improve', 'settings'\]/)
  assert.doesNotMatch(source, /page1:\s*\{[\s\S]*?iconOrder:\s*\[[^\]]*'checkin'/)
})

test('chat exposes documents separately from image upload and can link a message into RP', () => {
  const source = read('src/pages/ChatPage.tsx')
  assert.match(source, /accept="\.txt,\.md,\.pdf,\.docx,\.epub/)
  assert.doesNotMatch(source, /application\/msword/)
  assert.match(source, /accept="image\/\*"/)
  assert.match(source, /加入 RP 上下文/)
  assert.match(source, /chat_context_message_ids/)
})

test('RP reuses Skill Library, MCP tools, and linked chat context', () => {
  const source = read('src/pages/RpRoomPage.tsx')
  assert.match(source, /导入文风 \/ Skill 文件/)
  assert.match(source, /listMcpTools/)
  assert.match(source, /来自普通聊天的引用上下文/)
  assert.match(source, /去聊天讨论/)
})

test('drawing studio keeps image assets separate from ephemeral rendering turns', () => {
  const source = read('src/pages/DrawingStudioPage.tsx')
  assert.match(source, /MAX_RENDERED_TURNS = 6/)
  assert.match(source, /只留最后一轮/)
  assert.match(source, /清空画布/)
  assert.match(source, /reference_asset_ids: pinnedAssetIds/)
})

test('provider UI automatically exposes the catalog instead of requiring manual model IDs', () => {
  const source = read('src/pages/SettingsPage.tsx')
  assert.match(source, /实时接口当前返回 \$\{catalog\.length\} 个模型/)
  assert.match(source, /openrouter-models/)
  assert.match(source, /连接后 Veyr 会自动读取模型列表/)
})

test('old retired learning-library route redirects to the active library surface', () => {
  const source = read('src/App.tsx')
  assert.match(source, /path="\/knowledge" element=\{<Navigate to="\/stash" replace \/>\}/)
})

test('Veyr skin is loaded after App and uses the approved low-saturation palette', () => {
  const main = read('src/main.tsx')
  const skin = read('src/styles/veyrSkin.css')
  assert.ok(main.indexOf("import App from './App.tsx'") < main.indexOf("import './styles/veyrSkin.css'"))
  assert.match(skin, /--veyr-bg:\s*#1A1830/)
  assert.match(skin, /--veyr-blue:\s*#5E5A7A/)
  assert.match(skin, /--veyr-green:\s*#5E5A7A/)
})


test('chat and RP can turn useful output into reusable files and batch-link chat into RP', () => {
  const chat = read('src/pages/ChatPage.tsx')
  const rp = read('src/pages/RpRoomPage.tsx')
  const improvement = read('src/pages/ImprovementRoomPage.tsx')
  const artifact = read('src/components/FileArtifactDialog.tsx')
  assert.match(chat, /整理到 RP/)
  assert.match(chat, /rpCollectIds/)
  assert.match(chat, /保存为文件/)
  assert.match(chat, /当前会话存成文件/)
  assert.match(rp, /保存为文件/)
  assert.match(improvement, /文件工作台/)
  assert.match(improvement, /让 Veyr 起草这个文件/)
  assert.match(artifact, /保存到资料库/)
  assert.match(artifact, /下载文件/)
})


test('long mobile drafts survive reload independently in Chat and RP', () => {
  const chat = read('src/pages/ChatPage.tsx')
  const rp = read('src/pages/RpRoomPage.tsx')
  assert.match(chat, /veyr\.chat\.draft\.\$\{session\.id\}/)
  assert.match(chat, /draftPersistTimerRef/u)
  assert.match(chat, /localStorage\.setItem\(key, current\)/)
  assert.match(rp, /veyr\.rp\.draft\.\$\{sessionId\}/)
  assert.match(rp, /localStorage\.setItem\(key, draft\)/)
})


test('Todo final skin does not leak the retired pink-white planner surface', () => {
  const page = read('src/pages/TodoPage.css')
  const skin = read('src/styles/veyrSkin.css')
  assert.match(page, /linear-gradient\(180deg, #171722 0%, #20202c 54%, #191923 100%\)/u)
  assert.match(skin, /\.todo-page \.timeline-list/u)
  assert.match(skin, /\.todo-page \.todo-dashboard__col/u)
  assert.match(skin, /\.todo-page \.todo-view-switch__btn\.is-active/u)
  assert.match(skin, /\.todo-page \.todo-empty/u)
})
