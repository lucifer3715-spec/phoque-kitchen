import test from "node:test";
import assert from "node:assert/strict";
import { buildStockGuide, compareStockMatches, pickRecipe, recipeCover, shoppingProgress, stockHint } from "../public/js/menu.js";
import { COVER_LABELS, isCoverId } from "../public/js/covers.js";
import {
  FOOD_ICON_GROUPS, FOOD_SHEETS, foodIcon, foodIconGroup, foodIconKey, foodIconLabel
} from "../public/js/food-icons.js";

test("小屋换菜按菜谱 ID 排除上一次的结果，保留单道菜和空筛选的行为", () => {
  const one = { id: "r1", title: "蛋炒饭", imagePath: "first.jpg" };
  const two = { id: "r2", title: "蛋炒饭", coverId: "friedrice" };
  const menu = Object.freeze([one, two]);
  assert.equal(pickRecipe([]), undefined);
  assert.equal(pickRecipe([one], one.id), one);
  assert.equal(pickRecipe(menu, one.id), two);
  assert.equal(pickRecipe(menu, two.id), one);
  assert.ok(menu.includes(pickRecipe(menu, "removed")));
});

test("食材图集里每个名字能找到不同的图块，优先手选和具体名称", () => {
  const results = new Set();
  const choices = Object.values(FOOD_ICON_GROUPS).flatMap(group => group.keys);
  assert.equal(choices.length, 113);
  assert.equal(new Set(choices).size, choices.length);
  for (const [file, { icons }] of Object.entries(FOOD_SHEETS)) {
    assert.equal(Object.keys(icons).length, file === "purple-radish" ? 1 : 16);
    for (const [key, name] of Object.entries(icons)) {
      assert.ok(FOOD_ICON_GROUPS[foodIconGroup(key)].keys.includes(key));
      assert.equal(foodIconLabel(key), name);
      assert.equal(foodIconKey(name), key, name);
      results.add(foodIcon(name));
    }
  }
  assert.equal(results.size, choices.length);
  for (const [name, id] of Object.entries({
    鸡蛋: "egg", 鸡胸肉: "chicken", 鲜牛奶: "milk", 牛腩: "beef", 牛小排: "beef",
    牛油果: "avocado", 鸭蛋: "egg", 鸡蛋面条: "noodles", 素鸡: "tofu",
    西红柿: "tomato", 番茄酱: "sauce", 橄榄油: "oil", 红甜椒粉: "paprika",
    薄盐生抽: "soy", 土豆淀粉: "flour", 鸡精: "salt", 猕猴桃: "kiwi"
  })) assert.equal(foodIconKey(name, "poultry_egg"), id, name);
  assert.equal(foodIconKey("土鸡蛋", "poultry_egg", "duck"), "duck");
  assert.equal(foodIconKey("特殊名字", "seafood"), "fish");
  assert.equal(foodIcon("<script>", "constructor", "__proto__"), "");
});

test("冰激凌萝卜有独立图标，商品前缀、规格和常见写法不会误选甜品", () => {
  for (const name of ["冰激凌萝卜", "冰淇淋萝卜", "【霜打菜】冰淇淋萝卜约500g", "紫色青萝卜", "冰激凌水果萝卜"]) {
    assert.equal(foodIconKey(name, "veg_fungi"), "purpleRadish");
  }
  assert.equal(foodIconKey("冰激凌萝卜", "veg_fungi", "carrot"), "carrot");
  assert.equal(foodIconKey("香草冰激凌"), "icecream");
  assert.equal(foodIconKey("白萝卜"), "radish");
  assert.equal(foodIconKey("胡萝卜"), "carrot");
});

test("按食材主体区分品种、加工品和易混淆的调味品", () => {
  for (const [name, expected] of Object.entries({
    鸡翅中: "wings", 鸡腿: "chicken", 虾仁: "peeledShrimp", 大虾: "shrimp",
    黑猪汤骨: "bones", 猪肋排: "ribs", 黑木耳: "woodEar", 金针菇: "enoki",
    有机小平菇: "oysterMushroom", 杏鲍菇片: "kingOyster", 鹿茸菇: "shimeji",
    蘑菇: "mushroom", 松花菜: "cauliflower", 西兰花: "broccoli", 娃娃菜: "napa",
    小白菜: "greens", 圆白菜: "cabbage", 红菜苔: "choySum", 手剥冬笋肉: "bamboo",
    花生芽: "peanutSprouts", 黄豆芽: "beanSprouts", 毛豆: "peas", 白芸豆: "beans",
    花椒油: "oil", 花椒: "peppercorn", 牛油果油: "oil", 奶油黄瓜: "cucumber",
    南瓜籽: "pumpkinSeeds", 贝贝南瓜: "pumpkin", 松花蛋: "egg", 香菇菜包: "bun",
    红豆薏米水: "water", 瑞士卷: "cake", 金钱腱: "beef", 古法头抽: "soy"
  })) assert.equal(foodIconKey(name), expected, name);
  assert.notEqual(foodIconKey("豆笋"), "bamboo");
});

test("菜谱封面按手选、菜名、主料、标签的顺序匹配，索引和完整菜谱一致", () => {
  assert.equal(Object.keys(COVER_LABELS).length, 30);
  for (const [title, id] of Object.entries({
    蛋炒饭: "friedrice", 虾仁炒饭: "friedrice", 番茄炒鸡蛋: "egg", 牛肉面: "noodles",
    黄油面包: "bread", 牛肉意大利面: "pasta", 玉米排骨汤: "braise", 红烧排骨: "ribs",
    红烧茄子: "greens", 鱼香茄子: "greens", 奶香贝贝南瓜浓汤: "soup", 云吞: "wonton",
    匈牙利炖牛肉: "stew", 滑蛋肥牛: "rice", 椰汁西米露: "sweet", 拿手菜: "kitchen"
  })) assert.equal(recipeCover({ title }), id, title);
  assert.equal(recipeCover({ title: "红烧肉", coverId: "salad" }), "salad");
  assert.equal(recipeCover({ title: "红烧肉", coverId: "__proto__" }), "pork");
  for (const mainIngredients of [["鸡翅"], [{ name: "鸡翅" }]]) {
    assert.equal(recipeCover({ title: "周日特供", mainIngredients, tags: ["甜品"] }), "chicken");
  }
  assert.equal(recipeCover({ tags: ["主食"] }), "rice");
  assert.equal(isCoverId("constructor"), false);
});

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
