const COOKIE_NAME = "ameibao_session";
const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_BLOCK_MS = 5 * 60 * 1000;
const MAX_LOGIN_FAILURES = 8;
const MAX_RATE_ENTRIES = 2000;

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const loginAttempts = new Map();

function bytesToBase64(bytes) {
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toBase64Url(bytes) {
  return bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(str) {
  const normalized = str.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (normalized.length % 4)) % 4;
  return base64ToBytes(normalized + "=".repeat(padLen));
}

async function sha256(text) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(String(text || "")));
  return new Uint8Array(digest);
}

function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function getHmacKey(env) {
  const secretSeed = [
    "ameibao-session-v2",
    env.AUTH_SECRET || "",
    env.KITCHEN_PASSWORD || "",
    env.GITHUB_TOKEN || "local-preview"
  ].join(":");
  const keyBytes = await sha256(secretSeed);
  return crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

async function computeRoleFingerprint(role, env) {
  const pwd = role === "guest" ? env?.GUEST_PASSWORD || "" : env?.KITCHEN_PASSWORD || "";
  const hashBytes = await sha256(`ameibao-fp:${role}:${pwd}`);
  return toBase64Url(hashBytes).slice(0, 10);
}

export async function verifyPasscode(inputPasscode, env) {
  const familyExpected = env?.KITCHEN_PASSWORD;
  if (!familyExpected || typeof inputPasscode !== "string") {
    return { ok: false, role: null };
  }
  const inputHash = await sha256(inputPasscode);
  const familyHash = await sha256(familyExpected);
  if (constantTimeEqual(inputHash, familyHash)) {
    return { ok: true, role: "family" };
  }

  const guestExpected = env?.GUEST_PASSWORD;
  if (typeof guestExpected === "string" && guestExpected.length > 0) {
    const guestHash = await sha256(guestExpected);
    if (constantTimeEqual(inputHash, guestHash)) {
      return { ok: true, role: "guest" };
    }
  }

  return { ok: false, role: null };
}

export async function createSessionToken(env, role = "family") {
  const safeRole = role === "guest" ? "guest" : "family";
  const nonceBytes = new Uint8Array(8);
  crypto.getRandomValues(nonceBytes);
  const fp = await computeRoleFingerprint(safeRole, env);
  const payloadObj = {
    v: 2,
    role: safeRole,
    fp,
    exp: Date.now() + TOKEN_TTL_MS,
    n: toBase64Url(nonceBytes)
  };
  const payloadPart = toBase64Url(encoder.encode(JSON.stringify(payloadObj)));
  const key = await getHmacKey(env);
  const sigBuf = await crypto.subtle.sign("HMAC", key, encoder.encode(payloadPart));
  const sigPart = toBase64Url(new Uint8Array(sigBuf));
  return `${payloadPart}.${sigPart}`;
}

export async function verifySessionToken(token, env) {
  if (!token || typeof token !== "string" || !env?.KITCHEN_PASSWORD) {
    return { valid: false, role: null };
  }
  const parts = token.split(".");
  if (parts.length !== 2) return { valid: false, role: null };
  const [payloadPart, sigPart] = parts;
  if (!payloadPart || !sigPart) return { valid: false, role: null };

  try {
    const key = await getHmacKey(env);
    const sigBytes = fromBase64Url(sigPart);
    const valid = await crypto.subtle.verify("HMAC", key, sigBytes, encoder.encode(payloadPart));
    if (!valid) return { valid: false, role: null };

    const payload = JSON.parse(decoder.decode(fromBase64Url(payloadPart)));
    if (!payload || typeof payload.exp !== "number" || payload.exp <= Date.now()) {
      return { valid: false, role: null };
    }

    if (payload.v === 1 && !payload.role && !payload.fp) {
      return { valid: true, role: "family" };
    }

    const role = payload.role === "guest" ? "guest" : payload.role === "family" ? "family" : null;
    if (!role) return { valid: false, role: null };
    if (role === "guest" && !env.GUEST_PASSWORD) {
      return { valid: false, role: null };
    }

    const expectedFp = await computeRoleFingerprint(role, env);
    if (typeof payload.fp !== "string" || payload.fp !== expectedFp) {
      return { valid: false, role: null };
    }

    return { valid: true, role };
  } catch {
    return { valid: false, role: null };
  }
}

function pruneRateLimitStore(now) {
  for (const [key, entry] of loginAttempts.entries()) {
    if (entry.resetAt <= now && entry.blockedUntil <= now) {
      loginAttempts.delete(key);
    }
  }
  if (loginAttempts.size > MAX_RATE_ENTRIES) {
    for (const [key, entry] of loginAttempts.entries()) {
      if (entry.blockedUntil <= now) {
        loginAttempts.delete(key);
        if (loginAttempts.size <= MAX_RATE_ENTRIES) break;
      }
    }
  }
  while (loginAttempts.size > MAX_RATE_ENTRIES) {
    const oldestKey = loginAttempts.keys().next().value;
    if (oldestKey === undefined) break;
    loginAttempts.delete(oldestKey);
  }
}

export function getClientIp(request) {
  const cfIp = request.headers.get("CF-Connecting-IP");
  if (cfIp && cfIp.trim()) return cfIp.trim();
  const xff = request.headers.get("X-Forwarded-For");
  if (xff) {
    const first = xff.split(",")[0].trim();
    if (first) return first;
  }
  return "local";
}

export function checkLoginRateLimit(clientKey, now = Date.now()) {
  pruneRateLimitStore(now);
  const entry = loginAttempts.get(clientKey);
  if (entry && entry.blockedUntil > now) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((entry.blockedUntil - now) / 1000))
    };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordLoginFailure(clientKey, now = Date.now()) {
  pruneRateLimitStore(now);
  let entry = loginAttempts.get(clientKey);
  if (!entry || (entry.resetAt <= now && entry.blockedUntil <= now)) {
    entry = { count: 1, resetAt: now + RATE_WINDOW_MS, blockedUntil: 0 };
  } else {
    entry.count += 1;
    if (entry.count >= MAX_LOGIN_FAILURES) {
      entry.blockedUntil = now + RATE_BLOCK_MS;
    }
  }
  loginAttempts.set(clientKey, entry);
  const blocked = entry.blockedUntil > now;
  return {
    blocked,
    remaining: Math.max(0, MAX_LOGIN_FAILURES - entry.count),
    retryAfterSec: blocked ? Math.max(1, Math.ceil((entry.blockedUntil - now) / 1000)) : 0
  };
}

