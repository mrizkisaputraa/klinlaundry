const CACHE_NAME = 'klinlaundry-shell-v24';
const SHELL_FILES = [
  './',
  './index.html',
  './reset-password.html',
  './manifest.webmanifest',
  './css/style.css',
  './js/app.js',
  './js/store.js',
  './js/supabase.js',
  './js/supabase-config.js',
  './js/login.js',
  './js/customer.js',
  './js/cashier.js',
  './js/owner.js',
  './js/order-forecast.js',
  './js/order-rules.js',
  './js/reset-password.js',
  './assets/logo.jpg',
  './assets/banner.jpg',
];

const scopeUrl = new URL(self.registration.scope);
const shellPaths = new Set(SHELL_FILES.map(path => new URL(path, scopeUrl).pathname));

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(SHELL_FILES.map(path => new URL(path, scopeUrl).href));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys();
    await Promise.all(cacheNames
      .filter(name => name.startsWith('klinlaundry-shell-') && name !== CACHE_NAME)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const requestUrl = new URL(request.url);
  if (requestUrl.origin !== scopeUrl.origin) return;

  // Never put one-time OAuth callback codes or tokens into Cache Storage.
  if (['code', 'error', 'error_description', 'access_token', 'refresh_token'].some(parameter => requestUrl.searchParams.has(parameter))) return;

  const isShellAsset = shellPaths.has(requestUrl.pathname);
  const isKnownPage = request.mode === 'navigate' && [
    new URL('./', scopeUrl).pathname,
    new URL('./index.html', scopeUrl).pathname,
    new URL('./reset-password.html', scopeUrl).pathname,
  ].includes(requestUrl.pathname);
  if (!isShellAsset && !isKnownPage) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone());
      return response;
    } catch {
      const cached = await cache.match(request, { ignoreSearch: true });
      if (cached) return cached;

      if (isKnownPage && requestUrl.pathname !== new URL('./reset-password.html', scopeUrl).pathname) {
        const appShell = await cache.match(new URL('./index.html', scopeUrl).href);
        if (appShell) return appShell;
      }

      return new Response('KlinLaundry tidak dapat terhubung. Sambungkan internet lalu coba lagi.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }
  })());
});
