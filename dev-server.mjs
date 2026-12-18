import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import { handleApiRequest } from "./server/router.js";
import { createLocalStore, ensureLocalAuthSecret } from "./server/local-store.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "public");
const LOCAL_DB_DIR = path.join(__dirname, ".local-db");
const PORT = Number(process.env.PORT || 8788);
const MAX_BODY_BYTES = 15 * 1024 * 1024;
const compress = promisify(gzip);
const staticFiles = new Map();

function acceptsGzip(request) {
  return (request.headers["accept-encoding"] || "").split(",").some((entry) => {
    const [encoding, quality] = entry.trim().toLowerCase().split(/\s*;\s*q\s*=\s*/);
    return encoding === "gzip" && (quality === undefined || Number(quality) > 0);
  });
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json; charset=utf-8"
};

async function loadDevVars() {
  const env = { ...process.env };
  for (const filename of [".env", ".dev.vars"]) {
    try {
      const raw = await fs.readFile(path.join(__dirname, filename), "utf-8");
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eq = trimmed.indexOf("=");
        if (eq <= 0) continue;
        const key = trimmed.slice(0, eq).trim();
        let val = trimmed.slice(eq + 1).trim();
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1);
        }
        if (!(key in env)) {
          env[key] = val;
        }
      }
    } catch {
      // optional env file
    }
  }
  return env;
}

