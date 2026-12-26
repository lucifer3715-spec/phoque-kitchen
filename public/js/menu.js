import {
  canonicalizeIngredientName,
  computeFreshnessStatus,
  findFridgeMatchesForIngredient
} from "./domain-shared.js";
import { isCoverId } from "./covers.js";

// 列表已经过权限、搜索和标签筛选。连点锅时有别的选择才跳过上道菜。
export function pickRecipe(recipes, previousId) {
  if (recipes.length < 2) return recipes[0];
  const choices = previousId ? recipes.filter(item => item.id !== previousId) : recipes;
  return choices[Math.floor(Math.random() * choices.length)];
}

export function buildStockGuide(recipes, stock, now = Date.now()) {
  const ingredients = new Map();
  const dishes = new Map();
  let count = 0;
  for (const recipe of recipes) {
    const seen = new Set();
    const missing = [];
    let first = null;
    let urgent = null;
    for (const raw of recipe.mainIngredients || []) {
      const name = typeof raw === "string" ? raw : raw?.name;
      const key = canonicalizeIngredientName(name);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      if (!ingredients.has(key)) {
        ingredients.set(key, findFridgeMatchesForIngredient(name, stock, now)[0] || null);
      }
      const item = ingredients.get(key);
      if (!item) {
        missing.push(name);
        continue;
      }
      first ??= item;
      if (!urgent && computeFreshnessStatus(item, now).level === "urgent") urgent = item;
    }
    if (!first) continue;
    count += 1;
    dishes.set(recipe.id, { first, urgent, missing, total: seen.size });
  }
  return { dishes, count };
}

export function compareStockMatches(left, right) {
  return left.missing.length - right.missing.length ||
    Number(Boolean(right.urgent)) - Number(Boolean(left.urgent)) ||
    right.total - left.total;
}

export function stockHint(match) {
  if (!match) return "";
  if (!match.missing.length) return `主料都在冰箱 · ${match.total} 样`;
  if (match.missing.length === 1) return `还缺 ${match.missing[0]}`;
  return `还缺 ${match.missing.length} 样主料`;
}

// 成菜的做法优先于原料，例如虾仁炒饭、牛肉面和排骨汤。
const dishPatterns = [
  [/蛋糕|布丁|蛋挞|曲奇|饼干|甜点|甜品|提拉米苏|慕斯|冰淇淋|糕点/, "cake"],
  [/面包|吐司|三明治|贝果|汉堡|可颂|法棍|烘焙/, "bread"],
  [/汤圆|元宵|糖水|甜汤|红豆沙|绿豆汤|银耳羹|西米露|双皮奶/, "sweet"],
  [/奶茶|饮品|饮料|果汁|柠檬水|咖啡|奶昔|果茶|气泡水|豆浆/, "drink"],
  [/饺|锅贴/, "dumplings"], [/馄饨|云吞|抄手|扁食/, "wonton"],
  [/包子|小笼包|生煎包|叉烧包|流沙包|馒头|花卷|烧麦|灌汤包/, "bao"],
  [/饼|披萨/, "pancake"], [/粥|稀饭|米糊/, "porridge"],
  [/意面|意大利面|意粉|通心粉|螺旋面|pasta|spaghetti/i, "pasta"],
  [/面(?!粉|糊)|米粉|螺蛳粉|酸辣粉|河粉|炒粉|米线|粉丝|粉条|乌冬/, "noodles"],
  [/炒饭|炒米饭|扬州饭/, "friedrice"], [/咖喱/, "curry"],
  [/盖浇|盖饭|拌饭|焖饭|煲仔饭|便当|蛋包饭|滑蛋肥牛|丼|米饭|饭团/, "rice"],
  [/火锅|麻辣烫|冒菜|麻辣香锅|寿喜锅|干锅/, "hotpot"],
  [/浓汤|南瓜汤|奶油汤|羹|浓糊/, "soup"], [/汤|炖盅/, "braise"],
  [/豆腐|豆干|腐竹|千张|素鸡/, "tofu"], [/凉拌|沙拉|凉菜|拍黄瓜|冷盘/, "salad"],
  [/炖牛|牛腩|红酒牛|土豆烧牛|匈牙利|goulash/i, "stew"],
  [/鱼香肉|回锅肉|五花肉|红烧肉|东坡肉|扣肉|叉烧|猪蹄/, "pork"],
  [/排骨|小排|肋排|糖醋里脊|咕咾肉|咕噜肉/, "ribs"],
  [/虾|蟹/, "shrimp"], [/鱼(?!香)|鲈|鲑|海鲜|水产|蛤|扇贝|鱿/, "fish"],
  [/鸡蛋|炒蛋|蒸蛋|煎蛋|滑蛋|皮蛋|蛋卷|荷包蛋|鸭蛋/, "egg"],
  [/鸡(?!毛菜|枞|油菌)|鸭|鹅|禽肉/, "chicken"], [/牛(?!奶|油)|肥羊|羊肉|肉丝|肉片|肉末/, "beef"],
  [/菇|木耳|菌|蘑/, "mushroom"], [/肉|炖|焖|煲/, "stew"],
  [/鸡毛菜|青菜|白菜|菠菜|包菜|生菜|油菜|空心菜|素菜|菜心|萝卜|蔬|茄|笋|瓜|豆|藕|蒜|椒|芹|青葱|素食|西兰花/, "greens"],
  [/主食|饭$/, "rice"]
];

function matchDish(text) {
  return dishPatterns.find(([pattern]) => pattern.test(text))?.[1];
}

export function recipeCover(recipe) {
  if (isCoverId(recipe.coverId)) return recipe.coverId;
  const titleMatch = matchDish(recipe.title || "");
  if (titleMatch) return titleMatch;
  // 索引存的是食材名，编辑器和完整备份存的是食材对象。
  for (const ingredient of recipe.mainIngredients || []) {
    const match = matchDish(typeof ingredient === "string" ? ingredient : ingredient?.name || "");
    if (match) return match;
  }
  return matchDish((recipe.tags || []).join(" ")) || "kitchen";
}

export function shoppingProgress(merged, wishlist, pendingOnly) {
  const custom = wishlist.customItems || [];
  const unchecked = (group) => !wishlist.checkedIngredients?.[group.key];
  const main = merged.mainGroups.filter(unchecked);
  const seasoning = merged.seasoningGroups.filter(unchecked);
  const extras = custom.filter((item) => !item.checked);
  return {
    total: merged.mainGroups.length + merged.seasoningGroups.length + custom.length,
    pending: main.length + seasoning.length + extras.length,
    mainGroups: pendingOnly ? main : merged.mainGroups,
    seasoningGroups: pendingOnly ? seasoning : merged.seasoningGroups,
    custom: pendingOnly ? extras : custom
  };
}
