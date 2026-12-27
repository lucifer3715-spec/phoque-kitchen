const SHELL_CACHE = "ameibao-shell-v28";
const IMAGE_CACHE = "ameibao-images-v2";
const MAX_CACHED_IMAGES = 160;
const pendingShares = new Map();

const SHELL_ASSETS = [
  "/index.html",
  "/manifest.json",
  "/favicon.svg",
  "/css/styles.css",
  "/css/scan.css",
  "/js/ameibao.js",
  "/js/api.js",
  "/js/menu.js",
  "/js/covers.js",
  "/js/food-icons.js",
  "/js/domain-shared.js",
  "/js/scan-matching.js",
  "/js/fridge-scan.js",
  "/js/parser.js",
  "/js/cooking-assistant.js",
  "/js/app.js",
  "/room/room.js",
  "/room/scene.js",
  "/room/hearth.js",
  "/room/props.js",
  "/room/cookbook.js",
  "/room/companion.js",
  "/room/life.js",
  "/room/room.css",
  "/room/lodge.webp",
  "/room/lodge-tall.webp",
  "/room/morning-wide.webp",
  "/room/morning-tall.webp",
  "/room/ameibao.webp",
  "/room/daily.webp",
  "/room/bao-idle.webp",
  "/room/bao-wave.webp",
  "/room/bao-walk.webp",
  "/room/bao-slide.webp",
  "/room/bao-leap.webp",
  "/room/bao-book.webp",
  "/room/bao-stove.webp",
  "/room/bao-window.webp",
  "/room/bao-fridge.webp",
  "/room/bao-reach.webp",
  "/room/bao-hearth.webp",
  "/room/bao-basket.webp",
  "/room/bao-reminder.webp",
  "/room/bao-yawn.webp",
  "/room/bao-nap.webp",
  "/room/bao-peek.webp",
  "/room/bao-roll.webp",
  "/room/bao-smile.webp",
  "/room/icebox.webp",
  "/room/cupboard-door.svg",
  "/icons/cabin/basket.webp",
  "/icons/cabin/book.webp",
  "/icons/cabin/dish-bao.webp",
  "/icons/cabin/dish-beef.webp",
  "/icons/cabin/dish-braise.webp",
  "/icons/cabin/dish-bread.webp",
  "/icons/cabin/dish-cake.webp",
  "/icons/cabin/dish-chicken.webp",
  "/icons/cabin/dish-curry.webp",
  "/icons/cabin/dish-drink.webp",
  "/icons/cabin/dish-dumplings.webp",
  "/icons/cabin/dish-egg.webp",
  "/icons/cabin/dish-fish.webp",
  "/icons/cabin/dish-friedrice.webp",
  "/icons/cabin/dish-greens.webp",
  "/icons/cabin/dish-hotpot.webp",
  "/icons/cabin/dish-kitchen.webp",
  "/icons/cabin/dish-mushroom.webp",
  "/icons/cabin/dish-noodles.webp",
  "/icons/cabin/dish-pancake.webp",
  "/icons/cabin/dish-pasta.webp",
  "/icons/cabin/dish-pork.webp",
  "/icons/cabin/dish-porridge.webp",
  "/icons/cabin/dish-ribs.webp",
  "/icons/cabin/dish-rice.webp",
  "/icons/cabin/dish-salad.webp",
  "/icons/cabin/dish-shrimp.webp",
  "/icons/cabin/dish-soup.webp",
  "/icons/cabin/dish-stew.webp",
  "/icons/cabin/dish-sweet.webp",
  "/icons/cabin/dish-tofu.webp",
  "/icons/cabin/dish-wonton.webp",
  "/icons/cabin/evening.webp",
  "/icons/cabin/fridge.webp",
  "/icons/cabin/heart.webp",
  "/icons/cabin/home.webp",
  "/icons/cabin/kitchen.webp",
  "/icons/cabin/portrait.webp",
  "/icons/food/fruit.webp",
  "/icons/food/garden.webp",
  "/icons/food/harvest.webp",
  "/icons/food/market.webp",
  "/icons/food/pantry.webp",
  "/icons/food/proteins.webp",
  "/icons/food/purple-radish.webp",
  "/icons/food/staples.webp",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/apple-touch-icon.png"
];

function normalizeImageCacheKey(request) {
  const url = new URL(request.url);
  const pathParam = url.searchParams.get("path") || "";
  return new Request(`${url.origin}/api/image?path=${encodeURIComponent(pathParam)}`);
}

function sharedImage(file) {
  if (!(file instanceof File) || !file.size) return null;
  if (file.type.startsWith("image/")) return file;
  if (file.type && file.type !== "application/octet-stream") return null;
  const extension = file.name.match(/\.(png|jpe?g|webp)$/i)?.[1].toLowerCase();
  if (!extension) return null;
  const type = extension === "jpg" ? "jpeg" : extension;
  return new File([file], file.name, { type: "image/" + type });
}

async function readSharedImages(request) {
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if (request.mode !== "navigate" || request.destination !== "document" ||
      (site && site !== "none" && site !== "same-origin") ||
      (origin && origin !== "null" && origin !== self.location.origin)) {
    return { error: "请从手机相册或截图工具分享订单图片" };
  }
  const limit = 30 * 1024 * 1024;
  if (Number(request.headers.get("content-length")) > 5 * limit + 65536) {
    return { error: "图片太大，请分批分享，每张不超过 30 MB" };
  }
  try {
    const form = await request.formData();
    const entries = form.getAll("images");
    if (entries.length > 5) return { error: "一次最多分享 5 张图片，请分批选择" };
    const files = entries.map(sharedImage);
    if (!files.length || files.includes(null)) {
      return { error: "没有收到有效图片，请从相册选择订单截图" };
    }
    if (files.some((file) => file.size > limit)) return { error: "请分享每张不超过 30 MB 的图片" };
    return { files, needsConfirmation: origin === "null" && site !== "none" };
  } catch {
    return { error: "没有收到图片，请从相册选择订单截图" };
  }
}

async function receiveShare(event) {
  const share = await readSharedImages(event.request);
  const id = crypto.randomUUID();
  event.waitUntil(new Promise((resolve) => {
    function release() {
      clearTimeout(timer);
      pendingShares.delete(id);
      resolve();
    }
    const timer = setTimeout(release, 45000);
    pendingShares.set(id, { share, release });
  }));
  return Response.redirect(new URL("/?share-in=" + id, self.location.origin), 303);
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
  if (event.data?.type === "TAKE_SHARED_ORDER" && event.ports[0]) {
    const pending = pendingShares.get(event.data.id);
    pending?.release();
    event.ports[0].postMessage(pending?.share || null);
  }
  if (event.data?.type === "CLEAR_USER_CACHE") {
    event.waitUntil(caches.delete(IMAGE_CACHE));
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.method === "POST" && url.pathname === "/share-in") {
    event.respondWith(receiveShare(event));
    return;
  }
  if (request.method !== "GET") return;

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

  const asset = url.pathname === "/" || url.pathname === "/share-in" ? "/index.html" : url.pathname;
  if (!SHELL_ASSETS.includes(asset)) return;
  event.respondWith(
    caches.open(SHELL_CACHE).then(async (cache) => {
      const cached = await cache.match(asset);
      return cached || fetch(request);
    })
  );
});
