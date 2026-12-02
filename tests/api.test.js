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

    // Partial consume 300g -> 500g remains + 1 eat log
    const frgPartial = await callApi(store, env, "/api/fridge/consume", {
      method: "POST",
      token: familyToken,
      body: { id: frgBeefId, action: "eat", grams: 300, recipeTitle: "凉拌牛腱" }
    });
    assert.equal(frgPartial.status, 200);
    assert.equal(frgPartial.data.fridge.items.length, 1);
    assert.equal(frgPartial.data.fridge.items[0].grams, 500);
    assert.equal(frgPartial.data.fridge.logs[0].grams, 300);

    // Consume remaining -> item cleared from stock + 2nd eat log
    const frgFinish = await callApi(store, env, "/api/fridge/consume", {
      method: "POST",
      token: familyToken,
      body: { id: frgBeefId, action: "eat", clearAll: true }
    });
    assert.equal(frgFinish.status, 200);
    assert.equal(frgFinish.data.fridge.items.length, 0);
    assert.equal(frgFinish.data.fridge.logs.length, 2);
    const finishLogId = frgFinish.data.log.id;

    // Undo second consumption -> restores 500g item back to fridge
    const frgUndo = await callApi(store, env, `/api/fridge/logs/${finishLogId}/undo`, {
      method: "POST",
      token: familyToken,
      body: {}
    });
    assert.equal(frgUndo.status, 200);
    assert.equal(frgUndo.data.fridge.items.length, 1);
    assert.equal(frgUndo.data.fridge.items[0].grams, 500);
    assert.equal(frgUndo.data.fridge.logs.length, 1);

    // Add spinach, mark discard, verify logs keep both eat and discard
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
    assert.equal(frgDiscard.data.fridge.logs[0].action, "discard");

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

    // Guest bootstrap hides private wishlist AND fridge inventory/logs
    const guestBoot = await callApi(store, env, "/api/bootstrap", { token: guestToken });
    assert.equal(guestBoot.status, 200);
    assert.equal(guestBoot.data.role, "guest");
    assert.equal(guestBoot.data.index.recipes.length, 1);
    assert.equal(guestBoot.data.sourcing.items.length, 1);
    assert.equal(guestBoot.data.wishlist.feedCount, 0);
    assert.equal(guestBoot.data.fridge.items.length, 0);
    assert.equal(guestBoot.data.fridge.logs.length, 0);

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

    // Guest cannot write, delete, seed, export, or import
    for (const [m, p, b] of [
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
    assert.equal(importRes.data.fridge.logs.length, 3);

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

test("dev-server blocks spoofed X-Forwarded-For / CF-Connecting-IP when TRUST_PROXY is disabled", async () => {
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
