const APP_SHELL_CACHE = 'veyr-app-shell-v10'
const RUNTIME_CACHE = 'veyr-runtime-v10'
const LETTERS_HASH = '#/letters'
const DEFAULT_NOTIFICATION_TITLE = 'Veyr'
const DEFAULT_NOTIFICATION_BODY = '你收到了一条新的提醒。'
const DEFAULT_NOTIFICATION_ICON = './icons/pwa-192.png'
const DEFAULT_NOTIFICATION_TAG = 'auto-letter'

const APP_SHELL_URLS = ['./', './index.html', './manifest.webmanifest']

let lowDataMode = true

self.addEventListener('message', (event) => {
  const payload = event.data
  if (payload?.type === 'VEYR_DATA_SAVER_MODE' && typeof payload.enabled === 'boolean') {
    lowDataMode = payload.enabled
  }
})

const resolveAppUrl = (hash = '') => {
  const scope = new URL(self.registration.scope)
  scope.hash = hash
  return scope.href
}

const resolveLettersUrl = () => resolveAppUrl(LETTERS_HASH)

// Push payloads carry a structured navigation contract shared with the
// future native app: `screen` + `params` is authoritative, `url` is the
// web-only fallback. Screens map to hash routes here; the native app maps
// the same names to its own navigator.
const SCREEN_ROUTES = {
  letters: '#/letters',
}

const resolveScreenUrl = (payload = {}) => {
  if (typeof payload.screen === 'string' && SCREEN_ROUTES[payload.screen]) {
    return resolveAppUrl(SCREEN_ROUTES[payload.screen])
  }

  if (typeof payload.url === 'string' && payload.url.trim().length > 0) {
    const rawUrl = payload.url.trim()
    return rawUrl.startsWith('#') ? resolveAppUrl(rawUrl) : new URL(rawUrl, self.registration.scope).href
  }

  return resolveLettersUrl()
}

const parsePushPayload = (event) => {
  if (!event.data) {
    return {}
  }

  try {
    return event.data.json()
  } catch (error) {
    return {
      body: event.data.text(),
    }
  }
}

const buildNotificationOptions = (payload = {}) => {
  return {
    body: payload.body || DEFAULT_NOTIFICATION_BODY,
    icon: payload.icon || DEFAULT_NOTIFICATION_ICON,
    badge: payload.badge || DEFAULT_NOTIFICATION_ICON,
    image: typeof payload.image === 'string' ? payload.image : undefined,
    tag: payload.tag || DEFAULT_NOTIFICATION_TAG,
    renotify: Boolean(payload.renotify),
    requireInteraction: Boolean(payload.requireInteraction),
    data: {
      url: resolveScreenUrl(payload),
      screen: typeof payload.screen === 'string' ? payload.screen : undefined,
      params: payload.params && typeof payload.params === 'object' ? payload.params : undefined,
    },
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(APP_SHELL_CACHE)
      .then((cache) => cache.addAll(APP_SHELL_URLS))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => ![APP_SHELL_CACHE, RUNTIME_CACHE].includes(key))
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request

  if (request.method !== 'GET') {
    return
  }

  const url = new URL(request.url)

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request, { cache: 'no-store' }).catch(async () => {
        const cache = await caches.open(APP_SHELL_CACHE)
        return cache.match('./')
      }),
    )
    return
  }

  if (url.origin !== self.location.origin) {
    return
  }

  const isStaticAsset = ['style', 'script', 'worker', 'font', 'image'].includes(request.destination)

  if (!isStaticAsset) {
    return
  }

  const prefersFreshAsset = ['style', 'script', 'worker'].includes(request.destination)

  event.respondWith(
    caches.open(RUNTIME_CACHE).then(async (cache) => {
      const cached = await cache.match(request)

      // Mobile-data mode is cache-first for same-origin static resources.
      // Navigation above stays network-first, so deployments can still publish
      // a fresh HTML asset manifest without revalidating unchanged chunks.
      if (lowDataMode && cached) {
        return cached
      }

      if (!lowDataMode && prefersFreshAsset) {
        try {
          const response = await fetch(request, { cache: 'no-cache' })
          if (response.ok) {
            await cache.put(request, response.clone())
          }
          return response
        } catch {
          return cached ?? Response.error()
        }
      }

      // Avoid starting a network request when a cached font/image already exists.
      if (cached) {
        return cached
      }

      try {
        const response = await fetch(request)
        if (response.ok) {
          await cache.put(request, response.clone())
        }
        return response
      } catch {
        return Response.error()
      }
    }),
  )
})

self.addEventListener('push', (event) => {
  const payload = parsePushPayload(event)
  const title = payload.title || DEFAULT_NOTIFICATION_TITLE
  const options = buildNotificationOptions(payload)

  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()

  const targetUrl = event.notification.data?.url || resolveLettersUrl()

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      const targetPathname = new URL(targetUrl, self.location.origin).pathname
      const matchingClient = clients.find((client) => {
        if (!('focus' in client)) {
          return false
        }

        try {
          return new URL(client.url).pathname === targetPathname
        } catch (error) {
          return false
        }
      }) ?? clients.find((client) => 'focus' in client)

      if (matchingClient) {
        return matchingClient.focus().then(() => {
          if ('navigate' in matchingClient) {
            return matchingClient.navigate(targetUrl)
          }
          return undefined
        })
      }

      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl)
      }

      return undefined
    }),
  )
})