async function readRequestBody(req, maxBytes = MAX_BODY_BYTES) {
  const contentLenHeader = Number(req.headers["content-length"] || 0);
  if (Number.isFinite(contentLenHeader) && contentLenHeader > maxBytes) {
    const err = new Error("请求体积过大，请压缩图片或分批操作");
    err.status = 413;
    throw err;
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      const err = new Error("请求体积过大，请压缩图片或分批操作");
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function serveStatic(reqPath, req, res) {
  let cleanPath;
  try {
    cleanPath = decodeURIComponent(reqPath.split("?")[0]);
  } catch {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Bad Request");
    return;
  }
  if (cleanPath === "/") cleanPath = "/index.html";
  const resolved = path.resolve(PUBLIC_DIR, `.${cleanPath}`);
  if (resolved !== PUBLIC_DIR && !resolved.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Forbidden");
    return;
  }
  let filePath = resolved;
  let stat;
  try {
    stat = await fs.stat(filePath);
    if (stat.isDirectory()) {
      filePath = path.join(resolved, "index.html");
      stat = await fs.stat(filePath);
    }
  } catch {
    if (path.extname(cleanPath)) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found");
      return;
    }
    filePath = path.join(PUBLIC_DIR, "index.html");
    stat = await fs.stat(filePath);
  }
  const ext = path.extname(filePath).toLowerCase();
  const etag = `W/"${stat.size}-${stat.mtimeMs}"`;
  const headers = {
    "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
    "Cache-Control": "no-cache",
    "ETag": etag,
    "Vary": "Accept-Encoding"
  };
  if (req.headers["if-none-match"] === etag) {
    res.writeHead(304, headers);
    res.end();
    return;
  }
  let asset = staticFiles.get(filePath);
  if (asset?.etag !== etag) {
    asset = { etag, bytes: await fs.readFile(filePath) };
    staticFiles.set(filePath, asset);
  }
  let data = asset.bytes;
  if (stat.size > 512 && /\.(html|js|css|json|svg|webmanifest)$/.test(ext) && acceptsGzip(req)) {
    asset.compressed ??= compress(asset.bytes);
    data = await asset.compressed;
    headers["Content-Encoding"] = "gzip";
  }
  headers["Content-Length"] = data.length;
  res.writeHead(200, headers);
  res.end(req.method === "HEAD" ? undefined : data);
}

const env = await loadDevVars();
const listenHost = env.HOST || "127.0.0.1";
const listenPort = Number(env.PORT || PORT);
const trustProxy = env.TRUST_PROXY === "1" || env.TRUST_PROXY === "true";
const dataDir = env.DATA_DIR ? path.resolve(__dirname, env.DATA_DIR) : LOCAL_DB_DIR;
let usedDefaultPassword = false;
if (!env.KITCHEN_PASSWORD) {
  env.KITCHEN_PASSWORD = "ameibao";
  usedDefaultPassword = true;
}
if (!env.AUTH_SECRET) {
  env.AUTH_SECRET = await ensureLocalAuthSecret(dataDir);
}
const store = createLocalStore(dataDir);

const server = http.createServer(async (req, res) => {
  try {
    const host = req.headers.host || `${listenHost}:${listenPort}`;
    const forwardedProto = req.headers["x-forwarded-proto"];
    const proto =
      typeof forwardedProto === "string" && forwardedProto.split(",")[0].trim() === "https"
        ? "https"
        : "http";
    const fullUrl = `${proto}://${host}${req.url || "/"}`;
    const url = new URL(fullUrl);

    if (req.method === "POST" && url.pathname === "/share-in") {
      req.resume();
      res.writeHead(303, { Location: "/?share-in=missing", "Cache-Control": "no-store" });
      res.end();
      return;
    }

    if (url.pathname.startsWith("/api/")) {
      const method = (req.method || "GET").toUpperCase();
      const bodyBuf =
        method === "GET" || method === "HEAD" ? undefined : await readRequestBody(req);
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (v !== undefined) {
          headers.set(k, Array.isArray(v) ? v.join(", ") : v);
        }
      }
      if (!trustProxy) {
        headers.delete("cf-connecting-ip");
        headers.delete("x-forwarded-for");
        headers.set("x-forwarded-for", req.socket?.remoteAddress || "local");
      } else if (!headers.has("x-forwarded-for") && req.socket?.remoteAddress) {
        headers.set("x-forwarded-for", req.socket.remoteAddress);
      }
      const controller = new AbortController();
      res.once("close", () => {
        if (!res.writableEnded) controller.abort();
      });
      const webRequest = new Request(fullUrl, {
        method,
        headers,
        signal: controller.signal,
        body: bodyBuf && bodyBuf.length > 0 ? bodyBuf : undefined
      });

      const webResponse = await handleApiRequest(
        { request: webRequest, env },
        store
      );
      const outHeaders = {};
      webResponse.headers.forEach((value, key) => {
        if (key.toLowerCase() !== "set-cookie") {
          outHeaders[key] = value;
        }
      });
      if (typeof webResponse.headers.getSetCookie === "function") {
        const cookies = webResponse.headers.getSetCookie();
        if (cookies.length > 0) outHeaders["Set-Cookie"] = cookies;
      } else if (webResponse.headers.has("set-cookie")) {
        outHeaders["Set-Cookie"] = webResponse.headers.get("set-cookie");
      }

      let buf = Buffer.from(await webResponse.arrayBuffer());
      if (buf.length > 1024 && outHeaders["content-type"]?.includes("application/json") && acceptsGzip(req)) {
        buf = await compress(buf, { level: 4 });
        outHeaders["Content-Encoding"] = "gzip";
        outHeaders.Vary = "Accept-Encoding";
      }
      res.writeHead(webResponse.status, outHeaders);
      res.end(buf);
      return;
    }

    await serveStatic(url.pathname, req, res);
  } catch (err) {
    const status = err?.status && err.status >= 400 && err.status < 600 ? err.status : 500;
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: false, error: err?.message || "Internal error" }));
  }
});

server.listen(listenPort, listenHost, () => {
  console.log(`\n🦭 阿咩豹私房菜谱服务已启动：http://${listenHost}:${listenPort}`);
  console.log(`📁 数据存储目录：${dataDir}`);
  if (usedDefaultPassword) {
    console.log(`🔑 本地体验默认密码：${env.KITCHEN_PASSWORD}`);
  } else {
    console.log(`🔑 家庭密码：已配置（***）`);
  }
  console.log(`👀 访客浏览密码：${env.GUEST_PASSWORD ? "已开启" : "未开启"}`);
});
