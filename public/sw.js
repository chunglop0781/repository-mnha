/* Giữ bộ chạy Python (Brython + CPython) trong Cache Storage: tải 1 lần, các lần sau dùng luôn, kể cả khi mất mạng.
 * Đổi file trong public/vendor/brython|pyodide → chạy `node test/sw-cache.js` để lấy VERSION mới. */
'use strict';
const VERSION = '721085060a0c';
const CACHE = 'mnha-py-' + VERSION;
const KEEP = /^\/vendor\/(brython|pyodide)\//;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('mnha-py-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
})()));

self.addEventListener('fetch', (e) => {
    const req = e.request, url = new URL(req.url);
    if (req.method !== 'GET' || req.headers.has('range') || url.origin !== location.origin || !KEEP.test(url.pathname)) return;
    const fresh = url.pathname.endsWith('/lib/index.json');     // mục lục phiên bản: hỏi mạng trước, mất mạng mới dùng bản cất
    e.respondWith((async () => {
        const cache = await caches.open(CACHE).catch(() => null);
        const hit = cache && await cache.match(req, { ignoreVary: true });
        if (hit && !fresh) return hit;
        try {
            const res = await fetch(req, { cache: 'no-cache' });
            if (cache && res.status === 200) e.waitUntil(cache.put(req, res.clone()).catch(() => { }));
            return res;
        } catch (err) { if (hit) return hit; throw err; }
    })());
});
