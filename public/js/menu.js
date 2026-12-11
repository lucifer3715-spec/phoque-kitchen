import {
  canonicalizeIngredientName,
  computeFreshnessStatus,
  findFridgeMatchesForIngredient
} from "./domain-shared.js";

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

export function recipeCover(recipe) {
  const title = recipe.title || "";
  if (/汤|羹|粥|糊/.test(title)) return "soup";
  if (/面|粉|拉面|意粉/.test(title)) return "noodles";
  if (/蛋|饭|便当/.test(title)) return "rice";
  if (/炖|烧|煲|牛|肉|鸡|排骨/.test(title)) return "stew";
  if (recipe.tags?.includes("素菜") || /沙拉|菜|瓜|豆|菇/.test(title)) return "greens";
  return "kitchen";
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
