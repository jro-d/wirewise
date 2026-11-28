/**
 * A circuit file shared to the installed web app (Android's share sheet). The service worker (public/sw.js)
 * receives the upload, keeps it in a cache and reopens the app with ?shared=1; the app takes it from there.
 * The file never leaves the device. Keep the three names in step with sw.js.
 */
export const SHARED_CACHE = 'wirewise-shared';
export const SHARED_KEY = './shared-project';
export const SHARED_PARAM = 'shared';

export const isSharedLaunch = (search: string = typeof window === 'undefined' ? '' : window.location.search) =>
  new URLSearchParams(search).has(SHARED_PARAM);

let pending: Promise<{ name: string; contents: string } | null> | null = null;

/** The waiting file, removed from the cache. Asked twice in one launch, it answers the same. */
export function takeSharedFile(): Promise<{ name: string; contents: string } | null> {
  pending ??= (async () => {
    // Drop the marker first: a reload must not look for the file again
    window.history.replaceState(null, '', window.location.pathname + window.location.hash);
    if (!('caches' in window)) return null;
    const cache = await window.caches.open(SHARED_CACHE);
    const hit = await cache.match(SHARED_KEY);
    if (!hit) return null;
    await cache.delete(SHARED_KEY);
    return { name: decodeURIComponent(hit.headers.get('x-file-name') || 'shared circuit'), contents: await hit.text() };
  })();
  return pending;
}
