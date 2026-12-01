const SHELL_CACHE = "ameibao-shell-v4";
const IMAGE_CACHE = "ameibao-images-v2";
const MAX_CACHED_IMAGES = 160;

const SHELL_ASSETS = [
  "/",
  "/index.html",
  "/manifest.json",
  "/favicon.svg",
  "/css/styles.css",
  "/js/ameibao.js",
  "/js/api.js",
  "/js/domain-shared.js",
  "/js/parser.js",
  "/js/cooking-assistant.js",
  "/js/app.js",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/apple-touch-icon.png"
];

function normalizeImageCacheKey(request) {
  const url = new URL(request.url);
  const pathParam = url.searchParams.get("path") || "";
  return new Request(`${url.origin}/api/image?path=${encodeURIComponent(pathParam)}`);
}

async function trimImageCache(cache) {
  try {
    const keys = await cache.keys();
    if (keys.length > MAX_CACHED_IMAGES) {
      const excess = keys.slice(0, keys.length - MAX_CACHED_IMAGES);
      await Promise.all(excess.map((k) => cache.delete(k)));
    }
  } catch {
    // ignore trim error
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== SHELL_CACHE && k !== IMAGE_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "CLEAR_USER_CACHE") {
    event.waitUntil(caches.delete(IMAGE_CACHE));
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Immutable versioned recipe images: cache-first (keyed solely by ?path=)
  if (url.pathname === "/api/image") {
    const cacheKey = normalizeImageCacheKey(request);
    event.respondWith(
      caches.open(IMAGE_CACHE).then(async (cache) => {
        const cached = await cache.match(cacheKey);
        if (cached) return cached;
        const res = await fetch(request);
        if (res.ok && res.status === 200) {
          await cache.put(cacheKey, res.clone());
          trimImageCache(cache);
        }
        return res;
      })
    );
    return;
  }

  // Other API calls go directly to network
  if (url.pathname.startsWith("/api/")) {
    return;
  }

  // App shell: network-first with offline fallback
  event.respondWith(
    fetch(request)
      .then((res) => {
        if (res.ok && res.status === 200) {
          const copy = res.clone();
          caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy));
        }
        return res;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        if (request.mode === "navigate") {
          return caches.match("/index.html");
        }
        return new Response("Offline", { status: 503 });
      })
  );
});
