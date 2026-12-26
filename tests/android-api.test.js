import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { prepare } from "../android/prepare.mjs";

// Run the modules as packaged for WebView, with an in-memory implementation
// of the native interface. No user database or network connection is needed.
const dir = await mkdtemp(path.join(tmpdir(), "ameibao-apk-test-"));
const photo = await readFile(new URL("../public/icons/icon-192.png", import.meta.url));
let local, api, buildImageUrl;
before(async () => {
  await prepare(dir);
  await writeFile(path.join(dir, "package.json"), '{"type":"module"}');
  local = await import(pathToFileURL(path.join(dir, "android/local-api.js")));
  ({ api, buildImageUrl } = await import(pathToFileURL(path.join(dir, "js/api.js"))));
});
after(async () => {
  if (path.dirname(dir) === path.resolve(tmpdir()) && path.basename(dir).startsWith("ameibao-apk-test-")) {
    await rm(dir, { recursive: true, force: true });
  }
});

function phone(t) {
  const files = new Map();
  const prefs = new Map();
  const bridge = {
    // WebView maps a null Java String to JS undefined on a missing row.
    read: path => files.get(path),
    list: dir => JSON.stringify([...files.keys()].filter(p => path.posix.dirname(p) === dir)
      .map(p => path.posix.basename(p))),
    commit(json) {
      for (const change of JSON.parse(json)) {
        if (change.delete) files.delete(change.path);
        else files.set(change.path, change.contentUtf8 ?? change.contentBase64);
      }
      return true;
    },
    sha256: encoded => createHash("sha256").update(Buffer.from(encoded, "base64")).digest("hex")
  };
  const globals = {
    window: globalThis,
    navigator: {},
    location: new URL("https://kitchen.test/"),
    KitchenNative: bridge,
    localStorage: {
      getItem: key => prefs.get(key) ?? null,
      setItem: (key, data) => prefs.set(key, data),
      removeItem: key => prefs.delete(key)
    },
    fetch: () => assert.fail("向外部服务器发出了请求")
  };
  for (const [key, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, writable: true, configurable: true });
    t.after(() => {
      if (old) Object.defineProperty(globalThis, key, old);
      else delete globalThis[key];
    });
  }
  return { files, bridge };
}

test("安卓离线包带齐木屋模块、角色图集和昼夜背景", async () => {
  const source = new URL("../public/room/", import.meta.url);
  const target = path.join(dir, "room");
  const room = await import(pathToFileURL(path.join(target, "room.js")));
  assert.equal(typeof room.createCabin, "function");
  const names = await readdir(source);
  assert.deepEqual((await readdir(target)).sort(), names.sort());
  for (const name of names) {
    assert.deepEqual(await readFile(path.join(target, name)), await readFile(new URL(name, source)), name);
  }
  for (const file of ["lodge.webp", "lodge-tall.webp", "morning-wide.webp", "morning-tall.webp",
    "ameibao.webp", "daily.webp", "icebox.webp"]) {
    assert.ok(names.includes(file), file);
  }
});

test("安卓空库首次设密，缺失值在 undefined 和 null 间切换也能重启解锁", async t => {
  const { bridge, files } = phone(t);
  const family = randomUUID();
  assert.equal(local.hasLocalPasswords(), false);
  await local.setupLocalPasswords(family);
  local.installLocalApi();
  assert.equal((await api.login(family)).role, "family");
  const empty = await api.bootstrap();
  assert.equal(empty.index.recipes.length, 0);
  assert.equal(empty.fridge.items.length, 0);
  assert.equal((await fetch(buildImageUrl("data/images/missing.png"))).status, 404);
  const { recipe } = await api.createRecipe({ title: "本机菜谱" });
  await api.logout();

  bridge.read = path => files.get(path) ?? null;
  local.installLocalApi();
  assert.equal(local.hasLocalPasswords(), true);
  await assert.rejects(local.setupLocalPasswords(randomUUID()));
  await api.login(family);
  assert.equal((await api.getRecipe(recipe.id)).recipe.title, "本机菜谱");
});

