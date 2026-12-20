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
  assert.match(main, /查看错误记录/u)
  assert.match(main, /复制错误记录/u)
  assert.match(main, /componentStack/u)
  assert.match(main, /FRONTEND_VERSION_CHECK_QUERY_PARAM/u)
  assert.match(main, /currentFrontendAssetFingerprint/u)
  assert.match(main, /frontendAssetFingerprintFromHtml/u)
  assert.match(main, /fetch\(shellUrl, \{ cache: 'no-store' \}\)/u)
  assert.match(main, /window\.addEventListener\('hashchange'/u)
  assert.doesNotMatch(main, /setInterval\([^)]*checkForNewFrontendAfterRouteChange/u)
  assert.match(css, /\.app-crash-details\s*\{/u)
  assert.match(css, /\.route-loading\s*\{/u)
  assert.match(css, /\.app-crash-shell\s*\{/u)
})

test('PWA cache generation advances and executable assets prefer fresh network bytes', () => {
  const worker = read('public/sw.js')
  const registration = read('src/lib/serviceWorker.ts')
  assert.match(worker, /veyr-app-shell-v23/u)
  assert.match(worker, /veyr-runtime-v23/u)
  assert.match(worker, /forceFreshShell/u)
  assert.match(worker, /url\.searchParams\.has\('veyrFreshShell'\)/u)
  assert.match(worker, /fetch\(request, \{ cache: 'no-store' \}\)/u)
  assert.match(worker, /prefersFreshAsset/u)
  assert.match(worker, /fetch\(request, \{ cache: 'no-cache' \}\)/u)
  assert.doesNotMatch(worker, /refreshOpenAppClients/u)
  assert.doesNotMatch(worker, /client\.navigate\(clientUrl\.href\)/u)
  assert.match(worker, /self\.clients\.claim\(\)/u)
  assert.match(registration, /updateViaCache: 'none'/u)
})
