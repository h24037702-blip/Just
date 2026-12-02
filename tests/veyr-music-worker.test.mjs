import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(path, 'utf8')

test('local music worker is syntactically valid and matches the existing Supabase music queues', () => {
  execFileSync('python3', ['-m', 'py_compile', 'scripts/veyr-music-worker/worker.py'], { stdio: 'pipe' })

  const worker = read('scripts/veyr-music-worker/worker.py')
  const env = read('scripts/veyr-music-worker/worker.env.example')
  const gitignore = read('.gitignore')

  assert.match(worker, /music_search_requests/u)
  assert.match(worker, /music_tracks/u)
  assert.match(worker, /music_song_picks/u)
  assert.match(worker, /VEYR_NCM_SEARCH_COMMAND/u)
  assert.match(worker, /VEYR_NCM_TRACK_COMMAND/u)
  assert.match(worker, /VEYR_NCM_SYNC_COMMAND/u)
  assert.match(env, /SUPABASE_SERVICE_ROLE_KEY=/u)
  assert.match(gitignore, /scripts\/veyr-music-worker\/worker\.env/u)
})

test('music worker keeps the unpublished Netease CLI behind an adapter contract', () => {
  const worker = read('scripts/veyr-music-worker/worker.py')
  const manual = read('docs/VEYR_MEDIA_COMPANION.md')

  assert.match(worker, /run_adapter/u)
  assert.doesNotMatch(worker, /cookie=.*music\.163/u)
  assert.match(manual, /这一项现在\*\*故意留空\*\*/u)
  assert.match(manual, /不需要 24 小时挂机/u)
})
