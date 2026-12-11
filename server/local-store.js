import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { createKitchenStore } from "./store-shared.js";

async function ensureDir(dirPath) {
  await fs.mkdir(dirPath, { recursive: true });
}

async function renameWithRetry(tmpPath, filePath, retries = 3) {
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      await fs.rename(tmpPath, filePath);
      return;
    } catch (err) {
      const retryable =
        err && (err.code === "EPERM" || err.code === "EACCES" || err.code === "EBUSY");
      if (!retryable || attempt === retries) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 25 * (attempt + 1)));
    }
  }
}

async function writeFileAtomic(filePath, data) {
  await ensureDir(path.dirname(filePath));
  const suffix = `${process.pid}.${Date.now()}_${Math.random().toString(36).slice(2, 6)}.tmp`;
  const tmpPath = `${filePath}.${suffix}`;
  try {
    if (typeof data === "string") {
      await fs.writeFile(tmpPath, data, "utf-8");
    } else {
      await fs.writeFile(tmpPath, data);
    }
    await renameWithRetry(tmpPath, filePath);
  } catch (err) {
    await fs.unlink(tmpPath).catch(() => {});
    throw err;
  }
}

async function readJsonSafe(filePath) {
  try {
    const text = await fs.readFile(filePath, "utf-8");
    return JSON.parse(text);
  } catch (err) {
    if (err.code === "ENOENT") return null;
    if (err instanceof SyntaxError) {
      const backupPath = `${filePath}.corrupt.${Date.now()}`;
      await fs.rename(filePath, backupPath).catch(() => {});
      console.warn(`⚠️ 检测到损坏 JSON 文件，已备份至 ${backupPath}:`, err.message);
      return null;
    }
    throw err;
  }
}

async function unlinkSafe(filePath) {
  try {
    await fs.unlink(filePath);
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
  }
}

export async function ensureLocalAuthSecret(rootDir) {
  const dbDir = path.resolve(rootDir);
  const secretPath = path.join(dbDir, ".auth-secret");
  try {
    const existing = (await fs.readFile(secretPath, "utf-8")).trim();
    if (existing.length >= 16) return existing;
  } catch {
    // create new secret below
  }
  const secret = crypto.randomBytes(32).toString("hex");
  await writeFileAtomic(secretPath, `${secret}\n`);
  return secret;
}

export function createLocalStore(rootDir) {
  const dbDir = path.resolve(rootDir);
  let writeChain = Promise.resolve();
  const ledgerJsonCache = new Map();
  const versions = Object.fromEntries(
    ["index", "wishlist", "sourcing", "fridge"].map((key) => [key, crypto.randomUUID()])
  );

  function withWriteLock(fn) {
    const run = writeChain.then(fn, fn);
    writeChain = run.catch(() => {});
    return run;
  }

  function resolveSafe(relPath) {
    const target = path.resolve(dbDir, relPath);
    if (!target.startsWith(dbDir + path.sep) && target !== dbDir) {
      throw new Error("非法路径");
    }
    return target;
  }

  function normalizeRel(relPath) {
    return String(relPath || "").replace(/\\/g, "/");
  }

  function isCachedLedgerPath(relPath) {
    return normalizeRel(relPath).startsWith("data/fridge-logs/");
  }

  function recordChange(relPath) {
    const key = normalizeRel(relPath);
    if (isCachedLedgerPath(key)) {
      ledgerJsonCache.delete(key);
      versions.fridge = crypto.randomUUID();
      return;
    }
    const section = /^data\/(\w+)\.json$/.exec(key)?.[1];
    if (Object.hasOwn(versions, section)) versions[section] = crypto.randomUUID();
  }

  async function readJsonCached(relPath) {
    const key = normalizeRel(relPath);
    if (isCachedLedgerPath(key) && ledgerJsonCache.has(key)) {
      return structuredClone(ledgerJsonCache.get(key));
    }
    const parsed = await readJsonSafe(resolveSafe(key));
    if (isCachedLedgerPath(key)) {
      ledgerJsonCache.set(key, parsed === null ? null : structuredClone(parsed));
    }
    return parsed;
  }

  async function listFilesSafe(relDir) {
    try {
      const entries = await fs.readdir(resolveSafe(relDir), { withFileTypes: true });
      return entries
        .filter((e) => e.isFile())
        .map((e) => e.name)
        .sort();
    } catch (err) {
      if (err.code === "ENOENT") return [];
      throw err;
    }
  }

  return createKitchenStore({
    mode: "local",

    readBootstrapRaw(keys) {
      return withWriteLock(async () => {
        const entries = await Promise.all(keys.map(async (key) => [
          key, await readJsonSafe(resolveSafe(`data/${key}.json`))
        ]));
        return Object.fromEntries(entries);
      });
    },

    getVersions() {
      return { ...versions };
    },

    async readRecipeRaw(id) {
      return readJsonSafe(resolveSafe(`data/recipes/${id}.json`));
    },

    readJson(relPath) {
      return readJsonCached(relPath);
    },

    listFiles(relDir) {
      return listFilesSafe(relDir);
    },

    async readImage(imagePath) {
      try {
        const buf = await fs.readFile(resolveSafe(imagePath));
        const ext = imagePath.split(".").pop()?.toLowerCase();
        const contentType =
          ext === "png"
            ? "image/png"
            : ext === "webp"
              ? "image/webp"
              : "image/jpeg";
        return { bytes: buf, contentType };
      } catch (err) {
        if (err.code === "ENOENT") return null;
        throw err;
      }
    },

    transact(_commitMessage, buildChangesFn) {
      return withWriteLock(async () => {
        const tx = {
          readJson: (relPath) => readJsonSafe(resolveSafe(relPath)),
          listFiles: (relDir) => listFilesSafe(relDir)
        };
        const { changes, responseData } = await buildChangesFn(tx);
        const writes = [];
        const deletes = [];
        for (const change of changes || []) {
          if (change.delete) deletes.push(change);
          else writes.push(change);
        }
        for (const change of writes) {
          const target = resolveSafe(change.path);
          if (change.contentBase64 !== undefined) {
            await writeFileAtomic(target, Buffer.from(change.contentBase64, "base64"));
          } else if (change.contentUtf8 !== undefined) {
            await writeFileAtomic(target, change.contentUtf8);
          }
          recordChange(change.path);
        }
        for (const change of deletes) {
          const target = resolveSafe(change.path);
          await unlinkSafe(target);
          recordChange(change.path);
        }
        return responseData;
      });
    }
  });
}