test("安卓已有密码记录损坏时保留原记录，不进入首次设密", async t => {
  const { files } = phone(t);
  files.set(".local-auth.json", "{broken");
  assert.equal(local.hasLocalPasswords(), true);
  await assert.rejects(local.setupLocalPasswords(randomUUID()));
  local.installLocalApi();
  await assert.rejects(api.login(randomUUID()), /本机密码记录/);
  assert.equal(files.get(".local-auth.json"), "{broken");
});

test("安卓本地权限、访客隔离及密码更新后旧会话失效", async t => {
  const { files } = phone(t);
  const family = randomUUID(), guest = randomUUID();
  assert.equal(local.hasLocalPasswords(), false);
  await assert.rejects(local.setupLocalPasswords(family, family));
  await local.setupLocalPasswords(family, guest);
  assert.equal(local.hasLocalPasswords(), true);
  assert.ok(![...files.values()].some(data => data.includes(family) || data.includes(guest)));
  await assert.rejects(local.setupLocalPasswords(guest));
  local.installLocalApi();
  await assert.rejects(api.bootstrap(), { status: 401 });
  await assert.rejects(api.login("wrong"), { status: 401 });
  assert.equal((await api.login(family)).role, "family");
  await api.seedStarters();
  await api.logout();
  assert.equal((await api.login(guest)).role, "guest");
  const view = await api.bootstrap();
  assert.equal(view.index.recipes.length, 3);
  assert.equal(view.fridge.items.length, 0);
  await assert.rejects(api.createRecipe({ title: "访客" }), { status: 403 });
  await assert.rejects(api.exportBackup(), { status: 403 });
  await assert.rejects(local.changeLocalPasswords(guest, guest));
  const next = randomUUID();
  await local.changeLocalPasswords(family, next);
  assert.equal((await api.checkAuth()).authenticated, false);
  await assert.rejects(api.login(guest), { status: 401 });
  assert.equal((await api.login(next)).guestEnabled, false);
  assert.ok((await api.bootstrap()).fridge.items.length > 0);
});

test("安卓断网写入、重启、并发修改和带图备份恢复", async t => {
  const { files, bridge } = phone(t);
  const family = randomUUID();
  await local.setupLocalPasswords(family);
  local.installLocalApi();
  await api.login(family);
  const { cursor } = await api.bootstrap();
  assert.equal(await api.bootstrap(cursor), null);
  const { recipe } = await api.createRecipe({
    title: "番茄牛腩", imageBase64: photo.toString("base64"), imageExt: "png"
  });
  assert.equal((await api.bootstrap(cursor)).index.recipes[0].title, recipe.title);
  await api.addWishlist(recipe.id, "周末做");
  await Promise.all(["厨房纸", "牛奶"].map(text => api.mutateCustomItem({ action: "add", text })));
  await api.createSourcing({ name: "番茄", channel: "菜场" });
  const { item } = await api.createFridgeItem({ name: "牛腩", zone: "freezer", grams: 500 });
  await api.consumeFridgeItem({ id: item.id, action: "eat", grams: 200 });
  const commit = bridge.commit;
  bridge.commit = () => false;
  await assert.rejects(api.deleteRecipe(recipe.id), { status: 500 });
  bridge.commit = commit;
  local.installLocalApi();
  assert.equal((await api.checkAuth()).authenticated, true);
  assert.equal((await api.getRecipe(recipe.id)).recipe.title, recipe.title);
  const image = await fetch(buildImageUrl(recipe.imagePath));
  assert.equal(image.headers.get("Content-Type"), "image/png");
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), photo);
  const backup = await api.exportFullBackupSmart();
  await api.deleteRecipe(recipe.id);
  assert.equal(files.has(recipe.imagePath), false);
  for (const name of files.keys()) if (name.startsWith("data/")) files.delete(name);
  await api.importFullBackupSmart(backup, "replace");
  const restored = await api.bootstrap();
  assert.equal(restored.wishlist.items[0].note, "周末做");
  assert.equal(restored.wishlist.customItems.length, 2);
  assert.equal(restored.sourcing.items[0].name, "番茄");
  assert.equal(restored.fridge.items[0].grams, 300);
  assert.equal((await api.getFridgeLedger()).logsPage.total, 1);
  assert.equal(files.get(recipe.imagePath), photo.toString("base64"));
});

