const DATA_SAVER_STORAGE_KEY = 'veyr-low-data-mode-v1'
export const DATA_SAVER_CHANGE_EVENT = 'veyr:data-saver-change'

type NavigatorWithConnection = Navigator & {
  connection?: { saveData?: boolean }
}

export const getDataSaverEnabled = (): boolean => {
  if (typeof window === 'undefined') return true
  const stored = window.localStorage.getItem(DATA_SAVER_STORAGE_KEY)
  if (stored === '0') return false
  if (stored === '1') return true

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
  window.localStorage.setItem(DATA_SAVER_STORAGE_KEY, enabled ? '1' : '0')
  syncDataSaverToServiceWorker()
  window.dispatchEvent(new CustomEvent(DATA_SAVER_CHANGE_EVENT, { detail: { enabled } }))
}


export const requestAppUpdateCheck = async (): Promise<boolean> => {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return false
  const registration = await navigator.serviceWorker.ready
  const worker = navigator.serviceWorker.controller ?? registration.active
  if (!worker) return false

  await new Promise<void>((resolve) => {
    const channel = new MessageChannel()
    const timeout = window.setTimeout(resolve, 1500)
    channel.port1.onmessage = () => {
      window.clearTimeout(timeout)
      resolve()
    }
    worker.postMessage({ type: 'VEYR_CHECK_APP_UPDATE' }, [channel.port2])
  })

  window.location.reload()
  return true
}
