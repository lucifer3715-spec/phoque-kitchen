import test from "node:test";
import assert from "node:assert/strict";
import { dayPart, fridgeShelves, newOrder, pageTips, pantryTray, recipeTips, reminderFor, routine } from "../public/room/life.js";

test("小屋在本地早晚切换灯光，饭点先翻书，深夜先打盹", () => {
  assert.equal(dayPart(5).light, false);
  assert.equal(dayPart(6).light, true);
  assert.equal(dayPart(17).light, true);
  assert.equal(dayPart(18).light, false);
  for (const hour of [7, 12, 18]) {
    assert.equal(routine(dayPart(hour), 0, false)[0], "book");
  }
  const night = routine(dayPart(23), 0, true);
  assert.equal(night[0], "nap");
  assert.equal(night[night.indexOf("fridge") + 1], "reminder");
  assert.equal(routine(dayPart(14), 1, false).includes("reminder"), false);
});

test("开门只陈列实际冷藏冷冻食材，不重复展示同名分包，不改库存", () => {
  const freezer = { name: "水饺", zone: "freezer" };
  const fridge = { name: "草莓", zone: "chiller", iconId: "strawberry" };
  const stock = [freezer, fridge, { ...fridge }, { name: "盐", zone: "pantry" }];
  const original = structuredClone(stock);
  assert.deepEqual(fridgeShelves(stock), [[freezer], [fridge], [], []]);
  assert.deepEqual(fridgeShelves([]).flat(), []);
  assert.deepEqual(stock, original);
});

test("储物柜托盘只取常温食材，同名分包只展示一次，空柜不补示例", () => {
  const rice = { name: "大米", zone: "pantry", iconId: "rice" };
  const cold = { name: "牛奶", zone: "chiller" };
  const items = ["红豆", "面粉", "香菇", "花生"].map(name => ({ name, zone: "pantry" }));
  const stock = Object.freeze([cold, rice, { ...rice }, ...items]);
  assert.deepEqual(pantryTray(stock), [rice, ...items.slice(0, 3)]);
  assert.deepEqual(pantryTray([cold, { name: "水饺", zone: "freezer" }]), []);
  assert.deepEqual(pantryTray([]), []);
});

test("食材提示沿用检查天数，优先待检查项，按当前筛选选择内容", () => {
  const now = Date.UTC(2026, 11, 26);
  const storedAt = new Date(now - 6 * 86400000).toISOString();
  const spinach = { name: "菠菜", zone: "chiller", storedAt, freshDays: 5 };
  const bread = { name: "面包", zone: "pantry", storedAt, freshDays: 7 };
  assert.equal(reminderFor([bread], now).remaining, 1);
  assert.equal(reminderFor([bread, spinach], now).item, spinach);
  assert.match(reminderFor([spinach], now).text, /检查/);
  assert.equal(reminderFor([{ ...spinach, freshDays: 12 }], now), null);
  assert.equal(reminderFor([], now), null);
  const kitchen = { family: true, wishes: [], stock: [bread, spinach], hour: 12 };
  const tips = pageTips("fridge", [bread], "zone:pantry", kitchen).join("");
  assert.match(tips, /储物柜/);
  assert.doesNotMatch(tips, /菠菜/);
  assert.match(pageTips("fridge", [], "stats", kitchen)[0], /账本/);
});

test("新点菜触发一次，首次加载、改备注、删除、相同同步均不触发", () => {
  const first = { recipeId: "r1", title: "馄饨", addedAt: "a" };
  const next = { recipeId: "r2", title: "饭团", addedAt: "b" };
  assert.equal(newOrder([first], null), null);
  assert.equal(newOrder([first], []), first);
  assert.equal(newOrder([{ ...first, note: "少盐" }], [first]), null);
  assert.equal(newOrder([], [first]), null);
  assert.equal(newOrder([first, next], [first]), next);
  assert.equal(newOrder([next, first], [first, next]), null);
  assert.equal(newOrder([{ ...first, addedAt: "c" }], [first]).recipeId, "r1");
});

test("客人翻菜谱不显示家里的点菜和库存信息", () => {
  const kitchen = { family: false, wishes: [{ title: "排骨汤" }], stock: [{ name: "菠菜" }], hour: 12 };
  const tips = pageTips("catalog", [{ title: "馄饨" }], "all", kitchen).join("");
  assert.doesNotMatch(tips, /排骨汤|菠菜|冰箱/);
  assert.match(tips, /馄饨/);
});

test("翻开单道菜优先提醒检查主料，换算份量和计步提示可轮换", () => {
  const notes = recipeTips({ urgent: { name: "牛奶" }, missing: ["口蘑"], total: 2 }, 4, 2);
  assert.match(notes[0], /牛奶/);
  assert.match(notes.join(""), /2 倍.*口蘑.*4 步/);
  assert.doesNotMatch(recipeTips(null, 4, 1).join(""), /库存/);
});
