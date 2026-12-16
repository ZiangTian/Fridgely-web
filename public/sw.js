// Keeps Fridgely working offline: the app shell is cached on first visit and served
// from the cache when the network is unavailable. Only same-origin GET requests are
// handled; nothing else passes through here.
const CACHE = "fridgely-v2";
// How long a launch waits for the network before showing the saved copy.
const NETWORK_WAIT = 3000;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(["./", "./index.html", "./manifest.webmanifest"])).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    // Pages: fresh when online, cached when not. On a slow connection the saved copy is
    // shown after a few seconds, and the fresh one is kept for the next launch.
    const network = fetch(request).then((response) => {
      if (response.ok) {
        const copy = response.clone();
        event.waitUntil(caches.open(CACHE).then((cache) => cache.put("./index.html", copy)));
      }
      return response;
    });
    const saved = () => caches.match("./index.html");
    const slow = new Promise((resolve) => setTimeout(resolve, NETWORK_WAIT)).then(saved);
    event.respondWith(
      Promise.race([network.catch(saved), slow.then((cached) => cached || network)]),
    );
    event.waitUntil(network.catch(() => undefined));
    return;
  }

  // Built files have content hashes in their names, so a cached copy never goes stale.
  event.respondWith(
    caches.match(request).then(
      (cached) =>
        cached ||
        fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        }),
    ),
  );
});
