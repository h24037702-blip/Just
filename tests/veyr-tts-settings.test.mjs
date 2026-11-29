import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(path, 'utf8')

test('TTS settings store voice metadata and model choice without API keys', () => {
  const sql = read('supabase/migrations/20261129180000_veyr_tts_settings.sql')
  const storage = read('src/storage/ttsSettings.ts')
  assert.match(sql, /mxxVX9LuDFex3uRhDTkw/u)
  assert.match(sql, /eleven_flash_v2_5/u)
  assert.match(sql, /saved_voices jsonb/u)
  assert.match(sql, /Vellum Hush/u)
  assert.match(sql, /auth\.uid\(\) = user_id/u)
  assert.doesNotMatch(sql, /api_key/u)
  assert.doesNotMatch(storage, /ELEVENLABS_API_KEY/u)
})

test('TTS edge keeps the API key server-only and validates client preferences', () => {
  const edge = read('supabase/functions/tts-generate/index.ts')
  assert.match(edge, /Deno\.env\.get\("ELEVENLABS_API_KEY"\)/u)
  assert.match(edge, /allowedModels/u)
  assert.match(edge, /\^\[A-Za-z0-9_-\]\{10,80\}\$/u)
  assert.match(edge, /redirect: 'error'/u)
  assert.match(edge, /model_id: modelId/u)
})

test('Settings and playback expose manual voice/model control with per-message on-demand TTS', () => {
  const panel = read('src/components/TtsSettingsPanel.tsx')
  const hook = read('src/hooks/useTtsPlayback.ts')
  const chat = read('src/pages/ChatPage.tsx')
  assert.match(panel, /Vellum Hush/u)
  assert.match(panel, /已保存声音/u)
  assert.match(panel, /保存到声音列表/u)
  assert.match(panel, /从列表移除/u)
  assert.match(read('src/storage/ttsSettings.ts'), /savedVoices/u)
  assert.match(panel, /默认保持手动朗读/u)
  assert.match(hook, /voice_id: settings\.voiceId/u)
  assert.match(hook, /model_id: settings\.modelId/u)
  assert.match(hook, /errorBody\?\.error/u)
  assert.match(hook, /ttsCacheRef\.current\.clear\(\)/u)
  assert.match(chat, /朗读本条/u)
  assert.doesNotMatch(chat, /message-tts-estimate/u)
  assert.doesNotMatch(chat, /estimateTtsCredits/u)
})
