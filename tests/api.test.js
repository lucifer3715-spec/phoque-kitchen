import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createLocalStore } from "../server/local-store.js";
import { handleApiRequest } from "../server/router.js";

function makeReq(urlPath, { method = "GET", body = null, token = "", headers = {} } = {}) {
  const reqHeaders = new Headers({
    Host: "127.0.0.1:8788",
    ...headers
  });
  if (token) reqHeaders.set("Authorization", `Bearer ${token}`);
  if (body !== null) reqHeaders.set("Content-Type", "application/json");
  return new Request(`http://127.0.0.1:8788${urlPath}`, {
    method,
    headers: reqHeaders,
    body: body !== null ? JSON.stringify(body) : undefined
  });
}

async function callApi(store, env, urlPath, opts = {}) {
  const res = await handleApiRequest({ request: makeReq(urlPath, opts), env }, store);
  const contentType = res.headers.get("Content-Type") || "";
  const data = contentType.includes("application/json") ? await res.json() : await res.arrayBuffer();
  return { status: res.status, data, headers: res.headers };
}

test("end-to-end kitchen API: recipes, pantry ghost cleanup, sourcing CRUD, guest RBAC, and image backup/restore", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "ameibao-api-test-"));
  const tmpRestoreDir = await fs.mkdtemp(path.join(os.tmpdir(), "ameibao-restore-test-"));
  try {
    const store = createLocalStore(tmpDir);
    const env = {
      KITCHEN_PASSWORD: "family-pass",
      GUEST_PASSWORD: "guest-pass",
      AUTH_SECRET: "test-hmac-secret-value-123456"
    };

    // 1. Login as family
    const loginRes = await callApi(store, env, "/api/auth/login", {
      method: "POST",
      body: { passcode: "family-pass" }
    });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.data.role, "family");
    const familyToken = loginRes.data.token;

    // 2. Updating nonexistent recipe must return 404
    const missingPut = await callApi(store, env, "/api/recipes/rec_missing_123", {
      method: "PUT",
      token: familyToken,
      body: { title: "不存在的菜" }
    });
    assert.equal(missingPut.status, 404);

    // 3. Create a recipe with a base64 image
    const sampleImgBase64 = Buffer.from("fake-jpeg-binary-data-123").toString("base64");
    const createRes = await callApi(store, env, "/api/recipes", {
      method: "POST",
      token: familyToken,
      body: {
        title: "番茄牛腩",
        tags: ["肉菜"],
        mainIngredients: [
          { name: "牛腩", amount: "600g" },
          { name: "西红柿", amount: "2个" }
        ],
        seasonings: [{ name: "蒜瓣", amount: "4瓣" }],
        steps: ["切块", "慢炖"],
        imageBase64: sampleImgBase64,
        imageExt: "jpg"
      }
    });
    assert.equal(createRes.status, 201);
    const recipeId = createRes.data.recipe.id;
    assert.ok(createRes.data.recipe.imagePath);

    // 4. Add to wishlist, check pantry key, then cook -> ghost checked key must be pruned!
    await callApi(store, env, "/api/wishlist/add", {
      method: "POST",
      token: familyToken,
      body: { recipeId, note: "周末吃" }
    });
    const checkRes = await callApi(store, env, "/api/wishlist/check-pantry", {
      method: "POST",
      token: familyToken,
      body: { key: "main:牛腩", checked: true }
    });
    assert.equal(checkRes.data.wishlist.checkedIngredients["main:牛腩"], true);

    // Add custom item and check it, then test atomic clearAllChecked
    const customRes = await callApi(store, env, "/api/wishlist/custom-item", {
      method: "POST",
      token: familyToken,
      body: { action: "add", text: "厨房纸" }
    });
    const customId = customRes.data.wishlist.customItems[0].id;
    await callApi(store, env, "/api/wishlist/custom-item", {
      method: "POST",
      token: familyToken,
      body: { action: "toggle", id: customId }
    });
    const clearAllRes = await callApi(store, env, "/api/wishlist/check-pantry", {
      method: "POST",
      token: familyToken,
      body: { clearAllChecked: true }
    });
    assert.deepEqual(clearAllRes.data.wishlist.checkedIngredients, {});
    assert.equal(clearAllRes.data.wishlist.customItems.length, 0);

    // Add multiple custom items and test atomic check-pantry removeCustomIds + removeMany
    await callApi(store, env, "/api/wishlist/check-pantry", {
      method: "POST",
      token: familyToken,
      body: { updates: { "main:牛腩": true } }
    });
    const cAdd1 = await callApi(store, env, "/api/wishlist/custom-item", {
      method: "POST",
      token: familyToken,
      body: { action: "add", text: "牛腱子（山姆会员店·MM）" }
    });
    const cAdd2 = await callApi(store, env, "/api/wishlist/custom-item", {
      method: "POST",
      token: familyToken,
      body: { action: "add", text: "洗洁精" }
    });
    const cAdd3 = await callApi(store, env, "/api/wishlist/custom-item", {
      method: "POST",
      token: familyToken,
      body: { action: "add", text: "贝贝南瓜（盒马）" }
    });
    const cIds = cAdd3.data.wishlist.customItems.map((c) => c.id);
    assert.equal(cAdd1.status, 200);
    assert.equal(cAdd2.status, 200);
    assert.equal(cIds.length, 3);

    const atomicImportClear = await callApi(store, env, "/api/wishlist/check-pantry", {
      method: "POST",
      token: familyToken,
      body: {
        updates: { "main:牛腩": false },
        removeCustomIds: [cIds[0]]
      }
    });
    assert.equal(atomicImportClear.status, 200);
    assert.equal(atomicImportClear.data.wishlist.checkedIngredients["main:牛腩"], undefined);
    assert.deepEqual(
      atomicImportClear.data.wishlist.customItems.map((c) => c.id),
      [cIds[1], cIds[2]]
    );

    const removeManyRes = await callApi(store, env, "/api/wishlist/custom-item", {
      method: "POST",
      token: familyToken,
      body: { action: "removeMany", ids: [cIds[1], cIds[2]] }
    });
    assert.equal(removeManyRes.status, 200);
    assert.equal(removeManyRes.data.wishlist.customItems.length, 0);

    // Re-check and cook dish -> checkedIngredients should be pruned automatically
    await callApi(store, env, "/api/wishlist/check-pantry", {
      method: "POST",
      token: familyToken,
      body: { key: "main:牛腩", checked: true }
    });
    const cookRes = await callApi(store, env, "/api/wishlist/cook", {
      method: "POST",
      token: familyToken,
      body: { recipeId }
    });
    assert.equal(cookRes.status, 200);
    assert.equal(cookRes.data.wishlist.feedCount, 1);
    assert.equal(cookRes.data.wishlist.checkedIngredients["main:牛腩"], undefined);
    assert.ok(cookRes.data.index.recipes[0].lastCookedAt);

    // 5. Sourcing CRUD with custom tags
    const srcCreate = await callApi(store, env, "/api/sourcing", {
      method: "POST",
      token: familyToken,
      body: {
        name: "牛腩",
        category: "main",
        channel: "山姆会员店",
        shopOrBrand: "MM 谷饲牛腩",
        priceNote: "99元/1.5kg",
        rating: "must",
        tags: ["冷冻耐囤", "凑单顺手买"],
        note: "肥瘦刚好"
      }
    });
    assert.equal(srcCreate.status, 201);
    assert.deepEqual(srcCreate.data.item.tags, ["冷冻耐囤", "凑单顺手买"]);
    const srcId = srcCreate.data.item.id;
    const srcUpdate = await callApi(store, env, `/api/sourcing/${srcId}`, {
      method: "PUT",
      token: familyToken,
      body: {
        name: "牛腩",
        category: "main",
        channel: "盒马",
        rating: "good",
        tags: ["当日达"]
      }
    });
    assert.equal(srcUpdate.status, 200);
    assert.equal(srcUpdate.data.item.channel, "盒马");
    assert.deepEqual(srcUpdate.data.item.tags, ["当日达"]);

    // 5b. Fridge inventory CRUD, partial consume, discard, undo, and batch deduct
    const frgCreate = await callApi(store, env, "/api/fridge/items", {
      method: "POST",
      token: familyToken,
      body: {
        name: "卤牛腱子",
        zone: "freezer",
        prepType: "cooked",
        weightText: "800g",
        quantityNote: "2大块"
      }
    });
    assert.equal(frgCreate.status, 201);
    const frgBeefId = frgCreate.data.item.id;
    assert.equal(frgCreate.data.item.grams, 800);
    assert.equal(frgCreate.data.item.foodGroup, "red_meat");

    // Partial consume 300g -> 500g remains + 1 eat log in ledger
    const frgPartial = await callApi(store, env, "/api/fridge/consume", {
      method: "POST",
      token: familyToken,
      body: { id: frgBeefId, action: "eat", grams: 300, recipeTitle: "凉拌牛腱" }
    });
    assert.equal(frgPartial.status, 200);
    assert.equal(frgPartial.data.fridge.version, 2);
    assert.equal(frgPartial.data.fridge.items.length, 1);
    assert.equal(frgPartial.data.fridge.items[0].grams, 500);
    assert.equal(frgPartial.data.fridge.logs, undefined);
    assert.equal(frgPartial.data.log.grams, 300);

    // Consume remaining -> item cleared from stock + 2nd eat log
    const frgFinish = await callApi(store, env, "/api/fridge/consume", {
      method: "POST",
      token: familyToken,
      body: { id: frgBeefId, action: "eat", clearAll: true }
    });
    assert.equal(frgFinish.status, 200);
    assert.equal(frgFinish.data.fridge.items.length, 0);
    const finishLogId = frgFinish.data.log.id;

    const ledgerBeforeUndo = await callApi(store, env, "/api/fridge/ledger?days=30&limit=10", {
      token: familyToken
    });
    assert.equal(ledgerBeforeUndo.status, 200);
    assert.equal(ledgerBeforeUndo.data.logsPage.total, 2);

    // Undo second consumption -> restores 500g item back to fridge
    const frgUndo = await callApi(store, env, `/api/fridge/logs/${finishLogId}/undo`, {
      method: "POST",
      token: familyToken,
      body: {}
    });
    assert.equal(frgUndo.status, 200);
    assert.equal(frgUndo.data.fridge.items.length, 1);
    assert.equal(frgUndo.data.fridge.items[0].grams, 500);

    // Add spinach, mark discard, verify ledger keeps both eat and discard
    const frgSpinach = await callApi(store, env, "/api/fridge/items", {
      method: "POST",
      token: familyToken,
      body: { name: "菠菜", zone: "chiller", weightText: "300g" }
    });
    const spinachId = frgSpinach.data.item.id;
    const frgDiscard = await callApi(store, env, "/api/fridge/consume", {
      method: "POST",
      token: familyToken,
      body: { id: spinachId, action: "discard", clearAll: true }
    });
    assert.equal(frgDiscard.status, 200);
    assert.equal(frgDiscard.data.log.action, "discard");

    // Test batch consume
    const frgBatch = await callApi(store, env, "/api/fridge/consume-batch", {
      method: "POST",
      token: familyToken,
      body: {
        recipeTitle: "番茄牛腩",
        entries: [{ id: frgBeefId, action: "eat", grams: 200 }]
      }
    });
    assert.equal(frgBatch.status, 200);
    assert.equal(frgBatch.data.fridge.items[0].grams, 300);

    // Verify ledger pagination, action filter, and keyword search
    const ledgerAll = await callApi(store, env, "/api/fridge/ledger?days=30&offset=0&limit=2", {
      token: familyToken
    });
    assert.equal(ledgerAll.status, 200);
    assert.equal(ledgerAll.data.logsPage.total, 3);
    assert.equal(ledgerAll.data.logsPage.items.length, 2);
    assert.equal(ledgerAll.data.logsPage.hasMore, true);
    assert.equal(ledgerAll.data.stats.eatCount, 2);
    assert.equal(ledgerAll.data.stats.discardCount, 1);

    const ledgerDiscard = await callApi(
      store,
      env,
      "/api/fridge/ledger?days=30&action=discard&q=%E8%8F%A0%E8%8F%9C",
      { token: familyToken }
    );
    assert.equal(ledgerDiscard.status, 200);
    assert.equal(ledgerDiscard.data.logsPage.total, 1);
    assert.equal(ledgerDiscard.data.logsPage.items[0].name, "菠菜");

    // Test batch add to fridge
    const frgBatchAdd = await callApi(store, env, "/api/fridge/items-batch", {
      method: "POST",
      token: familyToken,
      body: {
        items: [
          { name: "土豆", zone: "pantry", grams: 500 },
          { name: "胡萝卜", zone: "chiller", grams: 250 }
        ]
      }
    });
    assert.equal(frgBatchAdd.status, 201);
    assert.equal(frgBatchAdd.data.addedCount, 2);
    assert.equal(frgBatchAdd.data.fridge.items.length, 3);

    // 6. Guest login & strict read-only isolation
    const guestLogin = await callApi(store, env, "/api/auth/login", {
      method: "POST",
      body: { passcode: "guest-pass" }
    });
    assert.equal(guestLogin.status, 200);
    assert.equal(guestLogin.data.role, "guest");
    const guestToken = guestLogin.data.token;

    // Guest bootstrap hides private wishlist AND fridge inventory
    const guestBoot = await callApi(store, env, "/api/bootstrap", { token: guestToken });
    assert.equal(guestBoot.status, 200);
    assert.equal(guestBoot.data.role, "guest");
    assert.equal(guestBoot.data.index.recipes.length, 1);
    assert.equal(guestBoot.data.sourcing.items.length, 1);
    assert.equal(guestBoot.data.wishlist.feedCount, 0);
    assert.equal(guestBoot.data.fridge.items.length, 0);

    // Guest can read recipe detail & image
    const guestRecipe = await callApi(store, env, `/api/recipes/${recipeId}`, { token: guestToken });
    assert.equal(guestRecipe.status, 200);
    const guestImg = await callApi(
      store,
      env,
      `/api/image?path=${encodeURIComponent(createRes.data.recipe.imagePath)}`,
      { token: guestToken }
    );
    assert.equal(guestImg.status, 200);

    // Guest cannot access ledger, write, delete, seed, export, or import
    for (const [m, p, b] of [
      ["GET", "/api/fridge/ledger", null],
      ["POST", "/api/recipes", { title: "hack" }],
      ["PUT", `/api/recipes/${recipeId}`, { title: "hack" }],
      ["DELETE", `/api/recipes/${recipeId}`, null],
      ["POST", "/api/wishlist/add", { recipeId }],
      ["POST", "/api/sourcing", { name: "盐" }],
      ["DELETE", `/api/sourcing/${srcId}`, null],
      ["POST", "/api/fridge/items", { name: "牛肉" }],
      ["POST", "/api/fridge/items-batch", { items: [{ name: "牛肉" }] }],
      ["PUT", `/api/fridge/items/${frgBeefId}`, { name: "牛肉" }],
      ["DELETE", `/api/fridge/items/${frgBeefId}`, null],
      ["POST", "/api/fridge/consume", { id: frgBeefId, clearAll: true }],
      ["POST", "/api/fridge/consume-batch", { entries: [] }],
      ["POST", `/api/fridge/logs/${finishLogId}/undo`, {}],
      ["DELETE", `/api/fridge/logs/${finishLogId}`, null],
      ["POST", "/api/seed", {}],
      ["GET", "/api/export", null],
      ["POST", "/api/import", { recipes: [] }]
    ]) {
      const blocked = await callApi(store, env, p, { method: m, token: guestToken, body: b });
      assert.equal(blocked.status, 403, `Expected 403 for guest ${m} ${p}`);
    }

    // 7. Export full backup including images & restore into a brand new store
    const exportRes = await callApi(store, env, "/api/export?includeImages=1", {
      token: familyToken
    });
    assert.equal(exportRes.status, 200);
    assert.equal(exportRes.data.version, 2);
    assert.equal(exportRes.data.recipes.length, 1);
    assert.equal(exportRes.data.fridge.logs.length, 3);
    assert.equal(
      exportRes.data.images[createRes.data.recipe.imagePath].base64,
      sampleImgBase64
    );

    const restoreStore = createLocalStore(tmpRestoreDir);
    const importRes = await callApi(restoreStore, env, "/api/import", {
      method: "POST",
      token: familyToken,
      body: { backup: exportRes.data, strategy: "merge" }
    });
    assert.equal(importRes.status, 200);
    assert.equal(importRes.data.importedRecipes, 1);
    assert.equal(importRes.data.importedImages, 1);
    assert.equal(importRes.data.sourcing.items[0].tags[0], "当日达");
    assert.equal(importRes.data.fridge.items.length, 3);
    assert.equal(importRes.data.fridge.items.find((x) => x.id === frgBeefId)?.grams, 300);
    assert.equal(importRes.data.importedFridgeLogs, 3);

    const restoredLedger = await callApi(restoreStore, env, "/api/fridge/ledger?days=0", {
      token: familyToken
    });
    assert.equal(restoredLedger.status, 200);
    assert.equal(restoredLedger.data.logsPage.total, 3);

    const restoredImg = await restoreStore.readImage(createRes.data.recipe.imagePath);
    assert.equal(Buffer.from(restoredImg.bytes).toString("base64"), sampleImgBase64);

    // 7b. Paginated export & partial chunk import & invalid base64 validation
    const createSecond = await callApi(store, env, "/api/recipes", {
      method: "POST",
      token: familyToken,
      body: { title: "第二道测试菜", mainIngredients: [{ name: "土豆", amount: "2个" }] }
    });
    assert.equal(createSecond.status, 201);

    const page0 = await callApi(store, env, "/api/export?includeImages=1&offset=0&limit=1", {
      token: familyToken
    });
    assert.equal(page0.status, 200);
    assert.equal(page0.data.totalRecipes, 2);
    assert.equal(page0.data.hasMore, true);
    assert.equal(page0.data.recipes.length, 1);
    assert.ok(page0.data.sourcing);

    const page1 = await callApi(store, env, "/api/export?includeImages=1&offset=1&limit=1", {
      token: familyToken
    });
    assert.equal(page1.status, 200);
    assert.equal(page1.data.hasMore, false);
    assert.equal(page1.data.recipes.length, 1);
    assert.equal(page1.data.sourcing, undefined);

    const partialImport = await callApi(restoreStore, env, "/api/import", {
      method: "POST",
      token: familyToken,
      body: { backup: { recipes: page0.data.recipes }, strategy: "merge" }
    });
    assert.equal(partialImport.status, 200);
    assert.equal(partialImport.data.sourcing.items.length, 1);

    const badImgRes = await callApi(store, env, "/api/recipes", {
      method: "POST",
      token: familyToken,
      body: { title: "坏图菜谱", imageBase64: "not-valid-base64!@#$" }
    });
    assert.equal(badImgRes.status, 400);

    // 8. Login rate limiting check (8 failures -> 9th returns 429)
    const rateIp = "198.51.100.88";
    for (let i = 0; i < 8; i += 1) {
      const fail = await callApi(store, env, "/api/auth/login", {
        method: "POST",
        headers: { "X-Forwarded-For": rateIp },
        body: { passcode: "bad-pass" }
      });
      assert.equal(fail.status, 401);
    }
    const lockedOut = await callApi(store, env, "/api/auth/login", {
      method: "POST",
      headers: { "X-Forwarded-For": rateIp },
      body: { passcode: "family-pass" }
    });
    assert.equal(lockedOut.status, 429);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
    await fs.rm(tmpRestoreDir, { recursive: true, force: true });
  }
});

