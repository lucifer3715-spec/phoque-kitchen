import { createKitchenStore } from "./store-shared.js";

const GITHUB_API = "https://api.github.com";
const bootstrapCache = new Map();

function getCacheKey(env) {
  const { owner, repo, branch } = parseRepo(env);
  return `${owner}/${repo}@${branch}`;
}

function parseRepo(env) {
  const raw = String(env.GITHUB_REPO || "").trim();
  const parts = raw.split("/").filter(Boolean);
  if (parts.length !== 2) {
    throw new Error("GITHUB_REPO 配置格式应为 用户名/仓库名");
  }
  return {
    owner: parts[0],
    repo: parts[1],
    branch: String(env.GITHUB_BRANCH || "main").trim() || "main"
  };
}

function encodeRepoPath(filePath) {
  return filePath
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
}

function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function ghFetch(env, apiPath, options = {}) {
  const { method = "GET", body = null, raw = false } = options;
  const headers = {
    Authorization: `Bearer ${env.GITHUB_TOKEN}`,
    "User-Agent": "Ameibao-Recipes/2.0",
    "X-GitHub-Api-Version": "2022-11-28",
    "Cache-Control": "no-cache",
    Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json"
  };
  if (body !== null) {
    headers["Content-Type"] = "application/json";
  }
  return fetch(`${GITHUB_API}${apiPath}`, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined
  });
}

