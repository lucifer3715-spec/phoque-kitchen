import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { createKitchenStore } from "./store-shared.js";

async function ensureDir(dirPath) {
  await fs.mkdir(dirPath, { recursive: true });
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
    await fs.rename(tmpPath, filePath);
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

  return createKitchenStore({
    mode: "local",

    async readBootstrapRaw() {
      const [rawIndex, rawWishlist, rawSourcing, rawFridge] = await Promise.all([
        readJsonSafe(resolveSafe("data/index.json")),
        readJsonSafe(resolveSafe("data/wishlist.json")),
        readJsonSafe(resolveSafe("data/sourcing.json")),
        readJsonSafe(resolveSafe("data/fridge.json"))
      ]);
      return { rawIndex, rawWishlist, rawSourcing, rawFridge };
    },

    async readRecipeRaw(id) {
      return readJsonSafe(resolveSafe(`data/recipes/${id}.json`));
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
          readJson: (relPath) => readJsonSafe(resolveSafe(relPath))
        };
        const { changes, responseData } = await buildChangesFn(tx);
        for (const change of changes || []) {
          const target = resolveSafe(change.path);
          if (change.delete) {
            await unlinkSafe(target);
          } else if (change.contentBase64 !== undefined) {
            await writeFileAtomic(target, Buffer.from(change.contentBase64, "base64"));
          } else if (change.contentUtf8 !== undefined) {
            await writeFileAtomic(target, change.contentUtf8);
          }
        }
        return responseData;
      });
    }
  });
}