test("two devices receive only changed kitchen sections and never double-count an order", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "ameibao-two-devices-"));
  try {
    const store = createLocalStore(tmpDir);
    const env = {
      KITCHEN_PASSWORD: "family-test",
      GUEST_PASSWORD: "visitor-test",
      AUTH_SECRET: "test-only-local-kitchen-for-two"
    };
    const login = async (passcode) => (await callApi(store, env, "/api/auth/login", {
      method: "POST", body: { passcode }
    })).data.token;
    const token = await login(env.KITCHEN_PASSWORD);
    const guest = await login(env.GUEST_PASSWORD);
    const post = (route, body) => callApi(store, env, `/api/${route}`, { token, method: "POST", body });
    const refresh = (cursor = "", viewer = token, target = store) =>
      callApi(target, env, `/api/bootstrap?since=${cursor}`, { token: viewer });
    const created = await post("recipes", {
      title: "番茄蛋", mainIngredients: [{ name: "鸡蛋", amount: "3个" }], steps: ["炒蛋"]
    });
    const { id, updatedAt } = created.data.recipe;
    const initial = (await refresh()).data;
    const guestInitial = (await refresh("", guest)).data;
    assert.ok(initial.cursor);
    assert.equal((await refresh(initial.cursor)).status, 204);
    await post("wishlist/add", { recipeId: id, note: "少油" });
    await post("wishlist/add", { recipeId: id });
    const order = (await refresh(initial.cursor)).data;
    assert.equal(order.wishlist.items[0].note, "少油");
    assert.equal(order.index, undefined);
    assert.equal(order.fridge, undefined);
    assert.equal(order.sourcing, undefined);
    assert.equal((await refresh(guestInitial.cursor, guest)).status, 204);
    const asGuest = (await refresh(order.cursor, guest)).data;
    assert.deepEqual(asGuest.wishlist.items, []);
    assert.equal(asGuest.wishlistRecipes, undefined);
    assert.equal((await refresh()).data.wishlistRecipes[0].mainIngredients[0].amount, "3个");

    const custom = await post("wishlist/custom-item", { action: "add", text: "牛奶一盒" });
    const check = { action: "toggle", id: custom.data.wishlist.customItems[0].id, checked: true };
    await post("wishlist/custom-item", check);
    await post("wishlist/custom-item", check);
    assert.equal((await refresh(order.cursor)).data.wishlist.customItems[0].checked, true);
    const update = (title) => callApi(store, env, `/api/recipes/${id}`, {
      token, method: "PUT", body: { title, expectedUpdatedAt: updatedAt, steps: ["炒匀"] }
    });
    assert.equal((await update("新做法")).status, 200);
    assert.equal((await update("旧做法")).status, 409);
    const updated = (await refresh(order.cursor)).data;
    assert.equal(updated.index.recipes[0].title, "新做法");
    assert.equal(updated.wishlist.items[0].title, "新做法");
    const mark = () => post("wishlist/cook", { recipeId: id, addedAt: order.wishlist.items[0].addedAt });
    const results = await Promise.all([mark(), mark()]);
    assert.deepEqual(results.map((result) => result.status).sort(), [200, 409]);
    const cooked = (await refresh(updated.cursor)).data;
    assert.equal(cooked.wishlist.feedCount, 1);
    assert.equal(cooked.index.recipes[0].cookCount, 1);
    assert.equal((await refresh(cooked.cursor)).status, 204);
    const restart = (await refresh(cooked.cursor, token, createLocalStore(tmpDir))).data;
    assert.ok(restart.fridge && restart.index && restart.wishlist && restart.sourcing);
    assert.notEqual(restart.cursor, cooked.cursor);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      srv.close(() => resolve(addr.port));
    });
    srv.on("error", reject);
  });
}

