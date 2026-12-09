import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('stale lazy chunks recover instead of leaving a black route', () => {
  const main = read('src/main.tsx')
  const css = read('src/App.css')
  assert.match(main, /vite:preloadError/u)
  assert.match(main, /PRELOAD_RECOVERY_WINDOW_MS/u)
  assert.match(main, /reloadWithFreshShell/u)
  assert.match(main, /veyrFreshShell/u)
  assert.match(main, /class AppErrorBoundary extends Component/u)
  assert.match(main, /app-crash-shell/u)
  assert.match(css, /\.route-loading\s*\{/u)
  assert.match(css, /\.app-crash-shell\s*\{/u)
})

test('PWA cache generation advances and executable assets prefer fresh network bytes', () => {
  const worker = read('public/sw.js')
  const registration = read('src/lib/serviceWorker.ts')
  assert.match(worker, /veyr-app-shell-v19/u)
  assert.match(worker, /veyr-runtime-v19/u)
  assert.match(worker, /forceFreshShell/u)
  assert.match(worker, /url\.searchParams\.has\('veyrFreshShell'\)/u)
  assert.match(worker, /fetch\(request, \{ cache: 'no-store' \}\)/u)
  assert.match(worker, /prefersFreshAsset/u)
  assert.match(worker, /fetch\(request, \{ cache: 'no-cache' \}\)/u)
  assert.match(worker, /refreshOpenAppClients/u)
  assert.match(worker, /self\.clients\.matchAll\(\{ type: 'window', includeUncontrolled: true \}\)/u)
  assert.match(worker, /client\.navigate\(clientUrl\.href\)/u)
  assert.match(worker, /clientUrl\.searchParams\.set\('veyrFreshShell'/u)
  assert.match(registration, /updateViaCache: 'none'/u)
})
