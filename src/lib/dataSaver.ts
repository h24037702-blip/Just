const DATA_SAVER_STORAGE_KEY = 'veyr-low-data-mode-v1'
export const DATA_SAVER_CHANGE_EVENT = 'veyr:data-saver-change'

type NavigatorWithConnection = Navigator & {
  connection?: { saveData?: boolean }
}

export const getDataSaverEnabled = (): boolean => {
  if (typeof window === 'undefined') return true
  try {
    const stored = window.localStorage.getItem(DATA_SAVER_STORAGE_KEY)
    if (stored === '0') return false
    if (stored === '1') return true
  } catch {
    // Storage may be unavailable in privacy-restricted Android WebViews.
  }

  if ((navigator as NavigatorWithConnection).connection?.saveData === true) {
    return true
  }

  // Veyr is commonly used over mobile data, so fresh installs default on.
  return true
}

const sendMode = (target: ServiceWorker | null | undefined, enabled: boolean) => {
  target?.postMessage({ type: 'VEYR_DATA_SAVER_MODE', enabled })
}

export const syncDataSaverToServiceWorker = (
  registration?: ServiceWorkerRegistration | null,
): void => {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return
  const enabled = getDataSaverEnabled()

  sendMode(navigator.serviceWorker.controller, enabled)
  sendMode(registration?.active, enabled)
  sendMode(registration?.waiting, enabled)
  sendMode(registration?.installing, enabled)

  void navigator.serviceWorker.ready
    .then((readyRegistration) => sendMode(readyRegistration.active, enabled))
    .catch(() => undefined)
}

export const setDataSaverEnabled = (enabled: boolean): void => {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(DATA_SAVER_STORAGE_KEY, enabled ? '1' : '0')
  } catch (error) {
    console.warn('保存低流量模式失败；当前页面仍按本次选择同步到 Service Worker', error)
  }
  syncDataSaverToServiceWorker()
  window.dispatchEvent(new CustomEvent(DATA_SAVER_CHANGE_EVENT, { detail: { enabled } }))
}


const clearFrontendCaches = async (): Promise<void> => {
  if (!('caches' in window)) return
  const names = await caches.keys()
  await Promise.all(
    names
      .filter((name) => name.startsWith('veyr-app-shell-') || name.startsWith('veyr-runtime-'))
      .map((name) => caches.delete(name)),
  )
}

const waitForInstallingWorker = async (
  registration: ServiceWorkerRegistration,
): Promise<ServiceWorker | null> => {
  const installing = registration.installing
  if (!installing) return registration.waiting ?? registration.active ?? null
  if (installing.state === 'installed' || installing.state === 'activated') return installing
  return await new Promise<ServiceWorker | null>((resolve) => {
    const timeout = window.setTimeout(() => resolve(registration.waiting ?? registration.active ?? null), 2500)
    installing.addEventListener('statechange', () => {
      if (installing.state !== 'installed' && installing.state !== 'activated') return
      window.clearTimeout(timeout)
      resolve(installing)
    })
  })
}

export const requestAppUpdateCheck = async (): Promise<boolean> => {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return false
  const registration = await navigator.serviceWorker.ready

  // Ask the browser for the latest sw.js now instead of waiting for its periodic
  // update check. This matters for installed PWAs that stay open for long periods.
  await registration.update().catch((error) => {
    console.warn('检查最新 Service Worker 失败，继续清理前端缓存', error)
  })

  const worker = await waitForInstallingWorker(registration)
    ?? navigator.serviceWorker.controller
    ?? registration.active
  if (worker) {
    await new Promise<void>((resolve) => {
      const channel = new MessageChannel()
      const timeout = window.setTimeout(resolve, 1500)
      channel.port1.onmessage = () => {
        window.clearTimeout(timeout)
        resolve()
      }
      worker.postMessage({ type: 'VEYR_CHECK_APP_UPDATE' }, [channel.port2])
    })
  }

  // Do this in the page too. It makes the update button repair stale lazy chunks
  // even when the currently controlling worker is an older version that only
  // understands the legacy update-check message.
  await clearFrontendCaches().catch((error) => {
    console.warn('清理旧 Veyr 前端缓存失败，仍继续强制刷新', error)
  })

  const url = new URL(window.location.href)
  url.searchParams.set('veyrFreshShell', String(Date.now()))
  window.location.replace(url.toString())
  return true
}