test("dev-server negotiates gzip and ETags and uses the direct client address when TRUST_PROXY is disabled", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "ameibao-devsrv-test-"));
  const port = await getFreePort();
  const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const child = spawn(process.execPath, ["dev-server.mjs"], {
    cwd: projectRoot,
    env: {
      ...process.env,
      HOST: "127.0.0.1",
      PORT: String(port),
      DATA_DIR: tmpDir,
      KITCHEN_PASSWORD: "real-family-pass",
      AUTH_SECRET: "test-dev-server-secret-123456",
      TRUST_PROXY: "0"
    },
    stdio: ["ignore", "pipe", "pipe"]
  });

  try {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("dev-server startup timeout")), 5000);
      child.stdout.on("data", (chunk) => {
        if (chunk.toString("utf-8").includes("服务已启动")) {
          clearTimeout(timeout);
          resolve();
        }
      });
      child.on("error", (err) => {
        clearTimeout(timeout);
        reject(err);
      });
      child.on("exit", (code) => {
        clearTimeout(timeout);
        reject(new Error(`dev-server exited unexpectedly with code ${code}`));
      });
    });

    const baseUrl = `http://127.0.0.1:${port}`;
    const share = new FormData();
    share.append("images", new Blob(["test"], { type: "image/png" }), "receipt.png");
    const fallback = await fetch(`${baseUrl}/share-in`, { method: "POST", body: share, redirect: "manual" });
    assert.equal(fallback.status, 303);
    assert.equal(fallback.headers.get("location"), "/?share-in=missing");
    assert.equal(fallback.headers.get("cache-control"), "no-store");

    const script = await fetch(`${baseUrl}/js/app.js`, { headers: { "Accept-Encoding": "gzip" } });
    assert.equal(script.headers.get("content-encoding"), "gzip");
    assert.equal(script.headers.get("vary"), "Accept-Encoding");
    const etag = script.headers.get("etag");
    assert.ok(etag);
    const bytes = await script.arrayBuffer();
    assert.ok(Number(script.headers.get("content-length")) < bytes.byteLength);
    const plain = await fetch(`${baseUrl}/js/app.js`, { headers: { "Accept-Encoding": "gzip;q=0" } });
    assert.equal(plain.headers.get("content-encoding"), null);
    assert.deepEqual(await plain.arrayBuffer(), bytes);
    const cached = await fetch(`${baseUrl}/js/app.js`, { headers: { "If-None-Match": etag } });
    assert.equal(cached.status, 304);
    assert.equal((await cached.arrayBuffer()).byteLength, 0);

    for (let i = 0; i < 8; i += 1) {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Forwarded-For": `198.51.100.${i + 10}`,
          "CF-Connecting-IP": `203.0.113.${i + 10}`
        },
        body: JSON.stringify({ passcode: "wrong-pass" })
      });
      assert.equal(res.status, 401);
    }

    // 9th attempt with yet another spoofed header must still get 429 from socket IP rate limiting
    const blocked = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": "192.0.2.99",
        "CF-Connecting-IP": "192.0.2.100"
      },
      body: JSON.stringify({ passcode: "real-family-pass" })
    });
    assert.equal(blocked.status, 429);
  } finally {
    child.kill();
    await new Promise((resolve) => child.once("exit", resolve));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test("v1 fridge.json and archive files auto-migrate cleanly to v2 hot/cold storage without double-counting", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "ameibao-migrate-test-"));
  try {
    const dataDir = path.join(tmpDir, "data");
    const archiveDir = path.join(dataDir, "fridge-archive");
    await fs.mkdir(archiveDir, { recursive: true });

    const nowIso = new Date().toISOString();
    const recentActed = new Date(Date.now() - 2 * 86_400_000).toISOString();
    const old2024Acted = "2024-06-15T10:00:00.000Z";

    // Write legacy v1 fridge.json with inline logs + archivedStats matching 2024 archive
    await fs.writeFile(
      path.join(dataDir, "fridge.json"),
      JSON.stringify(
        {
          version: 1,
          updatedAt: nowIso,
          items: [
            {
              id: "frg_v1_beef",
              name: "牛腩",
              zone: "freezer",
              prepType: "raw",
              foodGroup: "red_meat",
              grams: 500,
              storedAt: recentActed,
              freshDays: 90
            }
          ],
          logs: [
            {
              id: "flog_recent_1",
              itemId: "frg_old_tom",
              name: "番茄",
              foodGroup: "veg_fungi",
              prepType: "raw",
              zone: "chiller",
              action: "eat",
              grams: 300,
              storedAt: recentActed,
              actedAt: recentActed
            }
          ],
          archivedStats: {
            eatCount: 1,
            eatGrams: 400,
            discardCount: 0,
            discardGrams: 0,
            byGroup: { red_meat: { count: 1, grams: 400 } }
          }
        },
        null,
        2
      ),
      "utf-8"
    );

    await fs.writeFile(
      path.join(archiveDir, "2024.json"),
      JSON.stringify(
        {
          version: 1,
          year: "2024",
          logs: [
            {
              id: "flog_arc_2024",
              itemId: "frg_arc_item",
              name: "羊排",
              foodGroup: "red_meat",
              prepType: "raw",
              zone: "freezer",
              action: "eat",
              grams: 400,
              storedAt: old2024Acted,
              actedAt: old2024Acted
            }
          ]
        },
        null,
        2
      ),
      "utf-8"
    );

    const store = createLocalStore(tmpDir);
    const env = {
      KITCHEN_PASSWORD: "family-pass",
      AUTH_SECRET: "test-migrate-secret-123456"
    };
    const loginRes = await callApi(store, env, "/api/auth/login", {
      method: "POST",
      body: { passcode: "family-pass" }
    });
    const token = loginRes.data.token;

    const boot = await callApi(store, env, "/api/bootstrap", { token });
    assert.equal(boot.status, 200);
    assert.equal(boot.data.fridge.version, 2);
    assert.equal(boot.data.fridge.items.length, 1);
    assert.equal(boot.data.fridge.logs, undefined);

    // Check on-disk files after migration
    const diskFridge = JSON.parse(await fs.readFile(path.join(dataDir, "fridge.json"), "utf-8"));
    assert.equal(diskFridge.version, 2);
    assert.equal(diskFridge.logs, undefined);
    assert.equal(diskFridge.archivedStats, undefined);

    const archiveRemaining = await fs.readdir(archiveDir);
    assert.equal(archiveRemaining.length, 0);

    // Ledger days=0 must show exact total (1 recent + 1 from 2024 = 2, grams = 700, no double counting!)
    const ledgerAll = await callApi(store, env, "/api/fridge/ledger?days=0&limit=10", { token });
    assert.equal(ledgerAll.status, 200);
    assert.equal(ledgerAll.data.stats.eatCount, 2);
    assert.equal(ledgerAll.data.stats.eatGrams, 700);
    assert.equal(ledgerAll.data.logsPage.total, 2);
    assert.equal(ledgerAll.data.logsPage.allTimeTotal, 2);

    // Cross-year undo works cleanly on 2024 archived log
    const undo2024 = await callApi(store, env, "/api/fridge/logs/flog_arc_2024/undo", {
      method: "POST",
      token,
      body: {}
    });
    assert.equal(undo2024.status, 200);
    assert.equal(undo2024.data.fridge.items.length, 2);
    assert.ok(undo2024.data.fridge.items.some((i) => i.name === "羊排" && i.grams === 400));

    // Delete remaining log works
    const delRecent = await callApi(store, env, "/api/fridge/logs/flog_recent_1", {
      method: "DELETE",
      token
    });
    assert.equal(delRecent.status, 200);

    const ledgerEmpty = await callApi(store, env, "/api/fridge/ledger?days=0", { token });
    assert.equal(ledgerEmpty.status, 200);
    assert.equal(ledgerEmpty.data.logsPage.total, 0);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test("fridge same-zone same-name merging works for single save and batch save", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "ameibao-merge-test-"));
  try {
    const store = createLocalStore(tmpDir);
    const env = {
      KITCHEN_PASSWORD: "family-pass",
      AUTH_SECRET: "test-merge-secret-123456"
    };
    const loginRes = await callApi(store, env, "/api/auth/login", {
      method: "POST",
      body: { passcode: "family-pass" }
    });
    const token = loginRes.data.token;

    const first = await callApi(store, env, "/api/fridge/items", {
      method: "POST",
      token,
      body: { name: "西红柿", zone: "chiller", prepType: "raw", grams: 300 }
    });
    assert.equal(first.status, 201);
    const firstId = first.data.item.id;

    // Single save with mergeIntoId adds grams onto existing record
    const mergedSingle = await callApi(store, env, "/api/fridge/items", {
      method: "POST",
      token,
      body: { name: "番茄", zone: "chiller", prepType: "raw", grams: 250, mergeIntoId: firstId }
    });
    assert.equal(mergedSingle.status, 201);
    assert.equal(mergedSingle.data.merged, true);
    assert.equal(mergedSingle.data.fridge.items.length, 1);
    assert.equal(mergedSingle.data.fridge.items[0].grams, 550);

    // Batch save with mergeSameZone=true merges synonyms in same zone/prepType and creates new if different zone
    const mergedBatch = await callApi(store, env, "/api/fridge/items-batch", {
      method: "POST",
      token,
      body: {
        mergeSameZone: true,
        items: [
          { name: "番茄", zone: "chiller", prepType: "raw", grams: 200 },
          { name: "肥牛卷", zone: "freezer", prepType: "raw", grams: 500 },
          { name: "肥牛卷", zone: "freezer", prepType: "raw", grams: 300 }
        ]
      }
    });
    assert.equal(mergedBatch.status, 201);
    assert.equal(mergedBatch.data.createdCount, 1);
    assert.equal(mergedBatch.data.mergedCount, 2);
    assert.equal(mergedBatch.data.fridge.items.length, 2);
    assert.equal(
      mergedBatch.data.fridge.items.find((x) => x.id === firstId)?.grams,
      750
    );
    assert.equal(
      mergedBatch.data.fridge.items.find((x) => x.name === "肥牛卷")?.grams,
      800
    );
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
