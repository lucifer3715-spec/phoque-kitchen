import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPantryKey as frontBuildPantryKey,
  canonicalizeIngredientName as frontCanonicalize,
  findSourcingForIngredient,
  mergePantryIngredients,
  parseBatchIngredients,
  parseBatchSteps,
  parseNumericAmount
} from "../public/js/parser.js";
import {
  buildPantryKey as backBuildPantryKey,
  canonicalizeIngredientName as backCanonicalize
} from "../server/store-shared.js";

test("frontend and backend ingredient canonicalization and pantry keys match identically", () => {
  const samples = [
    "西红柿",
    "番茄",
    "马铃薯",
    "洋芋",
    "蒜瓣",
    "蒜末",
    "大蒜",
    "葱花",
    "香葱",
    "姜片",
    "老姜",
    "红甜椒粉",
    "甜椒粉",
    "Paprika"
  ];
  for (const name of samples) {
    assert.equal(frontCanonicalize(name), backCanonicalize(name));
    assert.equal(frontBuildPantryKey("main", name), backBuildPantryKey("main", name));
    assert.equal(frontBuildPantryKey("sea", name), backBuildPantryKey("sea", name));
  }
});

test("parseNumericAmount handles Chinese numerals and unit conversions", () => {
  assert.deepEqual(parseNumericAmount("半个"), { value: 0.5, unit: "个" });
  assert.deepEqual(parseNumericAmount("500g"), { value: 500, unit: "g" });
  assert.deepEqual(parseNumericAmount("300克"), { value: 300, unit: "g" });
  assert.deepEqual(parseNumericAmount("1.5kg"), { value: 1500, unit: "g" });
  assert.deepEqual(parseNumericAmount("2两"), { value: 100, unit: "g" });
  assert.deepEqual(parseNumericAmount("100毫升"), { value: 100, unit: "ml" });
  assert.deepEqual(parseNumericAmount("2汤匙"), { value: 2, unit: "大勺" });
  assert.deepEqual(parseNumericAmount("两小勺"), { value: 2, unit: "小勺" });
});

test("mergePantryIngredients merges Chinese numerals, units, and synonym ingredients", () => {
  const wishlist = [
    { recipeId: "r1" },
    { recipeId: "r2" }
  ];
  const cache = new Map([
    [
      "r1",
      {
        id: "r1",
        title: "洋葱炖牛腩",
        mainIngredients: [
          { name: "洋葱", amount: "半个" },
          { name: "牛腩", amount: "500g" },
          { name: "西红柿", amount: "2个" }
        ],
        seasonings: [
          { name: "蒜末", amount: "适量" },
          { name: "生抽", amount: "1汤匙" }
        ]
      }
    ],
    [
      "r2",
      {
        id: "r2",
        title: "番茄肥牛",
        mainIngredients: [
          { name: "洋葱", amount: "2个" },
          { name: "牛腩", amount: "300克" },
          { name: "番茄", amount: "3个" }
        ],
        seasonings: [
          { name: "大蒜", amount: "4瓣" },
          { name: "生抽", amount: "2大勺" }
        ]
      }
    ]
  ]);

  const merged = mergePantryIngredients(wishlist, cache);
  const onion = merged.mainGroups.find((g) => g.key === "main:洋葱");
  const beef = merged.mainGroups.find((g) => g.key === "main:牛腩");
  const tomato = merged.mainGroups.find((g) => g.key === "main:番茄");
  const garlic = merged.seasoningGroups.find((g) => g.key === "sea:大蒜");
  const soy = merged.seasoningGroups.find((g) => g.key === "sea:生抽");

  assert.equal(onion.totalText, "共 2.5个");
  assert.equal(beef.totalText, "共 800g");
  assert.equal(tomato.name, "番茄");
  assert.equal(tomato.totalText, "共 5个");
  assert.match(tomato.detailText, /洋葱炖牛腩\(西红柿\) 2个/);
  assert.equal(garlic.name, "大蒜");
  assert.match(garlic.detailText, /洋葱炖牛腩\(蒜末\) 适量/);
  assert.match(garlic.detailText, /番茄肥牛 4瓣/);
  assert.equal(soy.totalText, "共 3大勺");
});

test("findSourcingForIngredient matches exact, synonym, and substring names", () => {
  const sourcingItems = [
    { id: "s1", name: "牛腱子", channel: "山姆会员店", rating: "must" },
    { id: "s2", name: "匈牙利红甜椒粉", channel: "淘宝", rating: "good" },
    { id: "s3", name: "番茄", channel: "盒马", rating: "must" }
  ];

  assert.equal(findSourcingForIngredient("牛腱子或牛腩", sourcingItems)?.id, "s1");
  assert.equal(findSourcingForIngredient("红甜椒粉", sourcingItems)?.id, "s2");
  assert.equal(findSourcingForIngredient("西红柿", sourcingItems)?.id, "s3");
  assert.equal(findSourcingForIngredient("不存在的食材", sourcingItems), null);
});

test("batch ingredient and step parsers clean formatting nicely", () => {
  const ings = parseBatchIngredients("1. 牛腩 600g，西红柿：2个、大蒜4瓣");
  assert.deepEqual(ings, [
    { name: "牛腩", amount: "600g" },
    { name: "西红柿", amount: "2个" },
    { name: "大蒜", amount: "4瓣" }
  ]);
  const steps = parseBatchSteps("第一步：切块\n2. 炒香\nStep 3: 炖煮");
  assert.deepEqual(steps, ["切块", "炒香", "炖煮"]);
});
