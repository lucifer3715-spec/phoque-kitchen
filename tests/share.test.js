import test from "node:test";
import assert from "node:assert/strict";
import { access, readFile, readdir } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { COVER_LABELS } from "../public/js/covers.js";
import { FOOD_SHEETS } from "../public/js/food-icons.js";

const workerScript = await readFile(new URL("../public/sw.js", import.meta.url), "utf8");
const manifest = JSON.parse(await readFile(new URL("../public/manifest.json", import.meta.url), "utf8"));
const target = manifest.share_target;
const origin = "https://kitchen.test";

test("离线安装能读到木屋日夜场景、全部食材图集和菜谱封面", async () => {
  const root = new URL("../public/", import.meta.url);
  let install, ready;
  const assets = new Set();
  const self = {
    addEventListener(type, handler) {
      if (type === "install") install = handler;
    },
    skipWaiting() {}
  };
  const caches = {
    async open() {
      return {
        async addAll(paths) {
          for (const path of paths) {
            await access(new URL(path.slice(1), root));
            assets.add(path);
          }
        }
      };
    }
  };
  runInNewContext(workerScript, { self, caches });
  install({ waitUntil(promise) { ready = promise; } });
  await ready;
  assert.equal(manifest.start_url, "/");
  for (const file of await readdir(new URL("room/", root))) {
    if (/\.(js|css|webp)$/.test(file)) assert.ok(assets.has("/room/" + file), file);
  }
  for (const file of await readdir(new URL("icons/cabin/", root))) {
    if (file.endsWith(".webp")) assert.ok(assets.has("/icons/cabin/" + file), file);
  }
  for (const id of Object.keys(COVER_LABELS)) {
    assert.ok(assets.has(`/icons/cabin/dish-${id}.webp`), id);
  }
  for (const id of Object.keys(FOOD_SHEETS)) {
    assert.ok(assets.has(`/icons/food/${id}.webp`), id);
  }
  assert.ok(assets.has("/js/covers.js") && assets.has("/js/food-icons.js"));
});

function shareWorker() {
  const handlers = {};
  const timers = new Set();
  const self = {
    location: new URL("/sw.js", origin),
    addEventListener(type, handler) {
      handlers[type] = handler;
    }
  };
  runInNewContext(workerScript, {
    self, crypto, URL, File, Response,
    setTimeout(callback) {
      timers.add(callback);
      return callback;
    },
    clearTimeout(callback) {
      timers.delete(callback);
    }
  });

  async function send(files, headers = {}) {
    const form = new FormData();
    for (const file of files) form.append(target.params.files[0].name, file);
    const request = new Request(new URL(target.action, origin), { method: target.method, headers, body: form });
    let response;
    let lifetime;
    handlers.fetch({
      request: {
        url: request.url, method: request.method, headers: request.headers,
        mode: "navigate", destination: "document", formData: () => request.formData()
      },
      respondWith(value) { response = value; },
      waitUntil(value) { lifetime = value; }
    });
    const redirect = await response;
    assert.equal(redirect.status, 303);
    const url = new URL(redirect.headers.get("location"));
    assert.equal(url.origin, origin);
    assert.equal(url.pathname, "/");
    const id = url.searchParams.get("share-in");
    assert.match(id, /^[0-9a-f-]{36}$/);
    return { id, lifetime };
  }

  function take(id) {
    let result;
    handlers.message({
      data: { type: "TAKE_SHARED_ORDER", id },
      ports: [{ postMessage(value) { result = value; } }]
    });
    return result;
  }

  return { send, take, timers };
}

const first = new File(["first"], "order.png", { type: "image/png" });
const second = new File(["second"], "receipt.jpg", { type: "image/jpeg" });

test("系统分享只声明图片，两个窗口可分别领取各自的图片且不能重复领取", async () => {
  assert.equal(target.method, "POST");
  assert.equal(target.enctype, "multipart/form-data");
  assert.ok(target.params.files[0].accept.includes("image/*"));
  assert.deepEqual(Object.keys(target.params), ["files"]);
  const { send, take, timers } = shareWorker();
  const batch = await send([first, second]);
  const single = await send([second]);
  assert.notEqual(batch.id, single.id);
  assert.equal(take("wrong"), null);
  assert.equal(await take(single.id).files[0].text(), "second");
  assert.equal(take(single.id), null);
  const images = take(batch.id).files;
  assert.deepEqual(await Promise.all(images.map(file => file.text())), ["first", "second"]);
  await Promise.all([batch.lifetime, single.lifetime]);
  assert.equal(timers.size, 0);
});

test("分享无人领取时自动释放，空文件、混合文件和超量图片均不交给识别", async () => {
  const { send, take, timers } = shareWorker();
  const batch = await send([first]);
  for (const expire of timers) expire();
  await batch.lifetime;
  assert.equal(take(batch.id), null);
  for (const files of [[], [new File([], "empty.png", { type: "image/png" })],
    [first, new File(["text"], "note.txt", { type: "text/plain" })], Array(6).fill(first)]) {
    const result = take((await send(files)).id);
    assert.ok(result.error);
    assert.equal(result.files, undefined);
  }
  assert.equal(take((await send(Array(5).fill(first))).id).files.length, 5);
});

test("拒绝跨站表单，来源不明确的分享先由用户确认", async () => {
  const { send, take } = shareWorker();
  for (const headers of [{ origin: "https://other.test" }, { "sec-fetch-site": "cross-site" }]) {
    const result = take((await send([first], headers)).id);
    assert.ok(result.error);
    assert.equal(result.files, undefined);
  }
  const fromApp = take((await send([first], { origin: "null", "sec-fetch-site": "none" })).id);
  assert.equal(fromApp.needsConfirmation, false);
  assert.equal(take((await send([first], { origin: "null" })).id).needsConfirmation, true);
});

test("相册缺少文件类型时兼容常用截图扩展名，不把已标明类型的文档当作图片", async () => {
  const { send, take } = shareWorker();
  const images = [new File(["a"], "order.PNG"), new File(["b"], "receipt.jpg", { type: "application/octet-stream" })];
  const result = take((await send(images)).id);
  assert.equal(result.files[0].type, "image/png");
  assert.equal(result.files[1].type, "image/jpeg");
  const document = new File(["c"], "receipt.png", { type: "text/plain" });
  assert.ok(take((await send([document])).id).error);
});
