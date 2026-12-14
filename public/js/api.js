const TOKEN_KEY = "ameibao_session_token_v1";
const DATA_CACHE_KEY = "ameibao_kitchen_cache_v1";
let writesInFlight = 0;
let writeVersion = 0;

export function getWriteVersion() {
  return writesInFlight ? null : writeVersion;
}

export function getStoredToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

export function setStoredToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export function loadOfflineSnapshot() {
  try {
    const raw = localStorage.getItem(DATA_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveOfflineSnapshot(snapshot) {
  try {
    localStorage.setItem(DATA_CACHE_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore quota errors
  }
}

export function clearOfflineData() {
  setStoredToken("");
  try {
    localStorage.removeItem(DATA_CACHE_KEY);
  } catch {
    // ignore
  }
  if (navigator.serviceWorker?.controller) {
    navigator.serviceWorker.controller.postMessage({ type: "CLEAR_USER_CACHE" });
  }
}

export function buildImageUrl(imagePath) {
  if (!imagePath) return "";
  const qs = new URLSearchParams({ path: imagePath });
  const token = getStoredToken();
  if (token) {
    qs.set("t", token);
  }
  return `/api/image?${qs.toString()}`;
}

async function apiRequest(path, options = {}) {
  if (!options.method || options.method === "GET") return sendRequest(path, options);
  writesInFlight += 1;
  writeVersion += 1;
  try {
    return await sendRequest(path, options);
  } finally {
    writesInFlight -= 1;
  }
}

async function sendRequest(path, options) {
  const { method = "GET", body = null } = options;
  const headers = { ...(options.headers || {}) };
  const token = getStoredToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (body !== null) {
    headers["Content-Type"] = "application/json";
  }

  const res = await fetch(path, {
    method,
    headers,
    signal: options.signal,
    keepalive: Boolean(options.keepalive),
    credentials: "same-origin",
    body: body !== null ? JSON.stringify(body) : undefined
  });

  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(data?.error || `请求失败 (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const api = {
  health() {
    return apiRequest("/api/health");
  },
  checkAuth() {
    return apiRequest("/api/auth/check");
  },
  async login(passcode) {
    clearOfflineData();
    const data = await apiRequest("/api/auth/login", {
      method: "POST",
      body: { passcode }
    });
    if (data?.token) {
      setStoredToken(data.token);
    }
    return data;
  },
  async logout() {
    try {
      await apiRequest("/api/auth/logout", { method: "POST", body: {} });
    } finally {
      clearOfflineData();
    }
  },
  bootstrap(cursor = "") {
    return apiRequest(cursor ? `/api/bootstrap?since=${encodeURIComponent(cursor)}` : "/api/bootstrap");
  },
  getRecipe(id) {
    return apiRequest(`/api/recipes/${encodeURIComponent(id)}`);
  },
  createRecipe(payload) {
    return apiRequest("/api/recipes", { method: "POST", body: payload });
  },
  updateRecipe(id, payload) {
    return apiRequest(`/api/recipes/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: payload
    });
  },
  deleteRecipe(id) {
    return apiRequest(`/api/recipes/${encodeURIComponent(id)}`, {
      method: "DELETE"
    });
  },
  updateTags(tags, renameMap = {}) {
    return apiRequest("/api/tags", {
      method: "PUT",
      body: { tags, renameMap }
    });
  },
  addWishlist(recipeId, note) {
    return apiRequest("/api/wishlist/add", {
      method: "POST",
      body: { recipeId, note }
    });
  },
  removeWishlist(recipeId) {
    return apiRequest("/api/wishlist/remove", {
      method: "POST",
      body: { recipeId }
    });
  },
  checkPantry(payload) {
    return apiRequest("/api/wishlist/check-pantry", {
      method: "POST",
      keepalive: true,
      body: payload
    });
  },
  clearAllCheckedPantry() {
    return apiRequest("/api/wishlist/check-pantry", {
      method: "POST",
      body: { clearAllChecked: true }
    });
  },
  mutateCustomItem(payload) {
    return apiRequest("/api/wishlist/custom-item", {
      method: "POST",
      body: payload
    });
  },
  markCooked(recipeId, addedAt) {
    return apiRequest("/api/wishlist/cook", {
      method: "POST",
      body: { recipeId, addedAt }
    });
  },
  createSourcing(payload) {
    return apiRequest("/api/sourcing", {
      method: "POST",
      body: payload
    });
  },
  updateSourcing(id, payload) {
    return apiRequest(`/api/sourcing/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: payload
    });
  },
  deleteSourcing(id) {
    return apiRequest(`/api/sourcing/${encodeURIComponent(id)}`, {
      method: "DELETE"
    });
  },
  createFridgeItem(payload) {
    return apiRequest("/api/fridge/items", {
      method: "POST",
      body: payload
    });
  },
  visionSettings(signal) {
    return apiRequest("/api/vision/settings", { signal });
  },
  visionModels({ baseUrl, apiKey }, signal) {
    return apiRequest("/api/vision/models", { method: "POST", body: { baseUrl, apiKey }, signal });
  },
  saveVisionSettings(settings, signal) {
    return apiRequest("/api/vision/settings", {
      method: settings ? "PUT" : "DELETE", body: settings || {}, signal
    });
  },
  testVision(settings, signal) {
    return apiRequest("/api/vision/test", { method: "POST", body: settings, signal });
  },
  recognizeFridgePhoto(mode, imageBase64, signal) {
    return apiRequest("/api/fridge/recognize", { method: "POST", body: { mode, imageBase64 }, signal });
  },
  confirmFridgeScan(mode, hashes, rows) {
    return apiRequest("/api/fridge/scans", { method: "POST", body: { mode, hashes, rows } });
  },
  undoFridgeScan(batch) {
    return apiRequest(`/api/fridge/scans/${encodeURIComponent(batch)}/undo`, { method: "POST", body: {} });
  },
  createFridgeItemsBatch(items, options = {}) {
    return apiRequest("/api/fridge/items-batch", {
      method: "POST",
      body: { items, mergeSameZone: Boolean(options?.mergeSameZone) }
    });
  },
  getFridgeLedger({ days = 30, offset = 0, limit = 10, action = "all", q = "" } = {}) {
    const qs = new URLSearchParams({
      days: String(days),
      offset: String(offset),
      limit: String(limit),
      action: action || "all",
      q: q || ""
    });
    return apiRequest(`/api/fridge/ledger?${qs.toString()}`);
  },
  updateFridgeItem(id, payload) {
    return apiRequest(`/api/fridge/items/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: payload
    });
  },
  deleteFridgeItem(id) {
    return apiRequest(`/api/fridge/items/${encodeURIComponent(id)}`, {
      method: "DELETE"
    });
  },
  consumeFridgeItem(payload) {
    return apiRequest("/api/fridge/consume", {
      method: "POST",
      body: payload
    });
  },
  consumeFridgeBatch(entries, recipeTitle = "") {
    return apiRequest("/api/fridge/consume-batch", {
      method: "POST",
      body: { entries, recipeTitle }
    });
  },
  undoFridgeLog(logId) {
    return apiRequest(`/api/fridge/logs/${encodeURIComponent(logId)}/undo`, {
      method: "POST",
      body: {}
    });
  },
  deleteFridgeLog(logId) {
    return apiRequest(`/api/fridge/logs/${encodeURIComponent(logId)}`, {
      method: "DELETE"
    });
  },
  seedStarters() {
    return apiRequest("/api/seed", { method: "POST", body: {} });
  },
  exportBackup(includeImages = true) {
    return apiRequest(`/api/export?includeImages=${includeImages ? "1" : "0"}`);
  },
  exportBackupPage({ includeImages = true, offset = 0, limit = 18 } = {}) {
    const qs = new URLSearchParams({
      includeImages: includeImages ? "1" : "0",
      offset: String(offset),
      limit: String(limit)
    });
    return apiRequest(`/api/export?${qs.toString()}`);
  },
  async exportFullBackupSmart(includeImages = true, onProgress = null) {
    const pageLimit = 18;
    const first = await this.exportBackupPage({
      includeImages,
      offset: 0,
      limit: pageLimit
    });
    const total = Number.isFinite(first.totalRecipes)
      ? first.totalRecipes
      : (first.recipes || []).length;
    const recipes = [...(first.recipes || [])];
    const images = { ...(first.images || {}) };
    if (typeof onProgress === "function") {
      onProgress({ loaded: recipes.length, total });
    }

    let offset = pageLimit;
    let hasMore = Boolean(first.hasMore);
    while (hasMore) {
      const page = await this.exportBackupPage({
        includeImages,
        offset,
        limit: pageLimit
      });
      for (const r of page.recipes || []) {
        recipes.push(r);
      }
      if (page.images && typeof page.images === "object") {
        Object.assign(images, page.images);
      }
      offset += pageLimit;
      hasMore = Boolean(page.hasMore);
      if (typeof onProgress === "function") {
        onProgress({ loaded: recipes.length, total });
      }
    }

    return {
      version: 2,
      exportedAt: first.exportedAt || new Date().toISOString(),
      tags: first.tags || [],
      recipes,
      wishlist: first.wishlist,
      sourcing: first.sourcing,
      fridge: first.fridge,
      images
    };
  },
  importBackup(backup, strategy = "merge") {
    return apiRequest("/api/import", {
      method: "POST",
      body: { backup, strategy }
    });
  },
  async importFullBackupSmart(backup, strategy = "merge", onProgress = null) {
    const recipes = Array.isArray(backup?.recipes) ? backup.recipes : [];
    const allImages =
      backup?.images && typeof backup.images === "object" ? backup.images : {};

    const totalImageBytes = Object.values(allImages).reduce(
      (sum, entry) => sum + (typeof entry?.base64 === "string" ? entry.base64.length : 0),
      0
    );

    if (recipes.length <= 18 && totalImageBytes <= 5_000_000) {
      if (typeof onProgress === "function") {
        onProgress({ imported: 0, total: recipes.length, batch: 1, totalBatches: 1 });
      }
      const res = await this.importBackup(backup, strategy);
      if (typeof onProgress === "function") {
        onProgress({
          imported: recipes.length,
          total: recipes.length,
          batch: 1,
          totalBatches: 1
        });
      }
      return res;
    }

    const batches = [];
    let currentRecipes = [];
    let currentImages = {};
    let currentImgBytes = 0;

    for (const rec of recipes) {
      const imgPath = rec?.imagePath;
      const imgEntry = imgPath && !currentImages[imgPath] ? allImages[imgPath] : null;
      const imgBytes = typeof imgEntry?.base64 === "string" ? imgEntry.base64.length : 0;

      if (
        currentRecipes.length > 0 &&
        (currentRecipes.length >= 18 || currentImgBytes + imgBytes > 5_000_000)
      ) {
        batches.push({ recipes: currentRecipes, images: currentImages });
        currentRecipes = [];
        currentImages = {};
        currentImgBytes = 0;
      }

      currentRecipes.push(rec);
      if (imgPath && imgEntry) {
        currentImages[imgPath] = imgEntry;
        currentImgBytes += imgBytes;
      }
    }
    if (currentRecipes.length > 0 || batches.length === 0) {
      batches.push({ recipes: currentRecipes, images: currentImages });
    }

    let importedRecipes = 0;
    let importedImages = 0;
    let lastRes = null;
    let importedSoFar = 0;

    for (let i = 0; i < batches.length; i += 1) {
      const batch = batches[i];
      const isFirst = i === 0;
      const isLast = i === batches.length - 1;
      const chunkPayload = {
        version: backup.version || 2,
        tags: isFirst ? backup.tags || [] : [],
        recipes: batch.recipes,
        images: batch.images,
        ...(isFirst && backup.sourcing !== undefined ? { sourcing: backup.sourcing } : {}),
        ...(isFirst && backup.fridge !== undefined ? { fridge: backup.fridge } : {}),
        ...(isLast && backup.wishlist !== undefined ? { wishlist: backup.wishlist } : {})
      };
      const chunkStrategy = isFirst ? strategy : "merge";
      lastRes = await this.importBackup(chunkPayload, chunkStrategy);
      importedRecipes += lastRes.importedRecipes || 0;
      importedImages += lastRes.importedImages || 0;
      importedSoFar += batch.recipes.length;
      if (typeof onProgress === "function") {
        onProgress({
          imported: importedSoFar,
          total: recipes.length,
          batch: i + 1,
          totalBatches: batches.length
        });
      }
    }

    return {
      ...lastRes,
      importedRecipes,
      importedImages
    };
  }
};

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("图片压缩失败"));
      },
      type,
      quality
    );
  });
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      const idx = dataUrl.indexOf(",");
      resolve({
        dataUrl,
        base64: idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl
      });
    };
    reader.onerror = () => reject(new Error("读取图片失败"));
    reader.readAsDataURL(blob);
  });
}

