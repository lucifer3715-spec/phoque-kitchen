import test from "node:test";
import assert from "node:assert/strict";
import { buildStockGuide, compareStockMatches, shoppingProgress, stockHint } from "../public/js/menu.js";

test("stock guide ranks by missing ingredients and counts synonyms only once", () => {
  const stock = [
    { name: "番茄", storedAt: "2026-11-01", freshDays: 4 },
    { name: "鸡蛋", storedAt: "2026-11-11", freshDays: 15 }
  ];
  const recipes = [
    { id: "some", mainIngredients: ["鸡蛋", "盐", "黄瓜"] },
    { id: "one", mainIngredients: ["鸡蛋", "番茄酱"] },
    { id: "ready", mainIngredients: [{ name: "鸡蛋" }] },
    { id: "oldest", mainIngredients: ["番茄", "西红柿"] },
    { id: "empty", mainIngredients: [] },
    { id: "absent", mainIngredients: ["番茄酱"] }
  ];
  const { dishes, count } = buildStockGuide(recipes, stock, Date.parse("2026-11-12"));
  assert.equal(count, 4);
  assert.equal(dishes.get("oldest").total, 1);
  assert.equal(dishes.get("oldest").urgent.name, "番茄");
  assert.deepEqual(dishes.get("one").missing, ["番茄酱"]);
  assert.equal(stockHint(dishes.get("one")), "还缺 番茄酱");
  assert.deepEqual(Array.from(dishes.keys()).sort((left, right) =>
    compareStockMatches(dishes.get(left), dishes.get(right))
  ), ["oldest", "ready", "one", "some"]);
  assert.equal(buildStockGuide(recipes, []).count, 0);
});

test("pending-only shopping view counts checked staples, seasonings and extra items without removing them", () => {
  const merged = {
    mainGroups: [{ key: "main:番茄" }, { key: "main:牛肉" }],
    seasoningGroups: [{ key: "sea:盐" }]
  };
  const wishlist = {
    checkedIngredients: { "main:番茄": true, "sea:盐": true },
    customItems: [{ id: "milk", checked: true }, { id: "bread", checked: false }]
  };
  const filtered = shoppingProgress(merged, wishlist, true);
  assert.equal(filtered.total, 5);
  assert.equal(filtered.pending, 2);
  assert.deepEqual(filtered.mainGroups, [{ key: "main:牛肉" }]);
  assert.deepEqual(filtered.seasoningGroups, []);
  assert.deepEqual(filtered.custom.map((item) => item.id), ["bread"]);
  assert.equal(shoppingProgress(merged, wishlist, false).mainGroups.length, 2);
  assert.equal(wishlist.customItems.length, 2);
});
