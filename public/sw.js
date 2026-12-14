const SHELL_CACHE = "ameibao-shell-v12";
const IMAGE_CACHE = "ameibao-images-v2";
const MAX_CACHED_IMAGES = 160;

const SHELL_ASSETS = [
  "/index.html",
  "/manifest.json",
  "/favicon.svg",
  "/css/styles.css",
  "/css/scan.css",
  "/js/ameibao.js",
  "/js/api.js",
  "/js/menu.js",
  "/js/domain-shared.js",
  "/js/scan-matching.js",
  "/js/fridge-scan.js",
  "/js/parser.js",
  "/js/cooking-assistant.js",
  "/js/app.js",
  "/icons/dishes.svg",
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
            .filter((k) => k.startsWith("ameibao-") && k !== SHELL_CACHE && k !== IMAGE_CACHE)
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

  const asset = url.pathname === "/" ? "/index.html" : url.pathname;
  if (!SHELL_ASSETS.includes(asset)) return;
  event.respondWith(
    caches.open(SHELL_CACHE).then(async (cache) => {
      const cached = await cache.match(asset);
      return cached || fetch(request);
    })
  );
});
