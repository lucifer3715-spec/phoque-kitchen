import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPantryKey as frontBuildPantryKey,
  canonicalizeIngredientName as frontCanonicalize,
  computeFreshnessStatus,
  computeFridgeStats,
  extractStepTimers,
  findFridgeMatchesForIngredient,
  findFridgeMatchesForRecipe,
  findSourcingForIngredient,
  getDefaultFreshDays as frontDefaultFreshDays,
  groupSourcingByShop,
  inferFoodGroup as frontInferFoodGroup,
  isIngredientMatch,
  mergePantryIngredients,
  parseBatchIngredients,
  parseBatchSteps,
  parseCustomItemForFridge,
  parseFullRecipeText,
  parseNumericAmount,
  parseWeightToGrams as frontParseWeightToGrams,
  scaleIngredientAmount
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
  assert.equal(stats30.weightSaveRate, Math.round((950 / (950 + 150)) * 100));
  assert.equal(stats30.filteredLogs.length, 4);

  const statsWithArchive = computeFridgeStats(logs, 0, nowMs, {
    eatCount: 10,
    eatGrams: 5000,
    discardCount: 0,
    discardGrams: 0,
    byGroup: { seafood: { count: 4, grams: 1200 } }
  });
  assert.equal(statsWithArchive.eatCount, 15);
  assert.equal(statsWithArchive.eatGrams, 7450);
});

test("parseNumericAmount & scaleIngredientAmount support compound Chinese numbers and scaling", () => {
  assert.deepEqual(parseNumericAmount("二十五个"), { value: 25, unit: "个" });
  assert.deepEqual(parseNumericAmount("1斤半"), { value: 750, unit: "g" });
  assert.deepEqual(parseNumericAmount("一个半"), { value: 1.5, unit: "个" });
  assert.equal(frontParseWeightToGrams("二十五克"), 25);
  assert.equal(frontParseWeightToGrams("一百g"), 100);

  assert.equal(scaleIngredientAmount("600g", 1.5), "900g");
  assert.equal(scaleIngredientAmount("2个", 0.5), "1个");
  assert.equal(scaleIngredientAmount("半小勺", 2), "1小勺");
  assert.equal(scaleIngredientAmount("2-3个", 2), "4-6个");
  assert.equal(scaleIngredientAmount("适量", 2), "适量");
  assert.equal(scaleIngredientAmount("", 1), "适量");
});

test("cross-form ingredient matching blocks false positives like tomato vs tomato paste", () => {
  assert.equal(isIngredientMatch("番茄", "番茄酱"), false);
  assert.equal(isIngredientMatch("番茄", "番茄膏"), false);
  assert.equal(isIngredientMatch("玉米", "玉米淀粉"), false);
  assert.equal(isIngredientMatch("玉米", "玉米粉"), false);
  assert.equal(isIngredientMatch("花生", "花生油"), false);
  assert.equal(isIngredientMatch("大蒜", "大蒜粉"), false);

  assert.equal(isIngredientMatch("卤牛腱子", "牛腱子或牛腩"), true);
  assert.equal(isIngredientMatch("红甜椒粉", "匈牙利红甜椒粉"), true);

  const sourcingItems = [
    { id: "s_tom", name: "番茄", category: "main", rating: "must" }
  ];
  assert.equal(
    findSourcingForIngredient("番茄膏", sourcingItems, { preferredCategory: "seasoning" }),
    null
  );
});

test("extractStepTimers detects hours, minutes, seconds while ignoring false positives like 七分熟", () => {
  assert.deepEqual(extractStepTimers("小火慢炖 1 小时后放入土豆再炖 30 分钟，焯水十秒"), [
    { label: "1小时", seconds: 3600 },
    { label: "30分钟", seconds: 1800 },
    { label: "十秒", seconds: 10 }
  ]);
  assert.deepEqual(extractStepTimers("炖 1个半小时，再焖 1小时20分"), [
    { label: "1个半小时", seconds: 5400 },
    { label: "1小时20分", seconds: 4800 }
  ]);
  assert.deepEqual(extractStepTimers("烤 15-20 分钟"), [{ label: "15-20分钟", seconds: 1200 }]);
  assert.deepEqual(extractStepTimers("牛排煎至七分熟，碗盛八分满，十分入味"), []);
});

test("parseFullRecipeText parses structured and unstructured pasted recipe text", () => {
  const structured = parseFullRecipeText(`
    菜名：黑椒牛柳
    【主料】
    牛里脊 300g，洋葱 半个，青椒 1个
    【调料】
    生抽 1勺，黑胡椒粉 1小勺，玉米淀粉 1勺
    【做法】
    1. 牛里脊切条抓匀淀粉腌制10分钟
    2. 热锅大火爆炒出锅
    【小贴士】
    牛肉别炒太久会老
  `);
  assert.equal(structured.title, "黑椒牛柳");
  assert.equal(structured.mainIngredients.length, 3);
  assert.equal(structured.seasonings.length, 3);
  assert.equal(structured.steps.length, 2);
  assert.equal(structured.tips, "牛肉别炒太久会老");

  const headerless = parseFullRecipeText(`
    蒜蓉炒油麦菜
    油麦菜 1把
    大蒜 4瓣
    食用油 1勺
    1. 热锅下油爆香蒜末，放入油麦菜大火快炒1分钟出锅
  `);
  assert.equal(headerless.title, "蒜蓉炒油麦菜");
  assert.deepEqual(headerless.mainIngredients, [{ name: "油麦菜", amount: "1把" }]);
  assert.equal(headerless.seasonings.length, 2);
  assert.equal(headerless.steps.length, 1);
});

