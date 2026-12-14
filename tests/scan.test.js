import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { text } from "node:stream/consumers";
import { createLocalStore } from "../server/local-store.js";
import { handleApiRequest } from "../server/router.js";
import { normalizeRecognition, visionConfig } from "../server/vision.js";
import { groupPackages, matchLabels, toConsumptionRow, toStockRow } from "../public/js/scan-matching.js";

const imageBase64 = await fs.readFile(new URL("../public/icons/icon-192.png", import.meta.url), "base64");
const key = randomUUID();
const hashIn = "a".repeat(64);
const hashOut = "b".repeat(64);
const beef = { name: "澳洲谷饲肥牛卷", grams: 250, count: 3, zone: "freezer" };
const order = [beef, { ...beef, grams: 500, count: 1 },
  { name: "散养鲜鸡蛋", count: 1, quantityNote: "10枚", zone: "chiller", grams: null }];

async function kitchen(context) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "kitchen-scan-"));
  context.after(async () => {
    if (path.dirname(root) === path.resolve(os.tmpdir())) {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
  const store = createLocalStore(root);
  const env = { KITCHEN_PASSWORD: randomUUID(), AUTH_SECRET: randomUUID(), GUEST_PASSWORD: randomUUID() };
  let family;
  async function call(endpoint, body, method = body ? "POST" : "GET", token = family) {
    const request = new Request(`http://kitchen.test/api/${endpoint}`, {
      method, body: JSON.stringify(body), headers: {
        "Content-Type": "application/json", Authorization: `Bearer ${token || ""}`
      }
    });
    const response = await handleApiRequest({ request, env }, store);
    const data = await response.json();
    return { ...data, status: response.status };
  }
  family = (await call("auth/login", { passcode: env.KITCHEN_PASSWORD })).token;
  const guest = (await call("auth/login", { passcode: env.GUEST_PASSWORD })).token;
  return { root, call, env, guest, store };
}

test("识别配置只供家庭使用，密钥不会回显、随备份导出或发到更换后的地址", async (context) => {
  const { call, guest, root, env } = await kitchen(context);
  const config = { baseUrl: "http://127.0.0.1:3425/v1/", apiKey: key, model: "local-model", autoOut: true };
  for (const [endpoint, method] of [
    ["vision/settings", "GET"], ["vision/settings", "PUT"], ["vision/settings", "DELETE"],
    ["vision/models", "POST"], ["vision/test", "POST"], ["fridge/recognize", "POST"], ["fridge/scans", "POST"],
    ["fridge/scans/abcd/undo", "POST"]
  ]) {
    assert.equal((await call(endpoint, method === "GET" ? undefined : config, method, guest)).status, 403);
  }
  assert.equal((await call("vision/settings", undefined, "GET", "")).status, 401);
  for (const baseUrl of ["file:///tmp", "https://user:pass@sample.test", "https://sample.test/v1?key=value"]) {
    assert.equal((await call("vision/settings", { ...config, baseUrl }, "PUT")).status, 400);
  }
  const saved = await call("vision/settings", config, "PUT");
  assert.equal(saved.settings.configured, true);
  assert.equal(saved.settings.baseUrl, "http://127.0.0.1:3425/v1");
  assert.ok(!JSON.stringify(saved).includes(key));
  for (const route of ["vision/settings", "export", "bootstrap"]) {
    assert.ok(!JSON.stringify(await call(route)).includes(key));
  }
  assert.equal((await call("vision/settings", { ...config, apiKey: "", autoIn: true }, "PUT")).settings.autoIn, true);
  assert.equal((await call("vision/test", { ...config, baseUrl: "https://example.test/v1", apiKey: "" })).status, 400);
  assert.equal((await call("vision/settings", {}, "DELETE")).settings.configured, false);
  assert.ok(!(await fs.readdir(root)).includes(".vision-settings.json"));
  env.KITCHEN_AI_BASE_URL = config.baseUrl;
  env.KITCHEN_AI_API_KEY = key;
  env.KITCHEN_AI_MODEL = config.model;
  const locked = await call("vision/settings", { ...config, baseUrl: "https://example.test/v1" }, "PUT");
  assert.equal(locked.settings.locked, true);
  assert.equal(locked.settings.baseUrl, saved.settings.baseUrl);
  assert.equal(visionConfig(null, env).model, config.model);
  assert.ok(!(await fs.readFile(path.join(root, ".vision-settings.json"), "utf8")).includes(key));
});

test("无须先保存或填写模型即可拉取列表，保留显示名和图片能力，隐藏其他上游字段", async (context) => {
  const { call, env, root } = await kitchen(context);
  const requests = [];
  const catalog = { data: [
    { id: "provider/flash", display_name: "Flash 4.1", modalities: { input: ["text", "image"] }, secret: key },
    { id: "provider/text", name: "Text", architecture: { input_modalities: ["text"] } },
    { id: "provider/flash" }, null, {}, { id: " " }, { id: "long".repeat(50) }, "other"
  ] };
  const server = http.createServer(async (request, response) => {
    requests.push([request.method, request.url, request.headers.authorization, await text(request)]);
    response.end(JSON.stringify(catalog));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(() => server.close());
  const baseUrl = `http://127.0.0.1:${server.address().port}/v1`;
  const address = `${baseUrl}/chat/completions/`;
  const temporary = await call("vision/models", { baseUrl: address, apiKey: key, model: "" });
  assert.deepEqual(temporary.models, [
    { id: "provider/flash", name: "Flash 4.1", image: true },
    { id: "provider/text", name: "Text", image: false },
    { id: "other", name: "other", image: null }
  ]);
  assert.deepEqual(requests, [["GET", "/v1/models", `Bearer ${key}`, ""]]);
  assert.equal((await call("vision/settings")).settings.configured, false);
  assert.ok(!(await fs.readdir(root)).includes(".vision-settings.json"));
  const stored = await call("vision/settings", { baseUrl, apiKey: key, model: "other" }, "PUT");
  assert.equal(stored.status, 200);
  assert.equal((await call("vision/models", { baseUrl: `${baseUrl}/models`, apiKey: "" })).status, 200);
  assert.equal((await call("vision/models", {})).status, 200);
  assert.equal((await call("vision/models", { baseUrl: `${baseUrl}/new` })).status, 400);
  assert.equal(requests.length, 3);
  assert.deepEqual(requests[1], requests[0]);
  assert.deepEqual(requests[2], requests[0]);
  assert.deepEqual((await call("vision/settings")).settings, stored.settings);
  env.KITCHEN_AI_BASE_URL = baseUrl;
  env.KITCHEN_AI_API_KEY = randomUUID();
  const locked = await call("vision/models", { baseUrl: `${baseUrl}/other`, apiKey: randomUUID() });
  assert.deepEqual(locked.models, temporary.models);
  assert.deepEqual(requests.at(-1), ["GET", "/v1/models", `Bearer ${env.KITCHEN_AI_API_KEY}`, ""]);
  const chosen = await call("vision/settings", { model: "provider/flash" }, "PUT");
  assert.equal(chosen.settings.modelLocked, false);
  assert.equal((await call("vision/settings")).settings.model, "provider/flash");
  env.KITCHEN_AI_MODEL = "other";
  const forced = await call("vision/settings", { model: "provider/flash" }, "PUT");
  assert.equal(forced.settings.modelLocked, true);
  assert.equal(forced.settings.model, "other");
});

test("模型列表异常时保留已有配置，不把上游错误页和密钥返回给浏览器", async (context) => {
  const { call } = await kitchen(context);
  let status = 200;
  let body = "";
  const server = http.createServer((request, response) => {
    response.writeHead(status);
    response.end(body);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(() => server.close());
  const config = { baseUrl: `http://127.0.0.1:${server.address().port}/v1`, model: "my-model", apiKey: key };
  const saved = await call("vision/settings", config, "PUT");
  for (const [code, content, reason] of [
    [401, key, /密钥/], [404, key, /手动填写/], [200, "<html>" + key, /手动填写/],
    [200, '{"data":[]}', /可用模型/], [200, '{"error":"invalid"}', /可用模型/]
  ]) {
    status = code;
    body = content;
    const result = await call("vision/models", { baseUrl: config.baseUrl });
    assert.equal(result.status, 502);
    assert.match(result.error, reason);
    assert.ok(!JSON.stringify(result).includes(key));
  }
  assert.deepEqual((await call("vision/settings")).settings, saved.settings);
});

test("图片经模型生成可核对的草稿，取消不改库存，确认后也不保存原图", async (context) => {
  const { root, call } = await kitchen(context);
  let answer = { grams: 437 };
  let status = 200;
  const requests = [];
  const server = http.createServer(async (request, response) => {
    const payload = JSON.parse(await text(request));
    requests.push({ url: request.url, auth: request.headers.authorization, payload });
    const content = typeof answer === "string" ? answer : "```json\n" + JSON.stringify(answer) + "\n```";
    response.writeHead(status, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ choices: [{ message: { content } }] }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(() => server.close());
  const config = {
    baseUrl: `http://127.0.0.1:${server.address().port}/v1/chat/completions`,
    model: "deepseek/deepseek-flash", apiKey: key, autoIn: true
  };
  assert.match((await call("vision/test", { ...config, imageBase64, expectedGrams: 437 })).description, /437/);
  assert.equal((await call("vision/test", { ...config, imageBase64, expectedGrams: 935 })).status, 502);
  await call("vision/settings", config, "PUT");
  const scan = () => call("fridge/recognize", { mode: "in", imageBase64 });
  assert.equal((await call("fridge/recognize", { mode: "out", imageBase64: "ZmFrZQ==" })).status, 400);
  assert.equal((await call("fridge/recognize", { mode: "reset", imageBase64 })).status, 400);
  assert.equal(requests.length, 2);
  answer = "not useful";
  assert.equal((await scan()).status, 502);
  status = 401;
  answer = key;
  const rejected = await scan();
  assert.equal(rejected.status, 502);
  assert.ok(!JSON.stringify(rejected).includes(key));
  status = 200;
  answer = { items: order.map((row) => ({ ...row, review: false })), excluded: ["纸巾", "退款"] };
  const result = await scan();
  assert.equal(result.auto, true);
  assert.equal(result.items.length, 3);
  assert.equal(result.items[2].review, false);
  assert.equal(result.fridge.items.length, 0);
  assert.deepEqual(result.excluded, answer.excluded);
  const request = requests.at(-1);
  assert.equal(request.url, "/v1/chat/completions");
  assert.equal(request.auth, `Bearer ${key}`);
  assert.equal(request.payload.model, config.model);
  assert.equal(request.payload.messages[0].content[1].image_url.url, `data:image/png;base64,${imageBase64}`);
  assert.deepEqual((await call("bootstrap")).fridge.items, []);
  assert.equal((await call("fridge/scans", { mode: "in", hashes: [result.hash], rows: result.items })).count, 5);
  const repeat = await scan();
  assert.equal(repeat.status, 409);
  assert.equal(requests.length, 5);
  assert.equal((await call("export")).fridge.items.length, 5);
  assert.deepEqual(await fs.readdir(path.join(root, "data")), ["fridge.json"]);
  assert.ok(!(await fs.readFile(path.join(root, "data/fridge.json"), "utf8")).includes(imageBase64.slice(0, 80)));
});

test("识别保留未读到的标签供人工处理，校验规格、份数和重量", () => {
  const result = normalizeRecognition("out", { packs: [
    { name: "牛腱子", net: "0.427 kg", grams: 427, review: false },
    { name: "牛腱子", net: "0.513 kg", grams: 68, review: false },
    { name: null, net: null, grams: null, review: false },
    { name: "鸡蛋", quantityNote: "10枚", review: false }
  ] });
  assert.deepEqual(result.items.map((item) => [item.grams, item.review]),
    [[427, false], [513, true], [null, true], [null, false]]);
  assert.equal(normalizeRecognition("in", { items: [{ ...beef, count: 0, review: false }] }).items[0].review, true);
  assert.throws(() => normalizeRecognition("in", { items: Array(51).fill(beef) }));
  assert.equal(toStockRow({ ...beef, amount: "半斤" }).grams, 250);
  assert.equal(toStockRow({ ...beef, amount: "10枚" }).quantityNote, "10枚");
  assert.throws(() => toStockRow({ ...beef, amount: "-1g" }));
  assert.throws(() => toConsumptionRow({ id: "first", amount: "500g" }, [{ id: "first", grams: 250 }]));
});

test("按单包规格复核克重和容量，避免把整单重量、价格或多件装总重当成单包", () => {
  const specs = [
    { spec: "冷冻 · 250克/盒 × 3" },
    { spec: "实称 0.25 kg · 68.00元/kg" },
    { spec: "250g × 3", grams: 750 },
    { spec: "250g-300g" },
    { spec: "价格 250元/kg" },
    { spec: "250克/盒", count: [3] },
    { spec: "250毫升/瓶", grams: null, quantityNote: "250ml" },
    { spec: "110枚/盒", grams: null, quantityNote: "10枚" }
  ];
  const result = normalizeRecognition("in", { items: specs.map((row) => ({ ...beef, ...row, review: false })) });
  assert.deepEqual(result.items.map((row) => row.review), [false, false, true, true, true, true, false, true]);
});

test("半包保留原标重，不能误扣为另一规格，逐笔撤销后可重新按包匹配", async (context) => {
  const { call } = await kitchen(context);
  const initial = await call("fridge/scans", { mode: "in", hashes: [hashIn], rows: [
    { ...beef, count: 1, grams: 500 }, { ...beef, count: 1 }
  ] });
  const [large, small] = initial.fridge.items;
  const consumed = await call("fridge/scans", { mode: "out", hashes: [hashOut], rows: [
    { id: large.id, updatedAt: large.updatedAt, clearAll: false, grams: 250 }
  ] });
  const { fridge } = consumed;
  assert.equal(fridge.items[0].packGrams, 500);
  assert.equal(groupPackages(fridge.items).length, 2);
  const label = { name: beef.name, grams: 250, review: false };
  const matches = matchLabels([label, { ...label, grams: 500 }], fridge);
  assert.equal(matches[0].id, small.id);
  assert.equal(matches[0].automatic, true);
  assert.equal(matches[1].id, large.id);
  assert.equal(matches[1].checked, false);
  assert.equal(matches[1].automatic, false);
  const { logsPage } = await call("fridge/ledger?days=0");
  const restored = await call(`fridge/logs/${logsPage.items[0].id}/undo`, {});
  assert.equal(restored.fridge.items[0].grams, 500);
  assert.equal(restored.fridge.items[0].packGrams, undefined);
  assert.equal(matchLabels([{ ...label, grams: 500 }], restored.fridge)[0].automatic, true);
});

test("按包入库，重复提交只生效一次，按标签分配不同库存，支持账本及整批撤销", async (context) => {
  const { call } = await kitchen(context);
  const submit = () => call("fridge/scans", { mode: "in", hashes: [hashIn], rows: order });
  const replies = await Promise.all([submit(), submit()]);
  assert.deepEqual(replies.map((reply) => reply.status).sort(), [200, 409]);
  const initial = replies.find((reply) => reply.ok);
  assert.equal(groupPackages(initial.fridge.items)[0].packCount, 3);
  assert.equal(groupPackages(initial.fridge.items).length, 3);
  assert.equal((await call(`fridge/scans/${initial.batch}/undo`, {})).fridge.items.length, 0);
  const added = await submit();
  const label = { name: "肥牛卷", grams: 250, review: false };
  const selection = matchLabels([label, label, { ...label, grams: 500 }, { name: "", review: true }], added.fridge);
  assert.deepEqual(selection.map((row) => row.checked), [true, true, true, false]);
  assert.notEqual(selection[0].id, selection[1].id);
  assert.equal(added.fridge.items.find((row) => row.id === selection[2].id).grams, 500);
  const rows = selection.filter((row) => row.checked).map((row) =>
    toConsumptionRow({ ...row, remember: true, amount: "" }, added.fridge.items));
  const consume = (entries) => call("fridge/scans", { mode: "out", hashes: [hashOut], rows: entries });
  assert.equal((await consume([rows[0], rows[0]])).status, 409);
  assert.equal((await consume([rows[0], { ...rows[1], clearAll: false, grams: null }])).status, 400);
  assert.equal((await call("bootstrap")).fridge.items.length, 5);
  const consumed = await consume(rows);
  assert.equal(consumed.fridge.items.length, 2);
  assert.equal(consumed.fridge.items[0].grams, 250);
  assert.equal(consumed.fridge.items[1].quantityNote, "10枚");
  assert.equal(matchLabels([label], consumed.fridge)[0].automatic, true);
  assert.equal((await call("fridge/ledger?days=0")).logsPage.total, 3);
  const restored = await call(`fridge/scans/${consumed.batch}/undo`, {});
  assert.deepEqual(restored.fridge.items, added.fridge.items);
  assert.equal((await call("fridge/ledger?days=0")).logsPage.total, 0);
  const partial = await consume([{ ...rows[0], clearAll: false, grams: 125 }]);
  assert.equal(partial.fridge.items[0].grams, 125);
  assert.equal(groupPackages(partial.fridge.items).length, 4);
  const manual = await call("fridge/items-batch", { items: [beef], mergeSameZone: true });
  assert.equal(manual.mergedCount, 0);
  assert.equal((await call(`fridge/scans/${partial.batch}/undo`, {})).status, 409);
  assert.equal((await consume([{ ...rows[0], grams: 25 }])).status, 409);
  assert.equal((await call("fridge/scans", { mode: "out", hashes: [hashIn], rows: [rows[0]] })).status, 409);
  assert.equal((await call("bootstrap")).fridge.items.length, 6);
});

test("相同规格不同批次、重量不明和合并库存不能自动整份扣除", () => {
  const pack = { name: "牛腱子", grams: 427, id: "stock1", packBatch: "one" };
  const label = { name: "牛腱子", grams: 427, review: false };
  const match = (items, entry = label) => matchLabels([entry], { items })[0];
  assert.equal(match([pack, { ...pack, id: "stock2", packBatch: "two" }]).checked, false);
  assert.equal(match([pack], { ...label, grams: null }).checked, false);
  assert.equal(match([pack], { ...label, review: true }).automatic, false);
  assert.equal(match([{ ...pack, packBatch: undefined }]).automatic, false);
  assert.equal(match([{ ...pack, grams: 854 }]).checked, false);
  assert.equal(match([pack, { ...pack, id: "stock2", grams: 513 }]).automatic, true);
  assert.equal(matchLabels([label, label], { items: [pack] })[1].id, "");
});

test("合并备份保留分包、名称对应和重复图片记录，单笔撤销可恢复原包装", async (context) => {
  const source = await kitchen(context);
  const target = await kitchen(context);
  const added = await source.call("fridge/scans", { mode: "in", hashes: [hashIn], rows: [
    beef, { name: "鲜牛奶", zone: "chiller", count: 1, quantityNote: "950ml" }
  ] });
  assert.equal(added.fridge.items.at(-1).foodGroup, "soy_dairy");
  const item = added.fridge.items[0];
  const used = await source.call("fridge/scans", {
    mode: "out", hashes: [hashOut],
    rows: [{ id: item.id, updatedAt: item.updatedAt, clearAll: true, rememberLabel: "肥牛卷" }]
  });
  assert.equal(used.count, 1);
  const backup = await source.call("export");
  for (let repeat = 0; repeat < 2; repeat++) {
    const imported = await target.call("import", { backup, strategy: "merge" });
    assert.equal(imported.status, 200);
  }
  const { fridge } = await target.call("bootstrap");
  assert.equal(fridge.items.length, 3);
  assert.equal(fridge.scans.length, 2);
  assert.deepEqual(fridge.labelAliases, [{ label: "肥牛卷", name: beef.name }]);
  assert.equal((await target.call("fridge/scans", { mode: "in", hashes: [hashIn], rows: order })).status, 409);
  const { logsPage } = await target.call("fridge/ledger?days=0");
  assert.equal(logsPage.total, 1);
  const restored = await target.call(`fridge/logs/${logsPage.items[0].id}/undo`, {});
  assert.equal(groupPackages(restored.fridge.items).find((row) => row.packBatch === item.packBatch && row.name === beef.name).packCount, 3);
});