async function ghJson(env, apiPath, options = {}) {
  const res = await ghFetch(env, apiPath, options);
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const err = new Error(`GitHub API ${res.status}: ${text || res.statusText}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

async function getHeadRef(env) {
  const { owner, repo, branch } = parseRepo(env);
  const res = await ghFetch(
    env,
    `/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(branch)}`
  );
  if (res.status === 404 || res.status === 409) {
    return null;
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`读取 GitHub 分支失败 (${res.status}): ${text}`);
  }
  const refData = await res.json();
  const commitSha = refData?.object?.sha;
  if (!commitSha) return null;
  const commitData = await ghJson(
    env,
    `/repos/${owner}/${repo}/git/commits/${commitSha}`
  );
  return {
    commitSha,
    treeSha: commitData.tree.sha
  };
}

async function ensureInitializedHead(env) {
  const existing = await getHeadRef(env);
  if (existing) return existing;
  const { owner, repo, branch } = parseRepo(env);
  const readmeContent = "# 阿咩豹私房菜谱仓库\n\n由阿咩豹菜谱小站自动维护的数据仓库。\n";
  await ghJson(
    env,
    `/repos/${owner}/${repo}/contents/${encodeRepoPath("data/README.md")}`,
    {
      method: "PUT",
      body: {
        message: "🦭 初始化阿咩豹私房菜谱数据库",
        content: utf8ToBase64(readmeContent),
        branch
      }
    }
  );
  const initialized = await getHeadRef(env);
  if (!initialized) {
    throw new Error("初始化私有仓库分支失败，请检查 GITHUB_BRANCH 与 Token 权限");
  }
  return initialized;
}

async function fileExistsAtCommit(env, filePath, commitSha) {
  const { owner, repo } = parseRepo(env);
  const res = await ghFetch(
    env,
    `/repos/${owner}/${repo}/contents/${encodeRepoPath(filePath)}?ref=${encodeURIComponent(commitSha)}`,
    { method: "HEAD" }
  );
  return res.ok;
}

async function readBlobFallbackByContentsDir(env, filePath, ref) {
  const { owner, repo } = parseRepo(env);
  const lastSlash = filePath.lastIndexOf("/");
  const dirPath = lastSlash >= 0 ? filePath.slice(0, lastSlash) : "";
  const fileName = lastSlash >= 0 ? filePath.slice(lastSlash + 1) : filePath;
  const dirUrl = dirPath
    ? `/repos/${owner}/${repo}/contents/${encodeRepoPath(dirPath)}?ref=${encodeURIComponent(ref)}`
    : `/repos/${owner}/${repo}/contents?ref=${encodeURIComponent(ref)}`;
  const listRes = await ghFetch(env, dirUrl);
  if (!listRes.ok) return null;
  const entries = await listRes.json().catch(() => null);
  if (!Array.isArray(entries)) return null;
  const match = entries.find((entry) => entry?.name === fileName && entry?.sha);
  if (!match?.sha) return null;
  const blobRes = await ghFetch(
    env,
    `/repos/${owner}/${repo}/git/blobs/${encodeURIComponent(match.sha)}`,
    { raw: true }
  );
  if (!blobRes.ok) return null;
  return blobRes;
}

async function readJsonByRef(env, filePath, ref) {
  const { owner, repo } = parseRepo(env);
  if (!ref) return null;
  const res = await ghFetch(
    env,
    `/repos/${owner}/${repo}/contents/${encodeRepoPath(filePath)}?ref=${encodeURIComponent(ref)}`,
    { raw: true }
  );
  if (res.status === 404 || res.status === 409) return null;
  if (res.status === 403) {
    const fallbackRes = await readBlobFallbackByContentsDir(env, filePath, ref);
    if (fallbackRes) {
      const text = await fallbackRes.text();
      return JSON.parse(text);
    }
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`读取 ${filePath} 失败 (${res.status}): ${text}`);
  }
  const text = await res.text();
  return JSON.parse(text);
}

async function commitAtomic(env, message, buildChangesFn) {
  const { owner, repo, branch } = parseRepo(env);
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const head = await ensureInitializedHead(env);
    const tx = {
      readJson: (filePath) => readJsonByRef(env, filePath, head.commitSha)
    };
    const { changes, responseData } = await buildChangesFn(tx);
    if (!changes || changes.length === 0) {
      return responseData;
    }

    const deletes = [];
    const utf8Writes = [];
    const base64Writes = [];
    for (const change of changes) {
      if (change.delete) deletes.push(change);
      else if (change.contentBase64 !== undefined) base64Writes.push(change);
      else utf8Writes.push(change);
    }

    const treeEntries = [];

    for (let i = 0; i < deletes.length; i += 8) {
      const batch = deletes.slice(i, i + 8);
      const existsFlags = await Promise.all(
        batch.map((c) => fileExistsAtCommit(env, c.path, head.commitSha))
      );
      batch.forEach((c, idx) => {
        if (existsFlags[idx]) {
          treeEntries.push({
            path: c.path,
            mode: "100644",
            type: "blob",
            sha: null
          });
        }
      });
    }

    for (const change of utf8Writes) {
      treeEntries.push({
        path: change.path,
        mode: "100644",
        type: "blob",
        content: change.contentUtf8
      });
    }

    for (let i = 0; i < base64Writes.length; i += 4) {
      const batch = base64Writes.slice(i, i + 4);
      const blobs = await Promise.all(
        batch.map((change) =>
          ghJson(env, `/repos/${owner}/${repo}/git/blobs`, {
            method: "POST",
            body: { content: change.contentBase64, encoding: "base64" }
          })
        )
      );
      batch.forEach((change, idx) => {
        treeEntries.push({
          path: change.path,
          mode: "100644",
          type: "blob",
          sha: blobs[idx].sha
        });
      });
    }

    if (treeEntries.length === 0) {
      return responseData;
    }

    const newTree = await ghJson(env, `/repos/${owner}/${repo}/git/trees`, {
      method: "POST",
      body: {
        base_tree: head.treeSha,
        tree: treeEntries
      }
    });

    const newCommit = await ghJson(env, `/repos/${owner}/${repo}/git/commits`, {
      method: "POST",
      body: {
        message,
        tree: newTree.sha,
        parents: [head.commitSha]
      }
    });

    const refRes = await ghFetch(
      env,
      `/repos/${owner}/${repo}/git/refs/heads/${encodeURIComponent(branch)}`,
      {
        method: "PATCH",
        body: {
          sha: newCommit.sha,
          force: false
        }
      }
    );

    if (refRes.ok) {
      bootstrapCache.delete(getCacheKey(env));
      return responseData;
    }
    const refErrText = await refRes.text().catch(() => "");
    if (refRes.status === 422 || refRes.status === 409) {
      lastErr = new Error(`并发冲突重试中: ${refErrText}`);
      continue;
    }
    throw new Error(`提交到 GitHub 失败 (${refRes.status}): ${refErrText}`);
  }
  throw lastErr || new Error("同步冲突，请稍后重试");
}

export function createGithubStore(env) {
  return createKitchenStore({
    mode: "github",

    async readBootstrapRaw() {
      const head = await getHeadRef(env);
      if (!head) {
        return { rawIndex: null, rawWishlist: null, rawSourcing: null, rawFridge: null };
      }
      const cacheKey = getCacheKey(env);
      const cached = bootstrapCache.get(cacheKey);
      if (cached && cached.commitSha === head.commitSha) {
        return structuredClone(cached.data);
      }

      const [rawIndex, rawWishlist, rawSourcing, rawFridge] = await Promise.all([
        readJsonByRef(env, "data/index.json", head.commitSha),
        readJsonByRef(env, "data/wishlist.json", head.commitSha),
        readJsonByRef(env, "data/sourcing.json", head.commitSha),
        readJsonByRef(env, "data/fridge.json", head.commitSha)
      ]);
      const data = { rawIndex, rawWishlist, rawSourcing, rawFridge };
      bootstrapCache.set(cacheKey, {
        commitSha: head.commitSha,
        data: structuredClone(data),
        checkedAt: Date.now()
      });
      return data;
    },

    async readRecipeRaw(id) {
      const { branch } = parseRepo(env);
      return readJsonByRef(env, `data/recipes/${id}.json`, branch);
    },

    async readImage(imagePath) {
      const { owner, repo, branch } = parseRepo(env);
      let res = await ghFetch(
        env,
        `/repos/${owner}/${repo}/contents/${encodeRepoPath(imagePath)}?ref=${encodeURIComponent(branch)}`,
        { raw: true }
      );
      if (res.status === 404) return null;
      if (res.status === 403) {
        const fallbackRes = await readBlobFallbackByContentsDir(env, imagePath, branch);
        if (fallbackRes) res = fallbackRes;
      }
      if (!res.ok) {
        throw new Error(`读取图片失败 (${res.status})`);
      }
      const bytes = await res.arrayBuffer();
      const ext = imagePath.split(".").pop()?.toLowerCase();
      const contentType =
        ext === "png"
          ? "image/png"
          : ext === "webp"
            ? "image/webp"
            : "image/jpeg";
      return { bytes, contentType };
    },

    transact(commitMessage, buildChangesFn) {
      return commitAtomic(env, commitMessage, buildChangesFn);
    }
  });
}
