import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('reply quotes are capped at three and stored as message metadata', () => {
  const helper = read('src/lib/messageReplyQuotes.ts')
  const types = read('src/types.ts')
  const chat = read('src/pages/ChatPage.tsx')
  const app = read('src/App.tsx')
  const rp = read('src/pages/RpRoomPage.tsx')

  assert.match(helper, /MAX_REPLY_QUOTES = 3/u)
  assert.match(helper, /slice\(-MAX_REPLY_QUOTES\)/u)
  assert.match(types, /replyQuotes\?: MessageReplyQuote\[\]/u)
  assert.match(chat, /replyQuotes,/u)
  assert.match(app, /replyQuotes: turnReplyQuotes/u)
  assert.match(rp, /replyQuotes: outgoingReplyQuotes/u)
})

test('Chat and RP both expose a familiar reply action and composer quote cards', () => {
  const chat = read('src/pages/ChatPage.tsx')
  const rp = read('src/pages/RpRoomPage.tsx')

  assert.match(chat, />\s*引用回复\s*</u)
  assert.match(rp, />\s*引用回复\s*</u)
  assert.match(chat, /ReplyQuoteStack[\s\S]{0,500}?replyQuotes/u)
  assert.match(rp, /ReplyQuoteStack[\s\S]{0,500}?replyQuotes/u)
  assert.match(chat, /setReplyQuotes\(\[\]\)/u)
  assert.match(rp, /setReplyQuotes\(\[\]\)/u)
})

test('selected quotes are current-turn explicit context and do not become a recurring context layer', () => {
  const helper = read('src/lib/messageReplyQuotes.ts')
  const app = read('src/App.tsx')
  const rp = read('src/pages/RpRoomPage.tsx')

  assert.match(helper, /CURRENT TURN EXPLICIT REPLY QUOTES/u)
  assert.match(helper, /Do not use thread\/archive\/history search merely to rediscover or verify these quoted messages/u)
  assert.match(helper, /Search or retrieval may still be used only when the new request independently needs other information/u)

  assert.match(app, /injectionOptions\?\.replyQuotes \?\? reusedUserMessage\?\.meta\?\.replyQuotes/u)
  assert.match(app, /buildReplyQuotePrompt\(turnReplyQuotes\)/u)
  assert.doesNotMatch(app, /generationConfig:[^\n]*replyQuotes/u)

  assert.match(rp, /buildReplyQuotePrompt\(latestUserLikeMessage\?\.meta\?\.replyQuotes\)/u)
  assert.doesNotMatch(rp, /room\.settings[^\n]*replyQuotes/u)
})
