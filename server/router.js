import {
  buildClearCookieHeader,
  buildSessionCookieHeader,
  checkLoginRateLimit,
  clearLoginFailures,
  createSessionToken,
  extractRequestToken,
  getClientIp,
  recordLoginFailure,
  verifyPasscode,
  verifySessionToken
} from "./auth.js";
import {
  createEmptyFridge,
  createEmptyWishlist,
  createHttpError,
  isValidEntityId,
  isValidImagePath
} from "./store-shared.js";
import { listVisionModels, publicConfig, readScanPhoto, recognizePhoto, testVision, visionConfig } from "./vision.js";

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders
    }
  });
}

async function readJsonBody(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

function resolveStore(_env, injectedStore) {
  if (!injectedStore) {
    throw new Error("本地数据存储尚未初始化");
  }
  return injectedStore;
}

function checkEnvConfig(env, injectedStore) {
  const guestEnabled = Boolean(env.GUEST_PASSWORD);
  const missing = [];
  if (!env.KITCHEN_PASSWORD) missing.push("KITCHEN_PASSWORD");
  if (!injectedStore) missing.push("LOCAL_STORE");
  return {
    configured: missing.length === 0,
    mode: "local",
    missing,
    guestEnabled
  };
}

function isValidBase64String(str) {
  if (typeof str !== "string" || str.length === 0) return false;
  const clean = str.replace(/\s+/g, "");
  return clean.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(clean);
}

function verifySameOriginCsrf(request, url, method) {
  if (method !== "POST" && method !== "PUT" && method !== "DELETE") {
    return null;
  }
  const origin = request.headers.get("Origin");
  if (origin) {
    try {
      const originUrl = new URL(origin);
      if (originUrl.host !== url.host) {
        return jsonResponse({ ok: false, error: "跨站请求已被拦截" }, 403);
      }
    } catch {
      return jsonResponse({ ok: false, error: "无效的请求来源" }, 403);
    }
  }
  if (method === "POST" || method === "PUT") {
    const contentType = (request.headers.get("Content-Type") || "").toLowerCase();
    if (!contentType.includes("application/json")) {
      return jsonResponse({ ok: false, error: "仅支持 JSON 请求格式" }, 415);
    }
  }
  return null;
}

export async function handleApiRequest(context, injectedStore = null) {
  const { request, env } = context;
  const url = new URL(request.url);
  const pathname = url.pathname;
  const method = request.method.toUpperCase();
  const configStatus = checkEnvConfig(env, injectedStore);

  try {
    const csrfErr = verifySameOriginCsrf(request, url, method);
    if (csrfErr) return csrfErr;

    if (method === "GET" && pathname === "/api/health") {
      return jsonResponse({ ok: true, ...configStatus });
    }

    if (method === "POST" && pathname === "/api/auth/login") {
      if (!env.KITCHEN_PASSWORD) {
        return jsonResponse(
          {
            ok: false,
            error: "服务器还没有配置家庭密码（KITCHEN_PASSWORD），请先按部署指南填写环境变量。"
          },
          503
        );
      }

      const clientIp = getClientIp(request);
      const rateLimit = checkLoginRateLimit(clientIp);
      if (!rateLimit.allowed) {
        return jsonResponse(
          {
            ok: false,
            error: `尝试次数过多，请 ${rateLimit.retryAfterSec} 秒后再试哦`
          },
          429,
          { "Retry-After": String(rateLimit.retryAfterSec) }
        );
      }

      const body = await readJsonBody(request);
      const result = await verifyPasscode(body?.passcode, env);
      if (!result.ok) {
        recordLoginFailure(clientIp);
        return jsonResponse({ ok: false, error: "暗号不对哦，阿咩豹记错了吗？" }, 401);
      }

      clearLoginFailures(clientIp);
      const token = await createSessionToken(env, result.role);
      return jsonResponse(
        {
          ok: true,
          token,
          role: result.role,
          mode: configStatus.mode,
          guestEnabled: configStatus.guestEnabled
        },
        200,
        { "Set-Cookie": buildSessionCookieHeader(token, request) }
      );
    }

    if (method === "POST" && pathname === "/api/auth/logout") {
      return jsonResponse(
        { ok: true },
        200,
        { "Set-Cookie": buildClearCookieHeader(request) }
      );
    }

    const isImageEndpoint = method === "GET" && pathname === "/api/image";
    const token = extractRequestToken(request, isImageEndpoint);
    const auth = await verifySessionToken(token, env);

    if (method === "GET" && pathname === "/api/auth/check") {
      return jsonResponse({
        ok: true,
        authenticated: auth.valid,
        role: auth.role,
        ...configStatus
      });
    }

    if (!auth.valid) {
      return jsonResponse({ ok: false, error: "需要输入家庭密码解锁才能看菜谱哦", ...configStatus }, 401);
    }

    if (!configStatus.configured) {
      return jsonResponse(
        {
          ok: false,
          error: `缺少后台环境变量：${configStatus.missing.join(", ")}`
        },
        503
      );
    }

    const store = resolveStore(env, injectedStore);

    if (method === "GET" && pathname === "/api/bootstrap") {
      const guest = auth.role === "guest";
      const keys = guest ? ["index", "sourcing"] : ["index", "sourcing", "wishlist", "fridge"];
      const versions = store.getVersions();
      const cursor = [auth.role, ...keys.map((key) => versions[key])].join(".");
      const [role, ...previous] = (url.searchParams.get("since") || "").split(".");
      const incremental = role === auth.role && previous.length === keys.length;
      const changed = incremental ? keys.filter((key, position) => previous[position] !== versions[key]) : keys;
      if (!changed.length) {
        return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
      }
      const data = await store.getBootstrap(changed);
      if (!incremental && guest) {
        data.wishlist = createEmptyWishlist();
        data.fridge = createEmptyFridge();
      }
      if (!incremental && !guest) {
        const ids = data.wishlist.items.map((item) => item.recipeId).filter(isValidEntityId);
        data.wishlistRecipes = [];
        for (let offset = 0; offset < ids.length; offset += 8) {
          const recipes = await Promise.all(ids.slice(offset, offset + 8).map((id) => store.getRecipe(id)));
          data.wishlistRecipes.push(...recipes.filter(Boolean));
        }
      }
      return jsonResponse({
        ok: true,
        mode: store.mode,
        role: auth.role,
        guestEnabled: configStatus.guestEnabled,
        cursor,
        ...data
      });
    }

    if (isImageEndpoint) {
      const imagePath = url.searchParams.get("path") || "";
      if (!isValidImagePath(imagePath)) {
        return jsonResponse({ ok: false, error: "无效的图片路径" }, 400);
      }
      const img = await store.readImage(imagePath);
      if (!img) {
        return new Response("Not Found", { status: 404 });
      }
      return new Response(img.bytes, {
        status: 200,
        headers: {
          "Content-Type": img.contentType,
          "Cache-Control": "private, max-age=31536000, immutable"
        }
      });
    }

    const recipeMatch = pathname.match(/^\/api\/recipes\/([^/]+)$/);
    if (recipeMatch && method === "GET") {
      const id = decodeURIComponent(recipeMatch[1]);
      if (!isValidEntityId(id)) {
        return jsonResponse({ ok: false, error: "无效的菜谱 ID" }, 400);
      }
      const recipe = await store.getRecipe(id);
      if (!recipe) {
        return jsonResponse({ ok: false, error: "找不到这道菜" }, 404);
      }
      return jsonResponse({ ok: true, recipe });
    }

    // 访客仅允许只读菜谱与好物，以下所有写操作与导出导入严格拦截
    if (auth.role === "guest") {
      return jsonResponse(
        { ok: false, error: "当前是访客浏览模式，仅供查看菜谱与好物哦～" },
        403
      );
    }

    if (pathname === "/api/vision/settings" || pathname === "/api/vision/test" || pathname === "/api/vision/models") {
      const saved = await store.readVisionSettings();
      if (pathname === "/api/vision/settings" && method === "GET") {
        return jsonResponse({ ok: true, settings: publicConfig(visionConfig(saved, env)) });
      }
      if (pathname === "/api/vision/settings" && method === "DELETE") {
        await store.saveVisionSettings(null);
        return jsonResponse({ ok: true, settings: publicConfig(visionConfig(null, env)) });
      }
      const input = await readJsonBody(request);
      if (!input || typeof input !== "object" || Array.isArray(input)) throw createHttpError("请检查识别配置");
      if (pathname === "/api/vision/models" && method === "POST") {
        const connection = visionConfig(saved, env, input, { requireModel: false });
        const models = await listVisionModels(connection, request.signal);
        return jsonResponse({ ok: true, models });
      }
      const config = visionConfig(saved, env, input);
      if (pathname === "/api/vision/settings" && method === "PUT") {
        const { autoIn, autoOut, model, modelLocked } = config;
        await store.saveVisionSettings(config.locked ? { autoIn, autoOut, ...(!modelLocked ? { model } : {}) } : config);
        return jsonResponse({ ok: true, settings: publicConfig(config) });
      }
      if (pathname === "/api/vision/test" && method === "POST") {
        const description = await testVision(config, input, request.signal);
        return jsonResponse({ ok: true, description });
      }
    }

    if (method === "POST" && pathname === "/api/fridge/recognize") {
      const photo = readScanPhoto(await readJsonBody(request));
      const config = visionConfig(await store.readVisionSettings(), env);
      const { fridge } = await store.getBootstrap(["fridge"]);
      if (fridge.scans?.some((scan) => scan.mode === photo.mode && scan.hashes.includes(photo.hash))) {
        throw createHttpError("最近已用这张图片记过账，请检查库存或换张图片", 409);
      }
      const result = await recognizePhoto(config, photo, request.signal);
      const auto = photo.mode === "in" ? config.autoIn : config.autoOut;
      return jsonResponse({ ok: true, ...result, hash: photo.hash, auto, fridge });
    }

    if (method === "POST" && pathname === "/api/fridge/scans") {
      const result = await store.confirmFridgeScan((await readJsonBody(request)) || {});
      return jsonResponse({ ok: true, ...result });
    }

    const undoScan = pathname.match(/^\/api\/fridge\/scans\/([a-f0-9-]+)\/undo$/);
    if (method === "POST" && undoScan) {
      return jsonResponse({ ok: true, ...await store.undoFridgeScan(undoScan[1]) });
    }

    if (method === "POST" && pathname === "/api/seed") {
      const res = await store.seedStarterRecipes();
      return jsonResponse({ ok: true, ...res });
    }

    if (method === "PUT" && pathname === "/api/tags") {
      const body = await readJsonBody(request);
      if (!Array.isArray(body?.tags)) {
        return jsonResponse({ ok: false, error: "标签格式无效" }, 400);
      }
      const res = await store.updateTags(body.tags, body.renameMap || {});
      return jsonResponse({ ok: true, ...res });
    }

    if (method === "POST" && pathname === "/api/recipes") {
      const body = await readJsonBody(request);
      if (!body || !String(body.title || "").trim()) {
        return jsonResponse({ ok: false, error: "请先写上菜名哦" }, 400);
      }
      if (body.imageBase64 !== undefined && body.imageBase64 !== null && body.imageBase64 !== "") {
        if (!isValidBase64String(body.imageBase64)) {
          return jsonResponse({ ok: false, error: "图片编码格式无效" }, 400);
        }
        if (body.imageBase64.length > 3_500_000) {
          return jsonResponse({ ok: false, error: "图片太大啦，请压缩后再上传" }, 400);
        }
      }
      const res = await store.saveRecipe({ ...body, id: undefined });
      return jsonResponse({ ok: true, ...res }, 201);
    }

    if (recipeMatch) {
      const id = decodeURIComponent(recipeMatch[1]);
      if (!isValidEntityId(id)) {
        return jsonResponse({ ok: false, error: "无效的菜谱 ID" }, 400);
      }
      if (method === "PUT") {
        const body = await readJsonBody(request);
        if (!body || !String(body.title || "").trim()) {
          return jsonResponse({ ok: false, error: "请先写上菜名哦" }, 400);
        }
        if (body.imageBase64 !== undefined && body.imageBase64 !== null && body.imageBase64 !== "") {
          if (!isValidBase64String(body.imageBase64)) {
            return jsonResponse({ ok: false, error: "图片编码格式无效" }, 400);
          }
          if (body.imageBase64.length > 3_500_000) {
            return jsonResponse({ ok: false, error: "图片太大啦，请压缩后再上传" }, 400);
          }
        }
        const res = await store.saveRecipe({ ...body, id });
        return jsonResponse({ ok: true, ...res });
      }
      if (method === "DELETE") {
        const res = await store.deleteRecipe(id);
        return jsonResponse({ ok: true, ...res });
      }
    }

    if (method === "POST" && pathname === "/api/wishlist/add") {
      const body = await readJsonBody(request);
      const recipeId = String(body?.recipeId || "");
      if (!isValidEntityId(recipeId)) {
        return jsonResponse({ ok: false, error: "无效的菜谱 ID" }, 400);
      }
      const note = String(body?.note || "").trim().slice(0, 80);
      const res = await store.mutateWishlist(({ index, wishlist, now }) => {
        const summary = index.recipes.find((r) => r.id === recipeId);
        if (!summary) {
          throw new Error("菜谱好像已经被删除了");
        }
        const existing = wishlist.items.find((i) => i.recipeId === recipeId);
        if (existing) {
          if (body.note !== undefined) existing.note = note;
          existing.title = summary.title;
          existing.imagePath = summary.imagePath;
        } else {
          wishlist.items.unshift({
            recipeId,
            title: summary.title,
            imagePath: summary.imagePath,
            note,
            addedAt: now
          });
        }
      }, `💛 想吃：${recipeId}`);
      return jsonResponse({ ok: true, ...res });
    }

    if (method === "POST" && pathname === "/api/wishlist/remove") {
      const body = await readJsonBody(request);
      const recipeId = String(body?.recipeId || "");
      const res = await store.mutateWishlist(({ wishlist }) => {
        wishlist.items = wishlist.items.filter((i) => i.recipeId !== recipeId);
      }, "📝 移出想吃清单");
      return jsonResponse({ ok: true, ...res });
    }

    if (method === "POST" && pathname === "/api/wishlist/check-pantry") {
      const body = await readJsonBody(request);
      const res = await store.mutateWishlist(({ wishlist }) => {
        if (body?.clearAllChecked) {
          wishlist.checkedIngredients = {};
          wishlist.customItems = (wishlist.customItems || []).filter((c) => !c.checked);
          return;
        }
        if (body?.clearChecked) {
          wishlist.checkedIngredients = {};
          return;
        }
        const hasUpdates = body?.updates && typeof body.updates === "object";
        const hasRemoveCustom =
          Array.isArray(body?.removeCustomIds) && body.removeCustomIds.length > 0;
        if (hasUpdates || hasRemoveCustom) {
          if (hasUpdates) {
            for (const [k, v] of Object.entries(body.updates)) {
              if (v) wishlist.checkedIngredients[k] = true;
              else delete wishlist.checkedIngredients[k];
            }
          }
          if (hasRemoveCustom) {
            const removeSet = new Set(body.removeCustomIds.map((id) => String(id)));
            wishlist.customItems = (wishlist.customItems || []).filter(
              (c) => !removeSet.has(c.id)
            );
          }
          return;
        }
        const key = String(body?.key || "").trim();
        if (key) {
          if (body.checked) wishlist.checkedIngredients[key] = true;
          else delete wishlist.checkedIngredients[key];
        }
      }, "🛒 更新备料勾选状态");
      return jsonResponse({ ok: true, ...res });
    }

    if (method === "POST" && pathname === "/api/wishlist/custom-item") {
      const body = await readJsonBody(request);
      const action = body?.action;
      const res = await store.mutateWishlist(({ wishlist, now }) => {
        if (action === "add") {
          const text = String(body?.text || "").trim().slice(0, 60);
          if (!text) return;
          wishlist.customItems.push({
            id: `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
            text,
            checked: false,
            addedAt: now
          });
        } else if (action === "toggle") {
          const item = wishlist.customItems.find((i) => i.id === body?.id);
          if (item) item.checked = typeof body.checked === "boolean" ? body.checked : !item.checked;
        } else if (action === "remove") {
          wishlist.customItems = wishlist.customItems.filter((i) => i.id !== body?.id);
        } else if (action === "removeMany" && Array.isArray(body?.ids)) {
          const removeSet = new Set(body.ids.map((id) => String(id)));
          wishlist.customItems = wishlist.customItems.filter((i) => !removeSet.has(i.id));
        } else if (action === "clearChecked") {
          wishlist.customItems = wishlist.customItems.filter((i) => !i.checked);
        }
      }, "🧺 更新临时采买清单");
      return jsonResponse({ ok: true, ...res });
    }

    if (method === "POST" && pathname === "/api/wishlist/cook") {
      const body = await readJsonBody(request);
      const recipeId = String(body?.recipeId || "");
      if (!isValidEntityId(recipeId)) {
        return jsonResponse({ ok: false, error: "无效的菜谱 ID" }, 400);
      }
      const res = await store.mutateWishlist(({ index, wishlist, now }) => {
        const item = wishlist.items.find((i) => i.recipeId === recipeId);
        const summary = index.recipes.find((r) => r.id === recipeId);
        if (!summary) throw createHttpError("菜谱已删除，请刷新清单", 404);
        if (body.addedAt && item?.addedAt !== body.addedAt) {
          throw createHttpError("这道菜已做好或移出清单，无需重复打卡", 409);
        }
        const title = item?.title || summary.title;
        wishlist.items = wishlist.items.filter((i) => i.recipeId !== recipeId);
        wishlist.feedCount = (wishlist.feedCount || 0) + 1;
        wishlist.history = [
          { recipeId, title, cookedAt: now },
          ...(wishlist.history || [])
        ].slice(0, 50);
        return { cookedRecipeId: recipeId };
      }, `🦭 投喂阿咩豹：完成 ${recipeId}`);
      return jsonResponse({ ok: true, ...res });
    }

    if (method === "POST" && pathname === "/api/sourcing") {
      const body = await readJsonBody(request);
      const res = await store.saveSourcingItem({ ...body, id: undefined });
      return jsonResponse({ ok: true, ...res }, 201);
    }

    const sourcingMatch = pathname.match(/^\/api\/sourcing\/([^/]+)$/);
    if (sourcingMatch) {
      const id = decodeURIComponent(sourcingMatch[1]);
      if (!isValidEntityId(id)) {
        return jsonResponse({ ok: false, error: "无效的好物 ID" }, 400);
      }
      if (method === "PUT") {
        const body = await readJsonBody(request);
        const res = await store.saveSourcingItem({ ...body, id });
        return jsonResponse({ ok: true, ...res });
      }
      if (method === "DELETE") {
        const res = await store.deleteSourcingItem(id);
        return jsonResponse({ ok: true, ...res });
      }
    }

    if (method === "POST" && pathname === "/api/fridge/items") {
      const body = await readJsonBody(request);
      const res = await store.saveFridgeItem({ ...body, id: undefined });
      return jsonResponse({ ok: true, ...res }, 201);
    }

    if (method === "POST" && pathname === "/api/fridge/items-batch") {
      const body = await readJsonBody(request);
      const res = await store.saveFridgeItemsBatch(body?.items, {
        mergeSameZone: Boolean(body?.mergeSameZone)
      });
      return jsonResponse({ ok: true, ...res }, 201);
    }

    if (method === "GET" && pathname === "/api/fridge/ledger") {
      const rawDays = url.searchParams.get("days");
      const rawOffset = url.searchParams.get("offset");
      const rawLimit = url.searchParams.get("limit");
      const action = url.searchParams.get("action") || "all";
      const q = url.searchParams.get("q") || "";
      const ledger = await store.getFridgeLedger({
        days: rawDays !== null ? Number(rawDays) : 30,
        offset: rawOffset !== null ? Number(rawOffset) : 0,
        limit: rawLimit !== null ? Number(rawLimit) : 10,
        action,
        q
      });
      return jsonResponse({ ok: true, ...ledger });
    }

    const fridgeItemMatch = pathname.match(/^\/api\/fridge\/items\/([^/]+)$/);
    if (fridgeItemMatch) {
      const id = decodeURIComponent(fridgeItemMatch[1]);
      if (!isValidEntityId(id)) {
        return jsonResponse({ ok: false, error: "无效的食材 ID" }, 400);
      }
      if (method === "PUT") {
        const body = await readJsonBody(request);
        const res = await store.saveFridgeItem({ ...body, id });
        return jsonResponse({ ok: true, ...res });
      }
      if (method === "DELETE") {
        const res = await store.deleteFridgeItem(id);
        return jsonResponse({ ok: true, ...res });
      }
    }

    if (method === "POST" && pathname === "/api/fridge/consume") {
      const body = await readJsonBody(request);
      const res = await store.consumeFridgeItem(body);
      return jsonResponse({ ok: true, ...res });
    }

    if (method === "POST" && pathname === "/api/fridge/consume-batch") {
      const body = await readJsonBody(request);
      const res = await store.consumeFridgeBatch({
        entries: body?.entries,
        recipeTitle: body?.recipeTitle
      });
      return jsonResponse({ ok: true, ...res });
    }

    const fridgeLogUndoMatch = pathname.match(/^\/api\/fridge\/logs\/([^/]+)\/undo$/);
    if (fridgeLogUndoMatch && method === "POST") {
      const id = decodeURIComponent(fridgeLogUndoMatch[1]);
      if (!isValidEntityId(id)) {
        return jsonResponse({ ok: false, error: "无效的流水 ID" }, 400);
      }
      const res = await store.undoFridgeLog(id);
      return jsonResponse({ ok: true, ...res });
    }

    const fridgeLogMatch = pathname.match(/^\/api\/fridge\/logs\/([^/]+)$/);
    if (fridgeLogMatch && method === "DELETE") {
      const id = decodeURIComponent(fridgeLogMatch[1]);
      if (!isValidEntityId(id)) {
        return jsonResponse({ ok: false, error: "无效的流水 ID" }, 400);
      }
      const res = await store.deleteFridgeLog(id);
      return jsonResponse({ ok: true, ...res });
    }

    if (method === "GET" && pathname === "/api/export") {
      const includeImages = url.searchParams.get("includeImages") !== "0";
      const rawOffset = url.searchParams.get("offset");
      const rawLimit = url.searchParams.get("limit");
      const offset = rawOffset !== null ? Number(rawOffset) : null;
      const limit = rawLimit !== null ? Number(rawLimit) : null;
      const backup = await store.exportBackup({ includeImages, offset, limit });
      return jsonResponse({ ok: true, ...backup });
    }

    if (method === "POST" && pathname === "/api/import") {
      const body = await readJsonBody(request);
      const strategy = body?.strategy === "replace" ? "replace" : "merge";
      const payload =
        body?.backup && typeof body.backup === "object" ? body.backup : body;
      const res = await store.importBackup(payload, { strategy });
      return jsonResponse({ ok: true, ...res });
    }

    return jsonResponse({ ok: false, error: "未找到对应接口" }, 404);
  } catch (err) {
    const status = err?.status && err.status >= 400 && err.status < 600 ? err.status : 500;
    return jsonResponse(
      { ok: false, error: err?.message || "服务开小差啦，请稍后再试" },
      status
    );
  }
}
