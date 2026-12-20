import { Component, StrictMode, type ErrorInfo, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import './index.css'
import './styles/ui.css'
import App from './App.tsx'
import './styles/veyrSkin.css'
import { initializeAppServiceWorker } from './lib/serviceWorker'

const PRELOAD_RECOVERY_KEY = 'veyr.preload-recovery-at.v1'
const PRELOAD_RECOVERY_WINDOW_MS = 15_000
const FRESH_SHELL_QUERY_PARAM = 'veyrFreshShell'
const LAST_RENDER_ERROR_KEY = 'veyr.last-render-error.v1'

const reloadWithFreshShell = () => {
  const url = new URL(window.location.href)
  url.searchParams.set(FRESH_SHELL_QUERY_PARAM, String(Date.now()))
  void (async () => {
    try {
      if ('caches' in window) {
        const cacheNames = await caches.keys()
        await Promise.all(
          cacheNames
            .filter((name) => name.startsWith('veyr-app-shell-') || name.startsWith('veyr-runtime-'))
            .map((name) => caches.delete(name)),
        )
      }
      if ('serviceWorker' in navigator) {
        const registrations = await navigator.serviceWorker.getRegistrations()
        await Promise.all(registrations.map((registration) => registration.update().catch(() => undefined)))
      }
    } catch (error) {
      console.warn('清理旧前端缓存失败，仍继续强制刷新', error)
    }
    window.location.replace(url.toString())
  })()
}

const clearFreshShellQueryParam = () => {
  const url = new URL(window.location.href)
  if (!url.searchParams.has(FRESH_SHELL_QUERY_PARAM)) return
  url.searchParams.delete(FRESH_SHELL_QUERY_PARAM)
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
}

clearFreshShellQueryParam()

const FRONTEND_VERSION_CHECK_QUERY_PARAM = 'veyrVersionCheck'
const FRONTEND_VERSION_CHECK_MIN_INTERVAL_MS = 5_000
let frontendVersionCheckInFlight = false
let lastFrontendVersionCheckAt = 0

const normalizeFrontendAssetPath = (value: string) => {
  try {
    return new URL(value, window.location.origin).pathname
  } catch {
    return value
  }
}

const currentFrontendAssetFingerprint = () =>
  Array.from(document.querySelectorAll<HTMLScriptElement | HTMLLinkElement>(
    'script[src], link[rel="stylesheet"][href]',
  ))
    .map((element) => element instanceof HTMLScriptElement ? element.src : element.href)
    .map(normalizeFrontendAssetPath)
    .filter((path) => path.includes('/assets/') && /\.(?:js|css)$/u.test(path))
    .sort()
    .join('|')

const frontendAssetFingerprintFromHtml = (html: string) =>
  Array.from(html.matchAll(/(?:src|href)=["']([^"']+\.(?:js|css))["']/gu))
    .map((match) => normalizeFrontendAssetPath(match[1]))
    .filter((path) => path.includes('/assets/'))
    .sort()
    .join('|')

const shouldAutoCheckFrontendVersion = () =>
  window.matchMedia('(max-width: 900px)').matches

const checkForNewFrontendAfterRouteChange = async () => {
  if (!shouldAutoCheckFrontendVersion()) return

  const now = Date.now()
  if (
    frontendVersionCheckInFlight ||
    now - lastFrontendVersionCheckAt < FRONTEND_VERSION_CHECK_MIN_INTERVAL_MS
  ) {
    return
  }

  const currentFingerprint = currentFrontendAssetFingerprint()
  if (!currentFingerprint) return

  frontendVersionCheckInFlight = true
  lastFrontendVersionCheckAt = now
  try {
    const shellUrl = new URL(import.meta.env.BASE_URL || '/', window.location.origin)
    shellUrl.searchParams.set(FRONTEND_VERSION_CHECK_QUERY_PARAM, String(now))
    const response = await fetch(shellUrl, { cache: 'no-store' })
    if (!response.ok) return

    const latestFingerprint = frontendAssetFingerprintFromHtml(await response.text())
    if (latestFingerprint && latestFingerprint !== currentFingerprint) {
      reloadWithFreshShell()
    }
  } catch (error) {
    console.debug('检查前端版本失败，继续使用当前页面', error)
  } finally {
    frontendVersionCheckInFlight = false
  }
}

// HashRouter changes routes without reloading index.html. On the phone this can leave
// an already-open tab on an older bundle after a successful deployment. Revalidate only
// on small-screen route changes: no polling, no background loop, no desktop checks, and
// no surprise reload while the user is sitting in the same editor route.
window.addEventListener('hashchange', () => {
  void checkForNewFrontendAfterRouteChange()
})

const readPreloadRecoveryAt = () => {
  try {
    const value = Number(window.sessionStorage.getItem(PRELOAD_RECOVERY_KEY) ?? '0')
    return Number.isFinite(value) ? value : 0
  } catch {
    return 0
  }
}

const recoverFromStalePreload = (event?: Event) => {
  const now = Date.now()
  const lastRecoveryAt = readPreloadRecoveryAt()
  if (now - lastRecoveryAt < PRELOAD_RECOVERY_WINDOW_MS) {
    return false
  }
  try {
    window.sessionStorage.setItem(PRELOAD_RECOVERY_KEY, String(now))
  } catch {
    // Reload is still safe even when sessionStorage is unavailable.
  }
  event?.preventDefault()
  reloadWithFreshShell()
  return true
}

window.addEventListener('vite:preloadError', (event) => {
  recoverFromStalePreload(event)
})

window.setTimeout(() => {
  const recoveredAt = readPreloadRecoveryAt()
  if (recoveredAt && Date.now() - recoveredAt >= PRELOAD_RECOVERY_WINDOW_MS) {
    try {
      window.sessionStorage.removeItem(PRELOAD_RECOVERY_KEY)
    } catch {
      // Ignore storage cleanup failures.
    }
  }
}, PRELOAD_RECOVERY_WINDOW_MS)

type AppErrorBoundaryProps = { children: ReactNode }
type AppErrorBoundaryState = {
  error: Error | null
  componentStack: string | null
}

class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { error: null, componentStack: null }

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return { error, componentStack: null }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Veyr frontend render failed:', error, info)
    this.setState({ componentStack: info.componentStack ?? null })
    try {
      window.sessionStorage.setItem(LAST_RENDER_ERROR_KEY, JSON.stringify({
        message: error.message,
        stack: error.stack ?? null,
        componentStack: info.componentStack ?? null,
        at: Date.now(),
      }))
    } catch {
      // Diagnostic persistence must never make the crash screen worse.
    }
  }

  render() {
    if (!this.state.error) {
      return this.props.children
    }

    const diagnosticText = JSON.stringify({
      message: this.state.error.message,
      stack: this.state.error.stack ?? null,
      componentStack: this.state.componentStack,
    }, null, 2)

    return (
      <main className="app-crash-shell" role="alert">
        <section className="app-crash-card">
          <h1>页面运行时出了问题</h1>
          <p>当前内容仍保留。错误记录可以直接在这里展开查看，不需要开发者工具。</p>
          <button type="button" onClick={reloadWithFreshShell}>
            重新载入最新前端
          </button>
          <details className="app-crash-details">
            <summary>查看错误记录</summary>
            <pre>{diagnosticText}</pre>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(diagnosticText)
              }}
            >
              复制错误记录
            </button>
          </details>
        </section>
      </main>
    )
  }
}

const noFxEnabled =
  new URLSearchParams(window.location.search).get('noFx') === '1' ||
  import.meta.env.VITE_NO_FX === '1'

if (noFxEnabled) {
  document.documentElement.classList.add('no-fx')
}

const normalizeLegacyMingxuUrlToFullApp = () => {
  const url = new URL(window.location.href)
  const pathnameRoute = url.pathname.replace(/\/+$/u, '') || '/'
  if (pathnameRoute !== '/mingxu-bridge') {
    return
  }

  // Old Mingxu bridge links exposed an internal read-only key in the URL.
  // Normal use is authenticated full Veyr, so discard bridge-only query data
  // and return to the canonical full-app root.
  url.pathname = '/'
  url.search = ''
  url.hash = '#/'
  window.history.replaceState(window.history.state, '', url.toString())
}

normalizeLegacyMingxuUrlToFullApp()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <HashRouter>
        <App />
      </HashRouter>
    </AppErrorBoundary>
  </StrictMode>,
)

initializeAppServiceWorker()
