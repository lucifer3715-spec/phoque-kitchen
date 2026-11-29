import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPantryKey as frontBuildPantryKey,
  canonicalizeIngredientName as frontCanonicalize,
  computeFreshnessStatus,
  computeFridgeStats,
  findFridgeMatchesForIngredient,
  findFridgeMatchesForRecipe,
  findSourcingForIngredient,
  getDefaultFreshDays as frontDefaultFreshDays,
  inferFoodGroup as frontInferFoodGroup,
  mergePantryIngredients,
  parseBatchIngredients,
  parseBatchSteps,
  parseNumericAmount,
  parseWeightToGrams as frontParseWeightToGrams
} from "../public/js/parser.js";
import {
  buildPantryKey as backBuildPantryKey,
  canonicalizeIngredientName as backCanonicalize,
  getDefaultFreshDays as backDefaultFreshDays,
  inferFoodGroup as backInferFoodGroup,
  parseWeightToGrams as backParseWeightToGrams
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

test("parseWeightToGrams, inferFoodGroup, and getDefaultFreshDays match between frontend and backend", () => {
  const weightCases = [
    ["500", 500],
    ["600g", 600],
    ["1.5kg", 1500],
    ["一斤半", 750],
    ["半斤", 250],
    ["3两", 150],
    ["2个", null],
    ["", null],
    [420, 420]
  ];
  for (const [input, expected] of weightCases) {
    assert.equal(frontParseWeightToGrams(input), expected);
    assert.equal(backParseWeightToGrams(input), expected);
  }

  const groupCases = [
    ["卤牛腱子", "cooked", "red_meat"],
    ["鸡腿肉", "raw", "poultry_egg"],
    ["基围虾", "raw", "seafood"],
    ["菠菜", "raw", "veg_fungi"],
    ["贝贝南瓜", "raw", "veg_fungi"],
    ["盒装嫩豆腐", "raw", "soy_dairy"],
    ["草莓", "raw", "fruit"],
    ["手工水饺", "raw", "staple"],
    ["自制凉菜拼盘", "cooked", "cooked_dish"]
  ];
  for (const [name, prep, expected] of groupCases) {
    assert.equal(frontInferFoodGroup(name, prep), expected);
    assert.equal(backInferFoodGroup(name, prep), expected);
    assert.equal(
      frontDefaultFreshDays("chiller", expected, prep, name),
      backDefaultFreshDays("chiller", expected, prep, name)
    );
    assert.equal(
      frontDefaultFreshDays("freezer", expected, prep, name),
      backDefaultFreshDays("freezer", expected, prep, name)
    );
  }
});

test("computeFreshnessStatus and recipe matching highlight urgent items", () => {
  const nowMs = Date.parse("2026-11-30T12:00:00Z");
  const spinach = {
    id: "f1",
    name: "菠菜",
    zone: "chiller",
    prepType: "raw",
    foodGroup: "veg_fungi",
    storedAt: new Date(nowMs - 6 * 86_400_000).toISOString(),
    freshDays: 5
  };
  const beef = {
    id: "f2",
    name: "卤牛腱子",
    zone: "freezer",
    prepType: "cooked",
    foodGroup: "red_meat",
    storedAt: new Date(nowMs - 10 * 86_400_000).toISOString(),
    freshDays: 45
  };

  assert.equal(computeFreshnessStatus(spinach, nowMs).level, "urgent");
  assert.equal(computeFreshnessStatus(beef, nowMs).level, "fresh");

  assert.equal(findFridgeMatchesForIngredient("牛腱子或牛腩", [spinach, beef], nowMs)[0]?.id, "f2");
  const recipeMatches = findFridgeMatchesForRecipe(
    { mainIngredients: ["牛腩", "菠菜"] },
    [beef, spinach],
    nowMs
  );
  assert.equal(recipeMatches[0]?.id, "f1");
});

test("computeFridgeStats aggregates 7/30/365 day consumption, weight, and waste rate", () => {
  const nowMs = Date.parse("2026-11-30T12:00:00Z");
  const isoAgo = (days) => new Date(nowMs - days * 86_400_000).toISOString();
  const logs = [
    { id: "l1", name: "卤牛腱子", foodGroup: "red_meat", action: "eat", grams: 300, actedAt: isoAgo(2) },
    { id: "l2", name: "西红柿", foodGroup: "veg_fungi", action: "eat", grams: 400, actedAt: isoAgo(5) },
    { id: "l3", name: "番茄", foodGroup: "veg_fungi", action: "eat", grams: 250, actedAt: isoAgo(15) },
    { id: "l4", name: "生菜", foodGroup: "veg_fungi", action: "discard", grams: 150, actedAt: isoAgo(20) },
    { id: "l5", name: "羊排", foodGroup: "red_meat", action: "eat", grams: 1000, actedAt: isoAgo(120) },
    { id: "l6", name: "旧鸡翅", foodGroup: "poultry_egg", action: "eat", grams: 500, actedAt: isoAgo(420) }
  ];

  const stats7 = computeFridgeStats(logs, 7, nowMs);
  assert.equal(stats7.eatCount, 2);
  assert.equal(stats7.eatGrams, 700);
  assert.equal(stats7.discardCount, 0);
  assert.equal(stats7.saveRate, 100);

  const stats30 = computeFridgeStats(logs, 30, nowMs);
  assert.equal(stats30.eatCount, 3);
  assert.equal(stats30.eatGrams, 950);
  assert.equal(stats30.discardCount, 1);
  assert.equal(stats30.saveRate, 75);
  assert.equal(stats30.uniqueIngredients, 2); // 西红柿 + 番茄 merged!
  assert.equal(stats30.topIngredients[0].canon, "番茄");
  assert.equal(stats30.topIngredients[0].grams, 650);

  const stats365 = computeFridgeStats(logs, 365, nowMs);
  assert.equal(stats365.eatCount, 4);
  assert.equal(stats365.eatGrams, 1950);

  const statsAll = computeFridgeStats(logs, 0, nowMs);
  assert.equal(statsAll.eatCount, 5);
  assert.equal(statsAll.eatGrams, 2450);
});
