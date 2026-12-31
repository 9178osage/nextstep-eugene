// Classic worker: the version is supplied by the app that registers it.
const script = new URL(self.location.href);
const VERSION = script.searchParams.get('v') || 'dev';
const PAGE_CACHE = 'nse-pages-' + VERSION;
const STATIC_CACHE = 'nse-static-' + VERSION;
const SHELL_ROUTES = ['/', '/plan', '/info'];
const SHELL_ASSETS = [
  '/manifest.json', '/icons/icon-192.svg', '/icons/icon-512.svg',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
];
const NAV_TIMEOUT_MS = 4000;

function routeKeyFor(url) {
  return new URL(url, script.origin).pathname.replace(/\/+$/, '') || '/';
}

function classifyRequest(request) {
  if (request.method !== 'GET') return 'bypass';
  const url = new URL(request.url);
  if (url.origin !== script.origin || /^\/(admin|api)(\/|$)/.test(url.pathname)) return 'bypass';
  if (request.mode === 'navigate') return 'navigate';
  // Never mix App Router flight data with full-page HTML.
  if (url.searchParams.has('_rsc') || request.headers?.get('RSC')) return 'bypass';
  if (url.pathname.startsWith('/_next/static/')) return 'static';
  if (SHELL_ASSETS.includes(url.pathname)) return 'shell-asset';
  return 'bypass';
}

function staticPath(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value, script.origin);
    if (url.origin !== script.origin || !url.pathname.startsWith('/_next/static/')) return null;
    if (url.pathname.endsWith('.map')) return null;
    return url.pathname + url.search;
  } catch {
    return null;
  }
}

function extractStaticUrls(html) {
  // Flight strings can omit /_next/ and use escaped quotes, slashes and ampersands.
  const text = html.replace(/\\\//g, '/').replace(/&amp;|\\u0026/g, '&');
  const pattern = /(?:^|[\s"'=(,])((?:(?:(?:https?:)?\/\/[^/"'\s]+)?\/_next\/static\/|static\/(?:chunks|css|media)\/)[^"'\s<>\\]+)/g;
  const paths = new Set();
  for (const [, raw] of text.matchAll(pattern)) {
    const path = staticPath(raw.startsWith('static/') ? '/_next/' + raw : raw);
    if (path) paths.add(path);
  }
  return [...paths];
}

// Use the same asset list for installation, checking and incremental repair. The worker
// controlling this page may belong to an older build than the one currently on the server.
async function syncShell(mode) {
  const assets = new Set(SHELL_ASSETS);
  const updates = [];
  const pages = await Promise.all(SHELL_ROUTES.map(async (route) => {
    let response = mode !== 'install' &&
      await caches.match(route, { cacheName: PAGE_CACHE, ignoreVary: true });
    if (!response?.ok) {
      if (mode === 'check') return false;
      response = await fetch(route, { cache: 'reload', redirect: 'error' });
      if (!response.ok) throw new Error('Could not save a page for offline use.');
      updates.push({ route, response: response.clone() });
    }
    const html = await response.text();
    for (const url of extractStaticUrls(html)) assets.add(url);
    return true;
  }));
  if (pages.includes(false)) return false;
  if (mode !== 'install') {
    await Promise.all([...assets].map(async (path) => {
      const saved = await caches.match(path, { cacheName: STATIC_CACHE, ignoreVary: true });
      if (saved?.ok) assets.delete(path);
    }));
  }
  if (mode === 'check') return assets.size === 0;
  if (assets.size) {
    const files = await caches.open(STATIC_CACHE);
    await files.addAll([...assets].map((path) =>
      new Request(new URL(path, script.origin), { cache: 'reload', redirect: 'error' })));
  }
  if (updates.length) {
    const cache = await caches.open(PAGE_CACHE);
    await Promise.all(updates.map(({ route, response }) => cache.put(route, response)));
  }
  return true;
}

self.addEventListener('install', (event) => {
  event.waitUntil(syncShell('install').then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    const obsolete = names.filter((name) =>
      name.startsWith('nse-') && name !== PAGE_CACHE && name !== STATIC_CACHE);
    await Promise.all(obsolete.map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

let restoring;
const pendingSaves = new Set();
function restoreShell() {
  restoring ??= syncShell('repair').finally(() => { restoring = null; });
  return restoring;
}

// Clearing app data leaves the worker registered. A successful navigation can rebuild
// the shell from scratch. A status check alone should never recreate cleared caches.
async function saveNavigation(route, response) {
  const cache = await caches.open(PAGE_CACHE);
  await cache.put(route, response);
  await restoreShell();
}

async function checkOffline(port, online) {
  try {
    // A new page can ask before its navigation has even opened the page cache.
    // Wait only for writes already underway, never for a slow network navigation.
    if (pendingSaves.size) await Promise.allSettled(pendingSaves);
    const ready = await syncShell('check');
    port.postMessage(ready);
    if (!ready && online && (await caches.has(PAGE_CACHE) || await caches.has(STATIC_CACHE))) {
      port.postMessage(await restoreShell());
    }
  } catch {
    // Storage can be blocked or a network repair may have failed.
    port.postMessage(false);
  } finally {
    port.close();
  }
}

function offlinePage() {
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>NextStep Eugene</title><style>body{font:21px system-ui;margin:1rem}' +
    'a{display:block;padding:1rem 0}:focus-visible{outline:3px solid}</style></head>' +
    '<body><main><h1>You\'re offline.</h1><p>Connect to the internet and try again.</p>' +
    '<a href="tel:911">911 Emergency</a><a href="tel:988">988 Crisis line</a>' +
    '<a href="tel:211">211 Local help</a></main></body></html>';
  return new Response(html, {
    status: 503,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Referrer-Policy': 'no-referrer' },
  });
}

async function navigationResponse(route, network) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), NAV_TIMEOUT_MS);
  });
  const response = await Promise.race([network, timeout]).finally(() => clearTimeout(timer));
  if (response && response.status < 500) return response;
  const lookup = (path) => caches.match(path, { cacheName: PAGE_CACHE, ignoreVary: true }).catch(() => null);
  return await lookup(route) || (route !== '/' && await lookup('/')) || response || offlinePage();
}