test("groupSourcingByShop separates online shops for bundling and merges unified supermarkets", () => {
  const items = [
    { id: "1", name: "牛腱子", channel: "山姆会员店", shopOrBrand: "Member's Mark", rating: "must" },
    { id: "2", name: "小青柠汁", channel: "山姆会员店", shopOrBrand: "MM 自营", rating: "good" },
    { id: "3", name: "红甜椒粉", channel: "淘宝", shopOrBrand: "可达怡旗舰店", rating: "must" },
    { id: "4", name: "迷迭香", channel: "淘宝", shopOrBrand: "可达怡旗舰店", rating: "good" },
    { id: "5", name: "花胶", channel: "淘宝", shopOrBrand: "粤海干货铺", rating: "try" }
  ];
  const groups = groupSourcingByShop(items, "shop");
  const sams = groups.find((g) => g.key === "山姆会员店");
  const taobao1 = groups.find((g) => g.key === "淘宝 · 可达怡旗舰店");
  const taobao2 = groups.find((g) => g.key === "淘宝 · 粤海干货铺");
  assert.equal(sams.items.length, 2);
  assert.equal(taobao1.items.length, 2);
  assert.equal(taobao2.items.length, 1);
});

test("parseCustomItemForFridge extracts name, weight/quantity, and sourcing metadata cleanly", () => {
  const sourcingItems = [
    {
      id: "src1",
      name: "牛腱子",
      category: "main",
      channel: "山姆会员店",
      shopOrBrand: "Member's Mark 进口谷饲牛腱",
      priceNote: "约 98元 / 1.5kg",
      tags: ["冷冻耐囤"]
    },
    {
      id: "src2",
      name: "贝贝南瓜",
      category: "main",
      channel: "盒马",
      shopOrBrand: "云南直采小贝贝南瓜",
      priceNote: "约 14.9元 / 2个",
      tags: ["凑单顺手买"]
    },
    {
      id: "src3",
      name: "匈牙利红甜椒粉",
      category: "seasoning",
      channel: "淘宝",
      shopOrBrand: "可达怡旗舰店",
      priceNote: "约 28元 / 瓶",
      tags: []
    }
  ];

  const beef = parseCustomItemForFridge(
    "牛腱子（山姆会员店·Member's Mark 进口谷饲牛腱）",
    sourcingItems
  );
  assert.equal(beef.name, "牛腱子");
  assert.equal(beef.grams, 1500);
  assert.equal(beef.quantityNote, "");
  assert.equal(beef.note, "采购自：山姆会员店·Member's Mark 进口谷饲牛腱");
  assert.deepEqual(beef.tags, ["冷冻耐囤"]);

  const truncatedBeef = parseCustomItemForFridge(
    "牛腱子（山姆会员店·Member's Mark 进口谷",
    sourcingItems
  );
  assert.equal(truncatedBeef.name, "牛腱子");
  assert.equal(truncatedBeef.grams, 1500);

  const pumpkin = parseCustomItemForFridge("贝贝南瓜（盒马·云南直采小贝贝南瓜）", sourcingItems);
  assert.equal(pumpkin.name, "贝贝南瓜");
  assert.equal(pumpkin.grams, null);
  assert.equal(pumpkin.quantityNote, "2个");

  const paprika = parseCustomItemForFridge("匈牙利红甜椒粉（淘宝·可达怡旗舰店）", sourcingItems);
  assert.equal(paprika.name, "匈牙利红甜椒粉");
  assert.equal(paprika.quantityNote, "1瓶");
  assert.equal(paprika.category, "seasoning");

  assert.deepEqual(parseCustomItemForFridge("排骨 500g", sourcingItems), {
    name: "排骨",
    grams: 500,
    quantityNote: "",
    note: "",
    category: null,
    tags: []
  });
  assert.deepEqual(parseCustomItemForFridge("牛腩（1斤半）", sourcingItems), {
    name: "牛腩",
    grams: 750,
    quantityNote: "",
    note: "",
    category: null,
    tags: []
  });
  assert.deepEqual(parseCustomItemForFridge("一盒鲜牛奶", sourcingItems), {
    name: "鲜牛奶",
    grams: null,
    quantityNote: "一盒",
    note: "",
    category: null,
    tags: []
  });
  assert.deepEqual(parseCustomItemForFridge("五花肉", sourcingItems), {
    name: "五花肉",
    grams: null,
    quantityNote: "",
    note: "",
    category: null,
    tags: []
  });
});
