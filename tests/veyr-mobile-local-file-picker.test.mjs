import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(path, 'utf8')

test('mobile document pickers keep the native file input inside the real tap target', () => {
  const chat = read('src/pages/ChatPage.tsx')
  const chatCss = read('src/pages/ChatPage.css')
  const shelf = read('src/components/LibraryShelf.tsx')
  const stashCss = read('src/pages/StashPage.css')
  const rp = read('src/pages/RpRoomPage.tsx')
  const rpCss = read('src/pages/RpRoomPage.css')
  const prompt = read('src/pages/PromptLibraryPage.tsx')
  const promptCss = read('src/pages/PromptLibraryPage.css')

  assert.match(chat, /chat-native-file-trigger/u)
  assert.match(chat, /className="chat-native-file-input"/u)
  assert.doesNotMatch(chat, /onClick=\{\(\) => assetInputRef\.current\?\.click\(\)\}/u)
  assert.match(chatCss, /\.chat-native-file-input\s*\{[\s\S]*?inset:\s*0;[\s\S]*?width:\s*100%;[\s\S]*?height:\s*100%;[\s\S]*?opacity:\s*0;/u)
  assert.doesNotMatch(chatCss, /\.chat-native-file-input\s*\{[^}]*display:\s*none/u)
  assert.match(chatCss, /\.chat-native-file-trigger\s*\{[\s\S]*?display:\s*inline-flex;[\s\S]*?align-items:\s*center;[\s\S]*?justify-content:\s*center;/u)

  assert.match(shelf, /className="stash-library__native-file-input"/u)
  assert.match(stashCss, /\.stash-library__native-file-input\s*\{[\s\S]*?inset:\s*0;[\s\S]*?inline-size:\s*100%;[\s\S]*?block-size:\s*100%;[\s\S]*?opacity:\s*0;/u)
  assert.doesNotMatch(stashCss, /\.stash-library__native-file-input\s*\{[^}]*pointer-events:\s*none/u)

  assert.match(rp, /rp-native-file-trigger/u)
  assert.match(rp, /className="rp-native-file-input"/u)
  assert.doesNotMatch(rp, /skillImportRef\.current\?\.click\(\)/u)
  assert.match(rpCss, /\.rp-native-file-input\s*\{[\s\S]*?inset:\s*0;[\s\S]*?width:\s*100%;[\s\S]*?height:\s*100%;[\s\S]*?opacity:\s*0;/u)

  assert.match(prompt, /prompt-native-file-trigger/u)
  assert.match(prompt, /className="prompt-native-file-input"/u)
  assert.doesNotMatch(prompt, /importRef\.current\?\.click\(\)/u)
  assert.match(promptCss, /\.prompt-native-file-input\s*\{[\s\S]*?inset:\s*0;[\s\S]*?width:\s*100%/u)
})
