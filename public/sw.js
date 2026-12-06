/* DEĞER GAYRİMENKUL - network-first application shell.
   Requests to Supabase or other third-party services are never cached. */
const CACHE = "deger-shell-v1";
const SHELL = ["/", "/index.html", "/manifest.webmanifest", "/icon.svg", "/icon-maskable.svg"];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  // Always request current code from the network first. Serve a cached shell only when offline.
  event.respondWith(
    fetch(req).then(response => {
      if (response.ok && (req.mode === "navigate" || SHELL.includes(url.pathname))) {
        const copy = response.clone();
        caches.open(CACHE).then(cache => cache.put(req, copy));
      }
      return response;
    }).catch(async () => {
      const saved = await caches.match(req);
      if (saved) return saved;
      if (req.mode === "navigate") {
        const fallback = await caches.match("/index.html");
        if (fallback) return fallback;
      }
      return Response.error();
    })
  );
});
