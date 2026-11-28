import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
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

    // 5. Sourcing CRUD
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
        note: "肥瘦刚好"
      }
    });
    assert.equal(srcCreate.status, 201);
    const srcId = srcCreate.data.item.id;
    const srcUpdate = await callApi(store, env, `/api/sourcing/${srcId}`, {
      method: "PUT",
      token: familyToken,
      body: {
        name: "牛腩",
        category: "main",
        channel: "盒马",
        rating: "good"
      }
    });
    assert.equal(srcUpdate.status, 200);
    assert.equal(srcUpdate.data.item.channel, "盒马");

    // 6. Guest login & strict read-only isolation
    const guestLogin = await callApi(store, env, "/api/auth/login", {
      method: "POST",
      body: { passcode: "guest-pass" }
    });
    assert.equal(guestLogin.status, 200);
    assert.equal(guestLogin.data.role, "guest");
    const guestToken = guestLogin.data.token;

    // Guest bootstrap hides private wishlist history/feedCount but exposes recipes & sourcing
    const guestBoot = await callApi(store, env, "/api/bootstrap", { token: guestToken });
    assert.equal(guestBoot.status, 200);
    assert.equal(guestBoot.data.role, "guest");
    assert.equal(guestBoot.data.index.recipes.length, 1);
    assert.equal(guestBoot.data.sourcing.items.length, 1);
    assert.equal(guestBoot.data.wishlist.feedCount, 0);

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

    const restoredImg = await restoreStore.readImage(createRes.data.recipe.imagePath);
    assert.equal(Buffer.from(restoredImg.bytes).toString("base64"), sampleImgBase64);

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
