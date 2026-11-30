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
  window.location.reload()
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
  }

  render() {
    if (!this.state.error) {
      return this.props.children
    }
    return (
      <main className="app-crash-shell" role="alert">
        <section className="app-crash-card">
          <h1>页面没有正常接上</h1>
          <p>当前内容还在。重新载入会使用最新前端文件继续打开这个页面。</p>
          <button type="button" onClick={() => window.location.reload()}>
            重新载入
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
