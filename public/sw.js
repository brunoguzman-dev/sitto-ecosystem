const CACHE_NAME = 'sitto-ops-cache-v7';
const OFFLINE_URLS = [
  '/home',
  '/manifest.json',
  '/icons/icon-192x192.png',
  '/icons/icon-512x512.png',
  '/icons/icon-maskable-512x512.png',
  '/icons/apple-touch-icon.png',
  '/brand/sitto-logotipo-tinta.svg',
  '/brand/sitto-celda-oliva.svg',
  '/brand/sitto-celda-papel.svg',
  '/brand/sitto-celda-tinta.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(OFFLINE_URLS).catch((err) => {
        console.warn('[SW] Pre-caching parcial:', err);
      });
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;

  // Solo peticiones GET del mismo origen
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Nunca interceptar chunks de Next.js, rutas de API ni superficies autenticadas / transaccionales
  if (
    url.pathname.startsWith('/_next/') ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/acceso') ||
    url.pathname.startsWith('/admin') ||
    url.pathname.startsWith('/connect/actividad') ||
    url.pathname.startsWith('/connect/admin') ||
    url.pathname.startsWith('/crm') ||
    url.pathname.startsWith('/erp') ||
    url.pathname.startsWith('/gate') ||
    url.pathname.startsWith('/id') ||
    url.pathname.startsWith('/overview') ||
    url.pathname.startsWith('/workspaces') ||
    url.pathname.includes('webpack') ||
    url.pathname.includes('hot-update') ||
    url.pathname.endsWith('.js') ||
    url.pathname.endsWith('.css')
  ) {
    return;
  }

  // Manejo de navegación (HTML): Network first, fallback to cache
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.status === 200) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(req);
          if (cached) return cached;
          return caches.match('/home');
        })
    );
    return;
  }

  // Manejo de assets gráficos estáticos (brand, icons, svgs, pngs): Cache first, fallback to network
  if (
    url.pathname.startsWith('/brand/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname.endsWith('.svg') ||
    url.pathname.endsWith('.png')
  ) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req)
          .then((res) => {
            if (res.status === 200) {
              const clone = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
            }
            return res;
          })
          .catch(() => caches.match(req));
      })
    );
  }
});

// Purga forzada de cachés solicitada por cierre de sesión o acción destructiva
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SITTO_PURGE_CACHE') {
    event.waitUntil(
      caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
    );
  }
});

// Recepción de Web Push en segundo plano (con la app cerrada o en otra pestaña)
self.addEventListener('push', (event) => {
  let payload = {
    title: 'Sitto Workspace',
    body: 'Tenés una nueva actualización en tu equipo.',
    url: '/workspaces',
    tag: 'sitto-ws',
  };
  try {
    if (event.data) {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        payload = {
          title: parsed.title || payload.title,
          body: parsed.body || payload.body,
          url: parsed.url || payload.url,
          tag: parsed.tag || payload.tag,
        };
      }
    }
  } catch {
    try {
      const text = event.data ? event.data.text() : '';
      if (text) payload.body = text;
    } catch {
      // ignore
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/icons/icon-192x192.png',
      badge: '/icons/icon-192x192.png',
      tag: payload.tag,
      data: { url: payload.url },
    })
  );
});

// Manejo de interacción al tocar la notificación en el panel del dispositivo
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const rawUrl = event.notification.data?.url || '/workspaces';
  let targetUrl = new URL('/workspaces', self.location.origin).href;
  try {
    const parsed = new URL(rawUrl, self.location.origin);
    if (parsed.origin === self.location.origin) {
      targetUrl = parsed.href;
    }
  } catch {
    // mantener fallback seguro al mismo origen
  }

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if ('focus' in client && client.url.startsWith(self.location.origin)) {
            if ('navigate' in client && client.url !== targetUrl) {
              return client.navigate(targetUrl).then((navigated) =>
                navigated ? navigated.focus() : client.focus()
              );
            }
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
      })
  );
});