function navigate(event) {
  const route = routeKeyFor(event.request.url);
  const network = fetch(event.request).catch(() => null);
  // Register the background write synchronously. A slow network can still update the next visit
  // after this visit has used the 4-second fallback.
  event.waitUntil(network.then((response) => {
    if (response?.ok && !response.redirected && SHELL_ROUTES.includes(route)) {
      const saving = saveNavigation(route, response.clone());
      pendingSaves.add(saving);
      return saving.finally(() => pendingSaves.delete(saving));
    }
  }).catch(() => {}));
  event.respondWith(navigationResponse(route, network));
}

async function cachedAsset(request) {
  const cached = await caches.match(request, { cacheName: STATIC_CACHE, ignoreVary: true })
    .catch(() => null);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok && !response.redirected) {
    try {
      const cache = await caches.open(STATIC_CACHE);
      await cache.put(request, response.clone());
    } catch {
      // A quota failure must not block an otherwise usable network response.
    }
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const kind = classifyRequest(event.request);
  if (kind === 'navigate') navigate(event);
  else if (kind !== 'bypass') event.respondWith(cachedAsset(event.request));
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'CHECK_OFFLINE' && event.ports[0]) {
    event.waitUntil(checkOffline(event.ports[0], event.data.online === true));
    return;
  }
  if (event.data?.type !== 'CACHE_URLS' || !Array.isArray(event.data.urls)) return;
  const paths = new Set(event.data.urls.map(staticPath).filter(Boolean));
  event.waitUntil(Promise.allSettled([...paths].map((path) => cachedAsset(path))));
});

if (typeof module !== 'undefined') module.exports = { extractStaticUrls, classifyRequest, routeKeyFor };