test("手选插画随备份、旧版编辑和出库撤回保留，恢复自动时去掉编号", async t => {
  phone(t);
  const family = randomUUID();
  await local.setupLocalPasswords(family);
  local.installLocalApi();
  await api.login(family);
  const { recipe } = await api.createRecipe({ title: "妈妈的拿手菜", coverId: "wonton" });
  const { item } = await api.createFridgeItem({ name: "小点心", iconId: "cake", grams: 200 });
  const source = await api.createSourcing({ name: "店里招牌", iconId: "salmon" });
  await api.updateRecipe(recipe.id, { title: "私房菜" });
  await api.updateFridgeItem(item.id, { name: item.name, grams: 150 });
  await api.updateSourcing(source.item.id, { name: "招牌" });
  const backup = await api.exportFullBackupSmart();
  assert.equal(backup.recipes[0].coverId, "wonton");
  await api.importFullBackupSmart(backup, "replace");
  const data = await api.bootstrap();
  assert.equal(data.index.recipes[0].coverId, "wonton");
  assert.equal(data.fridge.items[0].iconId, "cake");
  assert.equal(data.sourcing.items[0].iconId, "salmon");
  await api.consumeFridgeItem({ id: item.id, action: "eat" });
  const log = (await api.getFridgeLedger()).logsPage.items[0];
  assert.equal(log.iconId, "cake");
  await api.undoFridgeLog(log.id);
  assert.equal((await api.bootstrap()).fridge.items[0].iconId, "cake");
  await api.updateRecipe(recipe.id, { title: recipe.title, coverId: null });
  await api.updateSourcing(source.item.id, { name: "招牌", iconId: null });
  await api.updateFridgeItem(item.id, { name: item.name, iconId: null });
  const cleared = await api.exportFullBackupSmart();
  assert.ok(!("coverId" in cleared.recipes[0]));
  assert.ok(!("iconId" in cleared.fridge.items[0]));
  assert.ok(!("iconId" in cleared.sourcing.items[0]));
  cleared.recipes[0].coverId = "../bad";
  cleared.fridge.items[0].iconId = "constructor";
  await api.importFullBackupSmart(cleared, "replace");
  assert.ok(!("coverId" in (await api.getRecipe(recipe.id)).recipe));
  assert.ok(!("iconId" in (await api.bootstrap()).fridge.items[0]));
});

test("安卓版仅通过原生识别接口请求模型及图片，校验摘要、去重与撤销", async t => {
  const { bridge, files } = phone(t);
  const user = randomUUID(), apiKey = randomUUID();
  await local.setupLocalPasswords(user);
  local.installLocalApi();
  await api.login(user);
  const baseUrl = "https://vision.test/v1";
  const calls = [];
  bridge.requestVision = (url, json, id) => {
    const options = JSON.parse(json);
    calls.push({ url, options });
    const items = [{ name: "番茄", count: 2, grams: 250, spec: "250g", zone: "chiller", review: false }];
    const response = options.method === "GET" ? { data: [{ id: "vision" }] } :
      { choices: [{ message: { content: JSON.stringify({ items }) } }] };
    queueMicrotask(() => window.onVisionResponse(id, 200, JSON.stringify(response)));
  };
  assert.equal((await api.visionModels({ baseUrl, apiKey })).models[0].id, "vision");
  await api.saveVisionSettings({ baseUrl, apiKey, model: "vision" });
  const recognize = () => api.recognizeFridgePhoto("in", photo.toString("base64"));
  const { items, hash } = await recognize();
  assert.equal(hash, createHash("sha256").update(photo).digest("hex"));
  assert.equal(calls[1].options.headers.Authorization, `Bearer ${apiKey}`);
  assert.deepEqual(calls.map(c => c.url), [baseUrl + "/models", baseUrl + "/chat/completions"]);
  const result = await api.confirmFridgeScan("in", [hash], items);
  assert.equal(result.count, 2);
  await assert.rejects(recognize(), { status: 409 });
  assert.equal(calls.length, 2);
  assert.equal((await api.undoFridgeScan(result.batch)).fridge.items.length, 0);
  assert.ok(!JSON.stringify(await api.exportBackup()).includes(apiKey));
  assert.ok(![...files.values()].some(data => data.includes(photo.toString("base64"))));
});
