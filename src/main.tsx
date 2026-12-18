import { Component, StrictMode, type ErrorInfo, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import './index.css'
import './styles/ui.css'
import App from './App.tsx'
import MingxuBridgeStandalone from './MingxuBridgeStandalone'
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
type AppErrorBoundaryState = { error: Error | null }

class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Veyr frontend render failed:', error, info)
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
    return (
      <main className="app-crash-shell" role="alert">
        <section className="app-crash-card">
          <h1>页面运行时出了问题</h1>
          <p>当前内容仍保留。先重新载入一次最新前端；如果问题仍在，这次错误记录会保留供排查。</p>
          <button type="button" onClick={reloadWithFreshShell}>
            重新载入最新前端
          </button>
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

const hashRoute = window.location.hash.replace(/^#/, '')
const mingxuStandalone = /^\/mingxu-bridge(?:\?|$)/u.test(hashRoute)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      {mingxuStandalone ? (
        <MingxuBridgeStandalone />
      ) : (
        <HashRouter>
          <App />
        </HashRouter>
      )}
    </AppErrorBoundary>
  </StrictMode>,
)

initializeAppServiceWorker()
