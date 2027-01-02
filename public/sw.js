// An offline page must boot without the module CDN or live API connections.
const build = new URL(self.location.href).searchParams.get('v');
if (!/^[0-9a-f]{12}$/.test(build)) throw new Error('Missing trainer build ID');
const prefix = '/v/' + build;
const cacheName = 'bld-offline-shell-v2-' + build;
const entry = prefix + '/dist/app.js';
const bundle = prefix + '/dist/offline-app.js';
const files = new Set([
  prefix + '/site.css',
  '/site.css',
  prefix + '/styles.css',
  prefix + '/tailwind.css',
  prefix + '/course.css',
  '/course.css',
  '/styles.css',
  '/tailwind.css',
  '/ga-init.js',
  bundle,
  '/dist/offline-app.js'
]);
const routes = new Set(['/', '/index.html', '/public/index.html', '/drill', '/stats', '/tutorials', '/settings', '/playground']);

function isAppEntry(path) {
  return path === entry || path === '/dist/app.js' || path.endsWith('/dist/app.js');
}

function cacheKey(request) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (request.mode === 'navigate' && routes.has(path)) return '/';
  if (isAppEntry(path) || path === bundle || path === '/dist/offline-app.js') return bundle;
  if (files.has(path)) return path;
  return null;
}

async function cached(cache, key) {
  return (await cache.match(key, { ignoreVary: true })) || null;
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    // One atomic batch. Never activate a partial set or cache authenticated responses.
    const assets = [...new Set(['/', bundle, ...files])].map(path =>
      new Request(new URL(path, self.location.origin), { cache: 'reload', credentials: 'omit' })
    );
    await cache.addAll(assets);
    const home = await cache.match('/');
    if (!home || !(await home.text()).includes(entry)) {
      throw new Error('Trainer build changed during installation');
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key === 'bld-offline-shell-v1' ||
      (key.startsWith('bld-offline-shell-v2-') && key !== cacheName))
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || request.method !== 'GET') return;
  const key = cacheKey(request);
  // Leave auth, API calls, analytics, other pages and unlisted assets untouched.
  if (!key) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    if (self.navigator.onLine === false) {
      return (await cached(cache, key)) || Response.error();
    }
    try {
      return await fetch(request);
    } catch {
      return (await cached(cache, key)) || Response.error();
    }
  })());
});
