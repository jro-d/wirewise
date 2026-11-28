/* WireWise service worker: caches the app on install so it opens offline after one visit, and receives circuit
   files shared to the installed app. No project data is ever sent anywhere: a shared file is kept in this
   device's cache until the app opens it. */
// The deploy workflow appends the commit to this name, so every release installs a fresh worker
// and the activate handler below drops the previous release's cache.
const CACHE = 'wirewise-shell-v3';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon.svg', './icon-192.png', './icon-512.png'];
// Keep these three names in step with src/utils/sharedFile.ts
const SHARED_CACHE = 'wirewise-shared';
const SHARED_KEY = './shared-project';
const SHARED_PARAM = 'shared';
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

// The built script and style files have hashed names, so read them from the page that uses them. Without this
// the first visit caches the page but not the app, and the next offline launch is blank.
async function precache() {
  const cache = await caches.open(CACHE);
  await cache.addAll(SHELL);
  const page = await cache.match('./index.html');
  const html = page ? await page.text() : '';
  const assets = [...html.matchAll(/(?:src|href)="((?:\.\/)?assets\/[^"]+)"/g)].map((m) => m[1]);
  await cache.addAll(assets);
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== SHARED_CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

/** A file from the share sheet: store it, then open the app, which picks it up. */
async function receiveShare(request) {
  try {
    const file = (await request.formData()).get('file');
    if (file && typeof file.text === 'function') {
      const cache = await caches.open(SHARED_CACHE);
      await cache.put(SHARED_KEY, new Response(await file.text(), { headers: { 'x-file-name': encodeURIComponent(file.name || '') } }));
    }
  } catch (e) {
    // The app reports that nothing arrived
  }
  return Response.redirect(`./?${SHARED_PARAM}=1`, 303);
}

/** Answer from the cache, fetching and keeping the file the first time */
function cacheFirst(request) {
  return caches.match(request).then((hit) => hit || fetch(request).then((res) => {
    if (res.ok || res.type === 'opaque') {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(request, copy));
    }
    return res;
  }));
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method === 'POST' && url.origin === self.location.origin && url.pathname.endsWith('/share-target')) {
    event.respondWith(receiveShare(req));
    return;
  }
  if (req.method !== 'GET') return;
  // Fonts are the only files from elsewhere: keep them so the offline app looks the same
  if (FONT_HOSTS.includes(url.hostname)) {
    event.respondWith(cacheFirst(req));
    return;
  }
  if (url.origin !== self.location.origin) return;
  // Pages: try the network first so a new version is picked up, fall back to the cached shell offline
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put('./index.html', copy));
        }
        return res;
      }).catch(() => caches.match('./index.html').then((r) => r || caches.match('./')))
    );
    return;
  }
  // Hashed build files (assets/) never change under the same name: cache first.
  if (url.pathname.includes('/assets/')) {
    event.respondWith(cacheFirst(req));
    return;
  }
  // Files that keep their name between releases (icons, manifest): answer from the cache for speed,
  // but always refresh it from the network so a new logo or manifest shows up on the next visit.
  event.respondWith(
    caches.match(req).then((hit) => {
      const update = fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      });
      if (hit) {
        update.catch(() => {}); // offline: keep serving the cached copy
        return hit;
      }
      return update;
    })
  );
});