export async function compressImageFile(file, { maxDim = 1200, quality = 0.82 } = {}) {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = objectUrl;
    try {
      if (typeof img.decode === "function") {
        await img.decode();
      } else {
        await new Promise((resolve, reject) => {
          img.onload = resolve;
          img.onerror = reject;
        });
      }
    } catch {
      throw new Error(
        "暂无法直接读取该图片格式（如 HEIC），请转为 JPG/PNG 或在 iPhone 上直接上传哦"
      );
    }

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
    const dstW = Math.max(1, Math.round(srcW * scale));
    const dstH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement("canvas");
    canvas.width = dstW;
    canvas.height = dstH;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#FFFDF8";
    ctx.fillRect(0, 0, dstW, dstH);
    ctx.drawImage(img, 0, 0, dstW, dstH);

    let blob = await canvasToBlob(canvas, "image/webp", quality).catch(() => null);
    let ext = "jpg";
    if (blob && blob.type === "image/webp") {
      ext = "webp";
    } else {
      blob = await canvasToBlob(canvas, "image/jpeg", quality);
      ext = "jpg";
    }
    if (blob.size > 380 * 1024) {
      const targetMime = ext === "webp" ? "image/webp" : "image/jpeg";
      const retried = await canvasToBlob(canvas, targetMime, 0.72).catch(() => null);
      if (retried && (targetMime !== "image/webp" || retried.type === "image/webp")) {
        blob = retried;
      } else {
        blob = await canvasToBlob(canvas, "image/jpeg", 0.72);
        ext = "jpg";
      }
    }
    const { dataUrl, base64 } = await blobToBase64(blob);
    return {
      base64,
      dataUrl,
      ext,
      originalBytes: file.size,
      compressedBytes: blob.size,
      width: dstW,
      height: dstH
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
