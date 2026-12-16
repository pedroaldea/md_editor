// Offline shell: the app's own files are cached; articles are always fetched live.
const VERSION = "__VERSION__";
const FILES = __FILES__;
const CACHE = `md-reader-${VERSION}`;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith("md-reader-") && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  // Shared links arrive as /?url=…: answer with the cached page, keep the query.
  const key = url.pathname === "/" || url.pathname.endsWith("/index.html") ? "./" : event.request;
  event.respondWith(caches.match(key, { ignoreSearch: true }).then((cached) => cached || fetch(event.request)));
});
