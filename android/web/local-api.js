import { handleApiRequest } from "../server/router.js";
import { createKitchenStore } from "../server/store-shared.js";
import { base64ToBytes, bytesToBase64 } from "../server/auth.js";
import { randomUUID } from "./crypto.js";

const AUTH_PATH = ".local-auth.json";

function readEntry(path) {
  // WebView exposes a null Java String as undefined. Normalize missing rows
  // before checking for first use, comparing credentials or decoding data.
  return window.KitchenNative.read(path) ?? null;
}

function readJson(path) {
  const data = readEntry(path);
  if (data === null) return null;
  try {
    return JSON.parse(data);
  } catch {
    throw new Error(path === AUTH_PATH ? "无法读取本机密码记录，请勿清除应用数据" :
      "本机数据格式异常，请保留现有数据并检查备份");
  }
}

function commit(changes) {
  if (changes.length && !window.KitchenNative.commit(JSON.stringify(changes))) {
    throw new Error("手机本地保存失败，请检查可用空间后再试");
  }
}

function randomBase64(size) {
  return bytesToBase64(crypto.getRandomValues(new Uint8Array(size)));
}

// Pass the same derived credential to the shared login and session code on
// every launch. Neither the original passwords nor this file go into backups.
async function derive(passcode, { salt, iterations }) {
  const bytes = new TextEncoder().encode(passcode);
  const key = await crypto.subtle.importKey("raw", bytes, "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({
    name: "PBKDF2", hash: "SHA-256", salt: base64ToBytes(salt), iterations
  }, key, 256);
  return bytesToBase64(new Uint8Array(bits));
}

export function hasLocalPasswords() {
  return readEntry(AUTH_PATH) !== null;
}

async function savePasswords(family, guest, previous) {
  if (!family.trim()) throw new Error("请设置家庭密码");
  if (guest && (!guest.trim() || guest === family)) throw new Error("访客密码不能全为空格或与家庭密码相同");
  const params = { salt: randomBase64(16), iterations: 600000 };
  const env = {
    KITCHEN_PASSWORD: await derive(family, params),
    GUEST_PASSWORD: guest ? await derive(guest, params) : "",
    AUTH_SECRET: randomBase64(32)
  };
  if (readEntry(AUTH_PATH) !== previous) throw new Error("密码已更新，请重新打开应用");
  commit([{ path: AUTH_PATH, contentUtf8: JSON.stringify({ params, env }) }]);
}

export async function setupLocalPasswords(family, guest = "") {
  if (hasLocalPasswords()) throw new Error("已经设置过家庭密码");
  await savePasswords(family, guest, null);
}

export async function changeLocalPasswords(currentFamily, newFamily, newGuest = "") {
  const previous = readEntry(AUTH_PATH);
  if (previous === null) throw new Error("请先设置家庭密码");
  const response = await window.fetch("/api/auth/login", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ passcode: currentFamily })
  });
  const result = await response.json();
  if (!response.ok || result.role !== "family") {
    throw new Error(response.status === 429 ? result.error : "当前家庭密码不正确");
  }
  await savePasswords(newFamily, newGuest, previous);
}

function createPhoneStore() {
  const versions = Object.fromEntries(
    ["index", "sourcing", "wishlist", "fridge"].map(key => [key, randomUUID()])
  );
  const reader = {
    readJson,
    listFiles: dir => JSON.parse(window.KitchenNative.list(dir)).sort()
  };
  // Serialize read-modify-write operations. SQLite commits all related records
  // (including photos and yearly ledgers) in one transaction.
  let tail = Promise.resolve();
  function runExclusive(task) {
    const result = tail.then(task);
    tail = result.catch(() => {});
    return result;
  }
  return createKitchenStore({
    mode: "local",
    ...reader,
    getVersions: () => ({ ...versions }),
    readBootstrapRaw(keys) {
      return runExclusive(() => Object.fromEntries(keys.map(key => [key, readJson(`data/${key}.json`)])));
    },
    readRecipeRaw: id => readJson(`data/recipes/${id}.json`),
    readImage(path) {
      const data = readEntry(path);
      if (data === null) return null;
      const ext = path.split(".").pop().toLowerCase();
      const contentType = ext === "png" || ext === "webp" ? `image/${ext}` : "image/jpeg";
      return { bytes: base64ToBytes(data), contentType };
    },
    transact(_message, build) {
      return runExclusive(async () => {
        const { changes = [], responseData } = await build(reader);
        commit(changes);
        for (const { path } of changes) {
          const section = path.startsWith("data/fridge-logs/") ? "fridge" :
            /^data\/(index|sourcing|wishlist|fridge)\.json$/.exec(path)?.[1];
          if (section) versions[section] = randomUUID();
        }
        return responseData;
      });
    }
  });
}

export function installLocalApi() {
  const store = createPhoneStore();
  const fetchAsset = window.fetch.bind(window);
  window.fetch = async (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input, window.location.href);
    if (url.origin !== window.location.origin) throw new TypeError("本地版禁止访问外部资源");
    if (!url.pathname.startsWith("/api/")) return fetchAsset(input, options);
    let request = new Request(input instanceof Request ? input : url.href, options);
    const auth = readJson(AUTH_PATH);
    if (!auth?.env?.KITCHEN_PASSWORD || !auth.env.AUTH_SECRET || !auth.params?.salt || !auth.params.iterations) {
      throw new Error("本机密码记录不完整，请重新打开应用。请勿清除应用数据");
    }
    const { env, params } = auth;
    if (url.pathname === "/api/auth/login" && request.method === "POST") {
      const body = await request.json().catch(() => null);
      const passcode = typeof body?.passcode === "string" ? await derive(body.passcode, params) : null;
      request = new Request(url.href, {
        headers: request.headers, method: "POST", body: JSON.stringify({ passcode })
      });
    }
    return handleApiRequest({ request, env }, store);
  };
}