export function clearLoginFailures(clientKey) {
  loginAttempts.delete(clientKey);
}

export function parseCookies(cookieHeader) {
  const result = {};
  if (!cookieHeader) return result;
  const pairs = cookieHeader.split(";");
  for (const pair of pairs) {
    const idx = pair.indexOf("=");
    if (idx <= 0) continue;
    const name = pair.slice(0, idx).trim();
    const value = pair.slice(idx + 1).trim();
    try {
      result[name] = decodeURIComponent(value);
    } catch {
      result[name] = value;
    }
  }
  return result;
}

export function extractRequestToken(request, allowQueryToken = false) {
  const authHeader = request.headers.get("Authorization") || "";
  if (authHeader.startsWith("Bearer ")) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }
  const cookies = parseCookies(request.headers.get("Cookie"));
  if (cookies[COOKIE_NAME]) {
    return cookies[COOKIE_NAME];
  }
  if (allowQueryToken) {
    const url = new URL(request.url);
    const qToken = url.searchParams.get("t");
    if (qToken) return qToken;
  }
  return "";
}

function isHttpsRequest(requestOrUrl) {
  if (typeof requestOrUrl === "string") {
    return new URL(requestOrUrl).protocol === "https:";
  }
  const proto = requestOrUrl.headers.get("x-forwarded-proto");
  if (proto) {
    return proto.split(",")[0].trim().toLowerCase() === "https";
  }
  return new URL(requestOrUrl.url).protocol === "https:";
}

export function buildSessionCookieHeader(token, requestOrUrl) {
  const isHttps = isHttpsRequest(requestOrUrl);
  const maxAgeSec = Math.floor(TOKEN_TTL_MS / 1000);
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSec}`
  ];
  if (isHttps) parts.push("Secure");
  return parts.join("; ");
}

export function buildClearCookieHeader(requestOrUrl) {
  const isHttps = isHttpsRequest(requestOrUrl);
  const parts = [
    `${COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0"
  ];
  if (isHttps) parts.push("Secure");
  return parts.join("; ");
}

export { bytesToBase64, base64ToBytes, MAX_RATE_ENTRIES };
