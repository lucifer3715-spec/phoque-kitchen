import { bytesToBase64 } from "./auth.js";
import { createHash, randomUUID } from "node:crypto";
import { isFoodIconId } from "../public/js/food-icons.js";
import { isCoverId } from "../public/js/covers.js";
import {
  CHINESE_NUM_MAP,
  FOOD_GROUPS,
  INGREDIENT_SYNONYMS,
  WEIGHT_UNIT_FACTORS,
  buildPantryKey,
  canonicalizeIngredientName,
  computeFridgeStats,
  getDefaultFreshDays,
  inferFoodGroup,
  parseWeightToGrams
} from "../public/js/domain-shared.js";

export {
  CHINESE_NUM_MAP,
  FOOD_GROUPS,
  INGREDIENT_SYNONYMS,
  WEIGHT_UNIT_FACTORS,
  buildPantryKey,
  canonicalizeIngredientName,
  computeFridgeStats,
  getDefaultFreshDays,
  inferFoodGroup,
  parseWeightToGrams
};

export const DEFAULT_TAGS = [
  { name: "拿手菜", emoji: "⭐", color: "gold" },
  { name: "肉菜", emoji: "🍖", color: "coral" },
  { name: "素菜", emoji: "🥬", color: "sage" },
  { name: "汤羹", emoji: "🍲", color: "sky" },
  { name: "冬季菜", emoji: "❄️", color: "sky" },
  { name: "快手下饭", emoji: "🍚", color: "gold" },
  { name: "主食面点", emoji: "🍜", color: "wheat" },
  { name: "甜点小食", emoji: "🍮", color: "coral" }
];

export function createHttpError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

export function isValidEntityId(id) {
  return /^[a-zA-Z0-9_-]{3,80}$/.test(String(id || ""));
}

export function isValidImagePath(filePath) {
  return /^data\/images\/[a-zA-Z0-9_.-]+$/.test(String(filePath || "")) && !filePath.includes("..");
}

export function createEmptyIndex() {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    tags: DEFAULT_TAGS.map((t) => ({ ...t })),
    recipes: []
  };
}

export function createEmptyWishlist() {
  return {
    version: 1,
    items: [],
    checkedIngredients: {},
    customItems: [],
    feedCount: 0,
    history: [],
    updatedAt: new Date().toISOString()
  };
}

export function createEmptySourcing() {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    items: []
  };
}

export function createEmptyFridge() {
  return {
    version: 2,
    updatedAt: new Date().toISOString(),
    items: []
  };
}

export function generateFridgeItemId() {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 6);
  return `frg_${ts}_${rand}`;
}

export function generateFridgeLogId() {
  return `flog_${randomUUID()}`;
}

export function normalizeFridgeItem(raw, now = new Date().toISOString()) {
  if (!raw || typeof raw !== "object") return null;
  const name = String(raw.name || "").trim().slice(0, 50);
  if (!name) return null;
  const zone = ["freezer", "chiller", "pantry"].includes(raw.zone) ? raw.zone : "chiller";
  const prepType = ["raw", "cooked", "ready"].includes(raw.prepType) ? raw.prepType : "raw";
  const foodGroup = FOOD_GROUPS[raw.foodGroup]
    ? raw.foodGroup
    : inferFoodGroup(name, prepType);
  const weightSource =
    raw.grams !== undefined && raw.grams !== null && raw.grams !== ""
      ? raw.grams
      : raw.weightText;
  const grams = parseWeightToGrams(weightSource);
  const packGrams = parseWeightToGrams(raw.packGrams);
  const storedMs = Date.parse(raw.storedAt || "");
  const storedAt = Number.isFinite(storedMs) ? new Date(storedMs).toISOString() : now;
  const parsedFresh = Number(raw.freshDays);
  const freshDays =
    Number.isFinite(parsedFresh) && parsedFresh >= 1 && parsedFresh <= 365
      ? Math.round(parsedFresh)
      : getDefaultFreshDays(zone, foodGroup, prepType, name);

  return {
    id: isValidEntityId(raw.id) ? String(raw.id) : generateFridgeItemId(),
    name,
    ...(isFoodIconId(raw.iconId) ? { iconId: raw.iconId } : {}),
    zone,
    prepType,
    foodGroup,
    grams,
    quantityNote: String(raw.quantityNote || "").trim().slice(0, 30),
    ...(isValidEntityId(raw.packBatch) ? { packBatch: raw.packBatch } : {}),
    ...(isValidEntityId(raw.packBatch) && grams && packGrams > grams ? { packGrams } : {}),
    storedAt,
    freshDays,
    note: String(raw.note || "").trim().slice(0, 200),
    createdAt: raw.createdAt || now,
    updatedAt: raw.updatedAt || now
  };
}

export function normalizeFridgeLog(raw, now = new Date().toISOString()) {
  if (!raw || typeof raw !== "object") return null;
  const name = String(raw.name || "").trim().slice(0, 50);
  if (!name) return null;
  const zone = ["freezer", "chiller", "pantry"].includes(raw.zone) ? raw.zone : "chiller";
  const prepType = ["raw", "cooked", "ready"].includes(raw.prepType) ? raw.prepType : "raw";
  const foodGroup = FOOD_GROUPS[raw.foodGroup]
    ? raw.foodGroup
    : inferFoodGroup(name, prepType);
  const action = raw.action === "discard" ? "discard" : "eat";
  const grams = parseWeightToGrams(raw.grams);
  const storedMs = Date.parse(raw.storedAt || "");
  const actedMs = Date.parse(raw.actedAt || "");
  return {
    id: isValidEntityId(raw.id) ? String(raw.id) : generateFridgeLogId(),
    itemId: isValidEntityId(raw.itemId) ? String(raw.itemId) : "",
    name,
    ...(isFoodIconId(raw.iconId) ? { iconId: raw.iconId } : {}),
    foodGroup,
    prepType,
    zone,
    action,
    grams,
    quantityNote: String(raw.quantityNote || "").trim().slice(0, 30),
    ...(isValidEntityId(raw.packBatch) ? {
      packBatch: raw.packBatch, packGrams: parseWeightToGrams(raw.packGrams),
      note: String(raw.note || "").slice(0, 200), freshDays: raw.freshDays
    } : {}),
    storedAt: Number.isFinite(storedMs) ? new Date(storedMs).toISOString() : now,
    actedAt: Number.isFinite(actedMs) ? new Date(actedMs).toISOString() : now,
    recipeTitle: String(raw.recipeTitle || "").trim().slice(0, 60)
  };
}

function normalizeArchivedStats(raw) {
  if (!raw || typeof raw !== "object") return null;
  const byGroup = {};
  if (raw.byGroup && typeof raw.byGroup === "object") {
    for (const [k, v] of Object.entries(raw.byGroup)) {
      const gKey = FOOD_GROUPS[k] ? k : "other";
      const count = Number(v?.count);
      const grams = Number(v?.grams);
      if ((Number.isFinite(count) && count > 0) || (Number.isFinite(grams) && grams > 0)) {
        if (!byGroup[gKey]) byGroup[gKey] = { count: 0, grams: 0 };
        if (Number.isFinite(count) && count > 0) byGroup[gKey].count += Math.round(count);
        if (Number.isFinite(grams) && grams > 0) {
          byGroup[gKey].grams = Math.round((byGroup[gKey].grams + grams) * 10) / 10;
        }
      }
    }
  }
  const eatCount =
    Number.isFinite(raw.eatCount) && raw.eatCount > 0 ? Math.round(raw.eatCount) : 0;
  const eatGrams =
    Number.isFinite(raw.eatGrams) && raw.eatGrams > 0
      ? Math.round(raw.eatGrams * 10) / 10
      : 0;
  const discardCount =
    Number.isFinite(raw.discardCount) && raw.discardCount > 0
      ? Math.round(raw.discardCount)
      : 0;
  const discardGrams =
    Number.isFinite(raw.discardGrams) && raw.discardGrams > 0
      ? Math.round(raw.discardGrams * 10) / 10
      : 0;
  if (eatCount === 0 && eatGrams === 0 && discardCount === 0 && discardGrams === 0) {
    return null;
  }
  return { eatCount, eatGrams, discardCount, discardGrams, byGroup };
}

export function normalizeFridge(raw) {
  const base = createEmptyFridge();
  if (!raw || typeof raw !== "object") return base;
  const items = [];
  const itemSeen = new Set();
  for (const rawItem of Array.isArray(raw.items) ? raw.items : []) {
    const norm = normalizeFridgeItem(rawItem, base.updatedAt);
    if (!norm || itemSeen.has(norm.id)) continue;
    itemSeen.add(norm.id);
    items.push(norm);
  }
  return {
    version: 2,
    updatedAt: raw.updatedAt || base.updatedAt,
    ...(Array.isArray(raw.scans) ? {
      scans: raw.scans.filter((scan) =>
        ["in", "out"].includes(scan?.mode) && Array.isArray(scan.hashes) &&
        scan.hashes.length <= 5 && scan.hashes.every(isScanHash) &&
        typeof scan.at === "string" && Date.parse(scan.at) > Date.now() - 30 * 86400000
      ).slice(-80).map(({ mode, hashes, at }) => ({ mode, hashes, at }))
    } : {}),
    ...(Array.isArray(raw.labelAliases) ? {
      labelAliases: raw.labelAliases.filter((pair) => typeof pair?.label === "string" &&
        typeof pair?.name === "string").slice(-100).map(({ label, name }) => ({
        label: label.slice(0, 50), name: name.slice(0, 50)
      }))
    } : {}),
    items
  };
}

function normalizeFridgeLogsArray(rawLogs, fallbackNow = new Date().toISOString()) {
  const logs = [];
  const logSeen = new Set();
  for (const rawLog of Array.isArray(rawLogs) ? rawLogs : []) {
    const norm = normalizeFridgeLog(rawLog, fallbackNow);
    if (!norm || logSeen.has(norm.id)) continue;
    logSeen.add(norm.id);
    logs.push(norm);
  }
  logs.sort((a, b) => String(b.actedAt || "").localeCompare(String(a.actedAt || "")));
  return logs;
}

function getLogYear(log, fallbackYear) {
  const rawYear = String(log?.actedAt || "").slice(0, 4);
  return /^\d{4}$/.test(rawYear) ? rawYear : fallbackYear;
}

function computeArchivedStatsDelta(rawArchivedStats, archiveLogs) {
  const base = normalizeArchivedStats(rawArchivedStats);
  if (!base) return null;

  const round1 = (n) => Math.round(n * 10) / 10;
  const delta = {
    eatCount: base.eatCount || 0,
    eatGrams: base.eatGrams || 0,
    discardCount: base.discardCount || 0,
    discardGrams: base.discardGrams || 0,
    byGroup: {}
  };
  for (const [k, v] of Object.entries(base.byGroup || {})) {
    delta.byGroup[k] = { count: v.count || 0, grams: v.grams || 0 };
  }

  for (const log of archiveLogs) {
    const g = Number.isFinite(log.grams) && log.grams > 0 ? log.grams : 0;
    if (log.action === "discard") {
      delta.discardCount = Math.max(0, delta.discardCount - 1);
      delta.discardGrams = Math.max(0, round1(delta.discardGrams - g));
    } else {
      delta.eatCount = Math.max(0, delta.eatCount - 1);
      delta.eatGrams = Math.max(0, round1(delta.eatGrams - g));
      const gKey =
        log.foodGroup && FOOD_GROUPS[log.foodGroup]
          ? log.foodGroup
          : inferFoodGroup(log.name, log.prepType);
      if (delta.byGroup[gKey]) {
        delta.byGroup[gKey].count = Math.max(0, (delta.byGroup[gKey].count || 0) - 1);
        delta.byGroup[gKey].grams = Math.max(0, round1((delta.byGroup[gKey].grams || 0) - g));
        if (delta.byGroup[gKey].count === 0 && delta.byGroup[gKey].grams === 0) {
          delete delta.byGroup[gKey];
        }
      }
    }
  }

  return normalizeArchivedStats(delta);
}

function mergeArchivedStats(a, b) {
  const na = normalizeArchivedStats(a);
  const nb = normalizeArchivedStats(b);
  if (!na) return nb;
  if (!nb) return na;
  const round1 = (n) => Math.round(n * 10) / 10;
  const byGroup = {};
  for (const src of [na.byGroup, nb.byGroup]) {
    for (const [k, v] of Object.entries(src || {})) {
      if (!byGroup[k]) byGroup[k] = { count: 0, grams: 0 };
      byGroup[k].count += v.count || 0;
      byGroup[k].grams = round1(byGroup[k].grams + (v.grams || 0));
    }
  }
  return {
    eatCount: na.eatCount + nb.eatCount,
    eatGrams: round1(na.eatGrams + nb.eatGrams),
    discardCount: na.discardCount + nb.discardCount,
    discardGrams: round1(na.discardGrams + nb.discardGrams),
    byGroup
  };
}

export function normalizeIndex(raw) {
  const base = createEmptyIndex();
  if (!raw || typeof raw !== "object") return base;
  return {
    version: 1,
    updatedAt: raw.updatedAt || base.updatedAt,
    tags: Array.isArray(raw.tags) && raw.tags.length > 0 ? raw.tags : base.tags,
    recipes: Array.isArray(raw.recipes) ? raw.recipes : []
  };
}

export function normalizeWishlist(raw) {
  const base = createEmptyWishlist();
  if (!raw || typeof raw !== "object") return base;
  return {
    version: 1,
    items: Array.isArray(raw.items) ? raw.items : [],
    checkedIngredients:
      raw.checkedIngredients && typeof raw.checkedIngredients === "object"
        ? { ...raw.checkedIngredients }
        : {},
    customItems: Array.isArray(raw.customItems) ? raw.customItems : [],
    feedCount: Number.isFinite(raw.feedCount) ? raw.feedCount : 0,
    history: Array.isArray(raw.history) ? raw.history : [],
    updatedAt: raw.updatedAt || base.updatedAt
  };
}

export function generateSourcingId() {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 6);
  return `src_${ts}_${rand}`;
}

export function normalizeSourcingItem(item, now = new Date().toISOString()) {
  if (!item || typeof item !== "object") return null;
  const name = String(item.name || "").trim().slice(0, 50);
  if (!name) return null;
  const category = ["main", "seasoning", "other"].includes(item.category)
    ? item.category
    : "main";
  const rating = ["must", "good", "try"].includes(item.rating) ? item.rating : "must";
  const id = isValidEntityId(item.id) ? String(item.id) : generateSourcingId();
  const tags = normalizeTagNames(item.tags)
    .map((t) => t.slice(0, 20))
    .filter(Boolean)
    .slice(0, 12);
  return {
    id,
    name,
    ...(isFoodIconId(item.iconId) ? { iconId: item.iconId } : {}),
    category,
    channel: String(item.channel || "").trim().slice(0, 30),
    shopOrBrand: String(item.shopOrBrand || "").trim().slice(0, 80),
    priceNote: String(item.priceNote || "").trim().slice(0, 60),
    linkOrCode: String(item.linkOrCode || "").trim().slice(0, 300),
    rating,
    tags,
    note: String(item.note || "").trim().slice(0, 300),
    createdAt: item.createdAt || now,
    updatedAt: item.updatedAt || now
  };
}

export function normalizeSourcing(raw) {
  const base = createEmptySourcing();
  if (!raw || typeof raw !== "object") return base;
  const items = [];
  const seen = new Set();
  for (const rawItem of Array.isArray(raw.items) ? raw.items : []) {
    const normalized = normalizeSourcingItem(rawItem, base.updatedAt);
    if (!normalized || seen.has(normalized.id)) continue;
    seen.add(normalized.id);
    items.push(normalized);
  }
  return {
    version: 1,
    updatedAt: raw.updatedAt || base.updatedAt,
    items
  };
}

export function normalizeIngredientList(list) {
  if (!Array.isArray(list)) return [];
  const cleaned = [];
  for (const item of list) {
    if (!item) continue;
    if (typeof item === "string") {
      const name = item.trim();
      if (name) cleaned.push({ name, amount: "" });
    } else {
      const name = String(item.name || "").trim();
      const amount = String(item.amount || "").trim();
      if (name) cleaned.push({ name, amount });
    }
  }
  return cleaned;
}

export function normalizeSteps(steps) {
  if (!Array.isArray(steps)) return [];
  return steps.map((s) => String(s || "").trim()).filter(Boolean);
}

export function normalizeTagNames(tags) {
  if (!Array.isArray(tags)) return [];
  const seen = new Set();
  const result = [];
  for (const raw of tags) {
    const name = String(raw || "").trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    result.push(name);
  }
  return result;
}

export function buildRecipeSummary(recipe) {
  const tips = String(recipe.tips || "").trim();
  return {
    id: recipe.id,
    title: recipe.title,
    tags: normalizeTagNames(recipe.tags),
    mainIngredients: (recipe.mainIngredients || []).map((x) => x.name),
    seasonings: (recipe.seasonings || []).map((x) => x.name),
    status: recipe.status === "draft" ? "draft" : "complete",
    imagePath: recipe.imagePath || null,
    ...(isCoverId(recipe.coverId) ? { coverId: recipe.coverId } : {}),
    notePreview: tips.length > 60 ? `${tips.slice(0, 60)}...` : tips,
    cookCount: Number.isFinite(recipe.cookCount) ? recipe.cookCount : 0,
    lastCookedAt: recipe.lastCookedAt || null,
    createdAt: recipe.createdAt,
    updatedAt: recipe.updatedAt
  };
}

export function mergeTagsIntoIndex(index, tagNames) {
  const existing = new Set((index.tags || []).map((t) => t.name));
  const palette = ["sky", "gold", "coral", "sage", "wheat"];
  for (const name of tagNames) {
    if (!existing.has(name)) {
      existing.add(name);
      const color = palette[index.tags.length % palette.length];
      index.tags.push({ name, emoji: "🏷️", color });
    }
  }
}

export function pruneCheckedIngredients(wishlist, index) {
  if (!wishlist?.checkedIngredients || typeof wishlist.checkedIngredients !== "object") {
    return false;
  }
  const summaryMap = new Map((index?.recipes || []).map((r) => [r.id, r]));
  const activeKeys = new Set();
  for (const item of wishlist.items || []) {
    const summary = summaryMap.get(item.recipeId);
    if (!summary) continue;
    for (const ingName of summary.mainIngredients || []) {
      const key = buildPantryKey("main", ingName);
      if (key !== "main:") activeKeys.add(key);
    }
    for (const seaName of summary.seasonings || []) {
      const key = buildPantryKey("sea", seaName);
      if (key !== "sea:") activeKeys.add(key);
    }
  }
  let removed = false;
  for (const key of Object.keys(wishlist.checkedIngredients)) {
    if (!activeKeys.has(key)) {
      delete wishlist.checkedIngredients[key];
      removed = true;
    }
  }
  return removed;
}

export function generateRecipeId() {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 6);
  return `rec_${ts}_${rand}`;
}

export function getSeedRecipes() {
  const now = new Date().toISOString();
  return [
    {
      id: "rec_seed_goulash",
      title: "匈牙利炖牛肉 Goulash",
      tags: ["肉菜", "冬季菜", "拿手菜"],
      mainIngredients: [
        { name: "牛腱子或牛腩", amount: "600g" },
        { name: "洋葱", amount: "2个" },
        { name: "土豆", amount: "2个" },
        { name: "胡萝卜", amount: "1根" },
        { name: "番茄", amount: "2个" }
      ],
      seasonings: [
        { name: "匈牙利红甜椒粉 Paprika", amount: "2大勺" },
        { name: "番茄膏", amount: "1大勺" },
        { name: "葛缕子粉或孜然", amount: "半小勺" },
        { name: "大蒜", amount: "4瓣" },
        { name: "黄油", amount: "20g" },
        { name: "盐与黑胡椒", amount: "适量" }
      ],
      steps: [
        "牛腩切 3cm 大块擦干水分；洋葱切丝，土豆和胡萝卜切滚刀块。",
        "锅中融化黄油和少许橄榄油，中小火把洋葱炒至焦糖微黄，加入蒜末炒香。",
        "离火拌入红甜椒粉避免炒糊，再倒回牛肉块大火翻炒变色，加入番茄膏和去皮番茄块。",
        "加温水或牛高汤没过食材，小火慢炖 1 小时后放入土豆和胡萝卜再炖 30 分钟，最后加盐和黑胡椒调味。"
      ],
      tips: "红甜椒粉一定要稍微离火拌匀，不然容易苦；第二天复热配法棍或米饭更香！",
      status: "complete",
      imagePath: null,
      cookCount: 3,
      lastCookedAt: null,
      createdAt: now,
      updatedAt: now
    },
    {
      id: "rec_seed_tomato_beef",
      title: "番茄滑蛋肥牛",
      tags: ["快手下饭", "肉菜"],
      mainIngredients: [
        { name: "肥牛卷", amount: "250g" },
        { name: "番茄", amount: "3个" },
        { name: "鸡蛋", amount: "3个" }
      ],
      seasonings: [
        { name: "生抽", amount: "1.5勺" },
        { name: "番茄酱", amount: "1勺" },
        { name: "白糖", amount: "1小勺" },
        { name: "料酒", amount: "1勺" },
        { name: "葱花", amount: "少许" }
      ],
      steps: [
        "肥牛卷冷水下锅加少许料酒焯水变色立刻捞出；鸡蛋打散加少许温水滑炒成嫩蛋盛出。",
        "锅中炒香葱白，倒入去皮切丁的番茄炒出沙，加番茄酱、生抽、白糖煮出浓郁汤汁。",
        "倒回肥牛和嫩滑鸡蛋翻拌裹匀汤汁，撒葱花出锅。"
      ],
      tips: "肥牛焯水十秒变色就捞出来，千万别煮老啦，汤汁拌米饭超绝。",
      status: "complete",
      imagePath: null,
      cookCount: 5,
      lastCookedAt: null,
      createdAt: now,
      updatedAt: now
    },
    {
      id: "rec_seed_pumpkin_soup",
      title: "奶香贝贝南瓜浓汤",
      tags: ["汤羹", "素菜", "冬季菜"],
      mainIngredients: [
        { name: "贝贝南瓜", amount: "1个" },
        { name: "洋葱", amount: "半个" },
        { name: "淡奶油或牛奶", amount: "150ml" }
      ],
      seasonings: [
        { name: "黄油", amount: "15g" },
        { name: "海盐", amount: "少许" },
        { name: "现磨黑胡椒", amount: "少许" }
      ],
      steps: [
        "贝贝南瓜去籽切块蒸熟或炒软，洋葱切碎用黄油小火炒香。",
        "把南瓜、洋葱和适量清水放入破壁机打至细腻顺滑。",
        "倒回奶锅小火加热，拌入淡奶油/牛奶，加少许海盐与黑胡椒即可。"
      ],
      tips: "冷天晚上配烤吐司喝一碗，从胃暖到脚趾～",
      status: "complete",
      imagePath: null,
      cookCount: 2,
      lastCookedAt: null,
      createdAt: now,
      updatedAt: now
    }
  ];
}

export function getSeedSourcing() {
  const now = new Date().toISOString();
  return [
    {
      id: "src_seed_beef",
      name: "牛腱子",
      category: "main",
      channel: "山姆会员店",
      shopOrBrand: "Member's Mark 进口谷饲牛腱",
      priceNote: "约 98元 / 1.5kg",
      linkOrCode: "",
      rating: "must",
      tags: ["冷冻耐囤"],
      note: "筋膜分布很匀称，切大块慢炖香而不柴，分装冷冻能吃好几顿。",
      createdAt: now,
      updatedAt: now
    },
    {
      id: "src_seed_paprika",
      name: "匈牙利红甜椒粉",
      category: "seasoning",
      channel: "淘宝",
      shopOrBrand: "可达怡 Kotanyi Sweet Paprika",
      priceNote: "约 28元 / 瓶",
      linkOrCode: "",
      rating: "must",
      tags: ["西餐灵魂", "凑单顺手买"],
      note: "记得买 Sweet（甜香型）不是辣味！离火下锅拌匀最出红油香气。",
      createdAt: now,
      updatedAt: now
    },
    {
      id: "src_seed_pumpkin",
      name: "贝贝南瓜",
      category: "main",
      channel: "盒马",
      shopOrBrand: "云南直采小贝贝南瓜",
      priceNote: "约 14.9元 / 2个",
      linkOrCode: "",
      rating: "good",
      tags: ["低卡主食", "凑单顺手买"],
      note: "挑表皮深墨绿、瓜蒂干燥硬实的，粉糯带板栗甜，打浓汤无需另放糖。",
      createdAt: now,
      updatedAt: now
    }
  ];
}

export function getSeedFridge(nowMs = Date.now()) {
  const iso = (daysAgo) => new Date(nowMs - daysAgo * 86_400_000).toISOString();
  const now = new Date(nowMs).toISOString();
  return {
    version: 1,
    updatedAt: now,
    items: [
      {
        id: "frg_seed_beef",
        name: "卤牛腱子",
        zone: "freezer",
        prepType: "cooked",
        foodGroup: "red_meat",
        grams: 600,
        quantityNote: "2块",
        storedAt: iso(8),
        freshDays: 45,
        note: "分装冻在冷冻室上层，解冻切片直接吃或配面都很香",
        createdAt: iso(8),
        updatedAt: iso(8)
      },
      {
        id: "frg_seed_spinach",
        name: "菠菜",
        zone: "chiller",
        prepType: "raw",
        foodGroup: "veg_fungi",
        grams: 300,
        quantityNote: "1大把",
        storedAt: iso(6),
        freshDays: 5,
        note: "在冷藏室放了几天啦，记得优先蒜蓉清炒或做汤吃掉",
        createdAt: iso(6),
        updatedAt: iso(6)
      },
      {
        id: "frg_seed_pumpkin",
        name: "贝贝南瓜",
        zone: "pantry",
        prepType: "raw",
        foodGroup: "veg_fungi",
        grams: 800,
        quantityNote: "2个",
        storedAt: iso(4),
        freshDays: 21,
        note: "放在常温阴凉通风篮里，适合蒸着吃或打南瓜浓汤",
        createdAt: iso(4),
        updatedAt: iso(4)
      }
    ],
    logs: [
      {
        id: "flog_seed_tomato",
        itemId: "frg_seed_old_tomato",
        name: "番茄",
        foodGroup: "veg_fungi",
        prepType: "raw",
        zone: "chiller",
        action: "eat",
        grams: 400,
        quantityNote: "3个",
        storedAt: iso(5),
        actedAt: iso(2),
        recipeTitle: "番茄滑蛋肥牛"
      },
      {
        id: "flog_seed_fatbeef",
        itemId: "frg_seed_old_beef",
        name: "肥牛卷",
        foodGroup: "red_meat",
        prepType: "raw",
        zone: "freezer",
        action: "eat",
        grams: 250,
        quantityNote: "1盒",
        storedAt: iso(12),
        actedAt: iso(4),
        recipeTitle: "番茄滑蛋肥牛"
      }
    ]
  };
}

async function appendLogsByYear(tx, newLogs, now = new Date().toISOString()) {
  if (!Array.isArray(newLogs) || newLogs.length === 0) return [];
  const fallbackYear = String(new Date(now).getUTCFullYear());
  const byYear = new Map();
  for (const rawLog of newLogs) {
    const norm = normalizeFridgeLog(rawLog, now);
    if (!norm) continue;
    const year = getLogYear(norm, fallbackYear);
    if (!byYear.has(year)) byYear.set(year, []);
    byYear.get(year).push(norm);
  }

  const changes = [];
  for (const [year, incomingLogs] of byYear.entries()) {
    const ledgerPath = `data/fridge-logs/${year}.json`;
    const existingRaw = await tx.readJson(ledgerPath);
    const existingLogs = Array.isArray(existingRaw?.logs) ? existingRaw.logs : [];
    const merged = normalizeFridgeLogsArray([...incomingLogs, ...existingLogs], now);
    changes.push({
      path: ledgerPath,
      contentUtf8: JSON.stringify({ version: 1, year, updatedAt: now, logs: merged }, null, 2)
    });
  }
  return changes;
}

async function listLedgerYearFiles(reader) {
  const files = typeof reader.listFiles === "function" ? await reader.listFiles("data/fridge-logs") : [];
  return files.filter((f) => /^\d{4}\.json$/.test(f)).sort((a, b) => b.localeCompare(a));
}

async function readAllFridgeLogsAndStats(reader) {
  const yearFiles = await listLedgerYearFiles(reader);
  const [yearPayloads, legacyRaw] = await Promise.all([
    Promise.all(yearFiles.map((f) => reader.readJson(`data/fridge-logs/${f}`))),
    reader.readJson("data/fridge-logs/legacy-stats.json")
  ]);
  const allLogs = [];
  const seen = new Set();
  for (const payload of yearPayloads) {
    if (!Array.isArray(payload?.logs)) continue;
    for (const log of payload.logs) {
      if (!log?.id || seen.has(log.id)) continue;
      seen.add(log.id);
      allLogs.push(log);
    }
  }
  allLogs.sort((a, b) => String(b.actedAt || "").localeCompare(String(a.actedAt || "")));
  const legacyStats = normalizeArchivedStats(legacyRaw);
  return { allLogs, legacyStats, yearFiles };
}

function mergeFridgeItemFields(existing, incoming, now) {
  if (incoming.iconId) existing.iconId = incoming.iconId;
  const round1 = (n) => Math.round(n * 10) / 10;
  const existGrams = Number.isFinite(existing.grams) && existing.grams > 0 ? existing.grams : null;
  const incGrams = Number.isFinite(incoming.grams) && incoming.grams > 0 ? incoming.grams : null;
  const grams =
    existGrams !== null && incGrams !== null
      ? round1(existGrams + incGrams)
      : incGrams !== null
        ? incGrams
        : existGrams;

  let quantityNote = existing.quantityNote || "";
  if (incoming.quantityNote) {
    if (!quantityNote) {
      quantityNote = incoming.quantityNote;
    } else if (quantityNote !== incoming.quantityNote) {
      quantityNote = `${quantityNote}+${incoming.quantityNote}`.slice(0, 30);
    }
  }

  let note = existing.note || "";
  if (incoming.note) {
    if (!note) {
      note = incoming.note;
    } else if (!note.includes(incoming.note)) {
      note = `${note}；${incoming.note}`.slice(0, 200);
    }
  }

  const existStoredMs = Date.parse(existing.storedAt || "");
  const incStoredMs = Date.parse(incoming.storedAt || "");
  const storedAt =
    Number.isFinite(incStoredMs) && (!Number.isFinite(existStoredMs) || incStoredMs < existStoredMs)
      ? incoming.storedAt
      : existing.storedAt;

  existing.grams = grams;
  existing.quantityNote = quantityNote;
  existing.note = note;
  existing.storedAt = storedAt;
  existing.updatedAt = now;
  return existing;
}

function applyFridgeConsumption(fridge, payload, now) {
  const idx = fridge.items.findIndex((x) => x.id === payload?.id);
  if (idx < 0) return null;
  const item = fridge.items[idx];
  const action = payload?.action === "discard" ? "discard" : "eat";
  const clearAll = Boolean(payload?.clearAll);
  const reqGrams = parseWeightToGrams(payload?.grams);

  let consumedGrams;
  if (!clearAll && reqGrams !== null && item.grams !== null && reqGrams < item.grams) {
    if (item.packBatch) item.packGrams ??= item.grams;
    item.grams = Math.round((item.grams - reqGrams) * 10) / 10;
    item.updatedAt = now;
    consumedGrams = reqGrams;
  } else {
    fridge.items.splice(idx, 1);
    consumedGrams = reqGrams !== null ? reqGrams : item.grams;
  }

  const log = {
    id: generateFridgeLogId(),
    itemId: item.id,
    name: item.name,
    ...(item.iconId ? { iconId: item.iconId } : {}),
    foodGroup: item.foodGroup,
    prepType: item.prepType,
    zone: item.zone,
    action,
    grams: consumedGrams,
    ...(item.packBatch ? {
      packBatch: item.packBatch, packGrams: item.packGrams, note: item.note, freshDays: item.freshDays
    } : {}),
    quantityNote:
      String(payload?.quantityNote || "").trim().slice(0, 30) || item.quantityNote,
    storedAt: item.storedAt,
    actedAt: now,
    recipeTitle: String(payload?.recipeTitle || "").trim().slice(0, 60)
  };
  return { item, log };
}

function isScanHash(value) {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

function mergeScanMetadata(fridge, incoming) {
  if (incoming.labelAliases?.length) {
    const pairs = [...(fridge.labelAliases || []), ...incoming.labelAliases];
    const byLabel = new Map(pairs.map((pair) => [pair.label, pair]));
    fridge.labelAliases = [...byLabel.values()].slice(-100);
  }
  if (incoming.scans?.length) {
    const scans = [...(fridge.scans || []), ...incoming.scans];
    const unique = new Map(scans.map((scan) => [JSON.stringify(scan), scan]));
    fridge.scans = [...unique.values()].sort((left, right) => left.at.localeCompare(right.at)).slice(-80);
  }
}

function fridgeDigest(serialized) {
  return createHash("sha256").update(serialized).digest("hex");
}

function addScannedPackages(fridge, rows, batch, now) {
  const added = [];
  for (const row of rows) {
    if (typeof row?.name !== "string" || !row.name.trim() || row.name.length > 50 ||
        !["chiller", "freezer", "pantry"].includes(row.zone) ||
        !Number.isInteger(row.count) || row.count < 1 || row.count + added.length > 50 ||
        (row.grams != null && (!Number.isFinite(row.grams) || !parseWeightToGrams(row.grams) || row.grams > 100000))) {
      throw createHttpError("请核对名称、温区、每包重量和包数，一次最多放入 50 包");
    }
    for (let index = 0; index < row.count; index++) {
      added.push(normalizeFridgeItem({
        id: `frg_${randomUUID()}`, name: row.name, zone: row.zone, grams: row.grams,
        quantityNote: row.quantityNote, prepType: row.prepType, note: row.note, packBatch: batch
      }, now));
    }
  }
  fridge.items.unshift(...added);
  return added.length;
}

function consumeScannedPackages(fridge, rows, now) {
  const logs = [];
  const used = new Set();
  for (const row of rows) {
    const item = fridge.items.find((entry) => entry.id === row?.id);
    if (!item || used.has(item.id) || item.updatedAt !== row.updatedAt) {
      throw createHttpError("库存已变动或选中了重复的包装，请刷新后重新核对", 409);
    }
    used.add(item.id);
    if (row.clearAll !== true && (!Number.isFinite(row.grams) || !parseWeightToGrams(row.grams) ||
        !item.grams || row.grams > item.grams)) {
      throw createHttpError("本次用量必须大于零且不能超过库存");
    }
    const { log } = applyFridgeConsumption(fridge, {
      id: item.id, clearAll: row.clearAll === true, grams: row.clearAll ? null : row.grams, action: "eat"
    }, now);
    logs.push(log);
    const label = typeof row.rememberLabel === "string" ? row.rememberLabel.trim().slice(0, 50) : "";
    if (label && label !== item.name) {
      const aliases = (fridge.labelAliases || []).filter((pair) => pair.label !== label);
      fridge.labelAliases = [...aliases, { label, name: item.name }].slice(-100);
    }
  }
  return logs;
}

export function createKitchenStore(driver) {
  let migrationChecked = false;
  let migrationPromise = null;
  let lastScan = null;

  async function ensureFridgeMigrated(force = false) {
    if (migrationChecked && !force) return;
    if (migrationPromise) return migrationPromise;
    migrationPromise = (async () => {
      const [rawFridge, archiveFiles] = await Promise.all([
        driver.readJson("data/fridge.json"),
        typeof driver.listFiles === "function" ? driver.listFiles("data/fridge-archive") : []
      ]);
      const archiveJsonFiles = archiveFiles.filter((f) => f.endsWith(".json"));
      const needsUpgrade =
        Boolean(rawFridge) &&
        (rawFridge.version !== 2 ||
          Array.isArray(rawFridge.logs) ||
          rawFridge.archivedStats !== undefined);
      if (!needsUpgrade && archiveJsonFiles.length === 0) {
        migrationChecked = true;
        return;
      }

      await driver.transact("📦 自动拆分迁移冰箱历史流水", async (tx) => {
        const [txFridge, txArchiveFiles] = await Promise.all([
          tx.readJson("data/fridge.json"),
          typeof tx.listFiles === "function" ? tx.listFiles("data/fridge-archive") : []
        ]);
        const txArcJson = txArchiveFiles.filter((f) => f.endsWith(".json"));
        const txNeedsUpgrade =
          Boolean(txFridge) &&
          (txFridge.version !== 2 ||
            Array.isArray(txFridge.logs) ||
            txFridge.archivedStats !== undefined);
        if (!txNeedsUpgrade && txArcJson.length === 0) {
          return { changes: [], responseData: null };
        }

        const now = new Date().toISOString();
        const arcPayloads = await Promise.all(
          txArcJson.map((f) => tx.readJson(`data/fridge-archive/${f}`))
        );
        const archiveLogs = [];
        for (const p of arcPayloads) {
          if (Array.isArray(p?.logs)) {
            archiveLogs.push(...normalizeFridgeLogsArray(p.logs, now));
          }
        }
        const inlineLogs = Array.isArray(txFridge?.logs)
          ? normalizeFridgeLogsArray(txFridge.logs, now)
          : [];
        const allLogs = normalizeFridgeLogsArray([...inlineLogs, ...archiveLogs], now);

        const changes = await appendLogsByYear(tx, allLogs, now);

        if (txFridge?.archivedStats) {
          const remainingLegacy = computeArchivedStatsDelta(txFridge.archivedStats, archiveLogs);
          if (remainingLegacy) {
            const existingLegacy = await tx.readJson("data/fridge-logs/legacy-stats.json");
            const mergedLegacy = mergeArchivedStats(existingLegacy, remainingLegacy);
            changes.push({
              path: "data/fridge-logs/legacy-stats.json",
              contentUtf8: JSON.stringify(mergedLegacy, null, 2)
            });
          }
        }

        for (const f of txArcJson) {
          changes.push({ path: `data/fridge-archive/${f}`, delete: true });
        }

        const nextFridge = normalizeFridge(txFridge);
        nextFridge.updatedAt = txFridge?.updatedAt || now;
        changes.push({
          path: "data/fridge.json",
          contentUtf8: JSON.stringify(nextFridge, null, 2)
        });

        return { changes, responseData: nextFridge };
      });

      migrationChecked = true;
    })().finally(() => {
      migrationPromise = null;
    });
    return migrationPromise;
  }

  return {
    mode: driver.mode,

    getVersions: driver.getVersions,

    readVisionSettings() {
      return driver.readJson(".vision-settings.json");
    },

    saveVisionSettings(settings) {
      return driver.transact("保存图片识别配置", async () => ({
        changes: [settings ? {
          path: ".vision-settings.json", contentUtf8: JSON.stringify(settings), private: true
        } : { path: ".vision-settings.json", delete: true }]
      }));
    },

    async getBootstrap(keys = ["index", "wishlist", "sourcing", "fridge"]) {
      if (keys.includes("fridge")) await ensureFridgeMigrated();
      const raw = await driver.readBootstrapRaw(keys);
      const normalize = {
        index: normalizeIndex, wishlist: normalizeWishlist,
        sourcing: normalizeSourcing, fridge: normalizeFridge
      };
      return Object.fromEntries(keys.map((key) => [key, normalize[key](raw[key])]));
    },

    async getRecipe(id) {
      return driver.readRecipeRaw(id);
    },

    async readImage(imagePath) {
      return driver.readImage(imagePath);
    },

    async saveRecipe(input) {
      const isUpdate = Boolean(input.id);
      const recipeId = input.id || generateRecipeId();
      const title = String(input.title || "").trim();
      if (!title) {
        throw createHttpError("菜名不能为空哦", 400);
      }

      return driver.transact(
        `${isUpdate ? "✏️ 更新菜谱" : "🍳 新增菜谱"}：${title}`,
        async (tx) => {
          const [rawIndex, existingRecipe, rawWishlist] = await Promise.all([
            tx.readJson("data/index.json"),
            isUpdate ? tx.readJson(`data/recipes/${recipeId}.json`) : Promise.resolve(null),
            tx.readJson("data/wishlist.json")
          ]);

          if (isUpdate && !existingRecipe) {
            throw createHttpError("找不到这道菜谱，可能已被删除", 404);
          }
          if (isUpdate && input.expectedUpdatedAt && input.expectedUpdatedAt !== existingRecipe.updatedAt) {
            throw createHttpError("这道菜已在另一台设备更新，你的修改还保留在编辑框里。", 409);
          }

          const index = normalizeIndex(rawIndex);
          const now = new Date(Math.max(Date.now(), (Date.parse(existingRecipe?.updatedAt) || 0) + 1)).toISOString();
          const mainIngredients = normalizeIngredientList(input.mainIngredients);
          const seasonings = normalizeIngredientList(input.seasonings);
          const steps = normalizeSteps(input.steps);
          const tags = normalizeTagNames(input.tags);
          const tips = String(input.tips || "").trim();
          // 旧客户端不发送 coverId 时保留原选择；显式清空则恢复自动配图。
          const coverId = input.coverId === undefined ? existingRecipe?.coverId : input.coverId;

          let imagePath = existingRecipe ? existingRecipe.imagePath || null : null;
          const changes = [];

          if (input.imageBase64) {
            const ext =
              input.imageExt === "png" ? "png" : input.imageExt === "webp" ? "webp" : "jpg";
            const newImagePath = `data/images/${recipeId}_${Date.now().toString(36)}.${ext}`;
            if (imagePath && imagePath !== newImagePath) {
              changes.push({ path: imagePath, delete: true });
            }
            imagePath = newImagePath;
            changes.push({
              path: newImagePath,
              contentBase64: input.imageBase64
            });
          } else if (input.removeImage && imagePath) {
            changes.push({ path: imagePath, delete: true });
            imagePath = null;
          }

          const hasDetails =
            mainIngredients.length > 0 || seasonings.length > 0 || steps.length > 0;
          const status =
            input.status === "draft"
              ? "draft"
              : input.status === "complete"
                ? "complete"
                : hasDetails
                  ? "complete"
                  : "draft";

          const recipe = {
            id: recipeId,
            title,
            tags,
            mainIngredients,
            seasonings,
            steps,
            tips,
            status,
            imagePath,
            ...(isCoverId(coverId) ? { coverId } : {}),
            cookCount: existingRecipe?.cookCount || 0,
            lastCookedAt: existingRecipe?.lastCookedAt || null,
            createdAt: existingRecipe?.createdAt || now,
            updatedAt: now
          };

          mergeTagsIntoIndex(index, tags);
          const summary = buildRecipeSummary(recipe);
          const pos = index.recipes.findIndex((r) => r.id === recipeId);
          if (pos >= 0) {
            index.recipes[pos] = summary;
          } else {
            index.recipes.unshift(summary);
          }
          index.updatedAt = now;

          changes.push({
            path: `data/recipes/${recipeId}.json`,
            contentUtf8: JSON.stringify(recipe, null, 2)
          });
          changes.push({
            path: "data/index.json",
            contentUtf8: JSON.stringify(index, null, 2)
          });

          const wishlist = normalizeWishlist(rawWishlist);
          let wishlistChanged = false;
          for (const wItem of wishlist.items) {
            if (wItem.recipeId === recipeId) {
              wItem.title = recipe.title;
              wItem.imagePath = recipe.imagePath;
              wishlistChanged = true;
            }
          }
          if (pruneCheckedIngredients(wishlist, index)) {
            wishlistChanged = true;
          }
          if (wishlistChanged) {
            wishlist.updatedAt = now;
            changes.push({
              path: "data/wishlist.json",
              contentUtf8: JSON.stringify(wishlist, null, 2)
            });
          }

          return {
            changes,
            responseData: { recipe, index, wishlist: wishlistChanged ? wishlist : null }
          };
        }
      );
    },

    async deleteRecipe(recipeId) {
      return driver.transact(`🗑️ 删除菜谱：${recipeId}`, async (tx) => {
        const [rawIndex, existingRecipe, rawWishlist] = await Promise.all([
          tx.readJson("data/index.json"),
          tx.readJson(`data/recipes/${recipeId}.json`),
          tx.readJson("data/wishlist.json")
        ]);
        const index = normalizeIndex(rawIndex);
        const now = new Date().toISOString();
        index.recipes = index.recipes.filter((r) => r.id !== recipeId);
        index.updatedAt = now;

        const changes = [
          {
            path: "data/index.json",
            contentUtf8: JSON.stringify(index, null, 2)
          },
          {
            path: `data/recipes/${recipeId}.json`,
            delete: true
          }
        ];
        if (existingRecipe?.imagePath) {
          changes.push({ path: existingRecipe.imagePath, delete: true });
        }

        const wishlist = normalizeWishlist(rawWishlist);
        const prevLen = wishlist.items.length;
        wishlist.items = wishlist.items.filter((i) => i.recipeId !== recipeId);
        const pruned = pruneCheckedIngredients(wishlist, index);
        if (wishlist.items.length !== prevLen || pruned) {
          wishlist.updatedAt = now;
          changes.push({
            path: "data/wishlist.json",
            contentUtf8: JSON.stringify(wishlist, null, 2)
          });
        }

        return {
          changes,
          responseData: { index, wishlist }
        };
      });
    },

    async updateTags(nextTags, renameMap = {}) {
      return driver.transact("🏷️ 更新菜谱分类标签", async (tx) => {
        const rawIndex = await tx.readJson("data/index.json");
        const index = normalizeIndex(rawIndex);
        const now = new Date().toISOString();
        const cleanTags = [];
        const seen = new Set();
        for (const t of nextTags || []) {
          const name = String(t?.name || "").trim();
          if (!name || seen.has(name)) continue;
          seen.add(name);
          cleanTags.push({
            name,
            emoji: String(t?.emoji || "🏷️").trim() || "🏷️",
            color: String(t?.color || "sky").trim() || "sky"
          });
        }
        index.tags = cleanTags;

        const changes = [];
        const validTagSet = new Set(cleanTags.map((t) => t.name));
        const affectedIds = [];

        for (const summary of index.recipes) {
          const updated = normalizeTagNames(
            (summary.tags || []).map((name) =>
              renameMap[name] !== undefined ? renameMap[name] : name
            )
          ).filter((name) => validTagSet.has(name));
          if (JSON.stringify(updated) !== JSON.stringify(summary.tags || [])) {
            summary.tags = updated;
            summary.updatedAt = now;
            affectedIds.push(summary.id);
          }
        }

        for (let i = 0; i < affectedIds.length; i += 8) {
          const batch = affectedIds.slice(i, i + 8);
          const loaded = await Promise.all(
            batch.map((id) => tx.readJson(`data/recipes/${id}.json`))
          );
          for (const rec of loaded) {
            if (!rec) continue;
            const summaryMatch = index.recipes.find((r) => r.id === rec.id);
            rec.tags = summaryMatch ? summaryMatch.tags : [];
            rec.updatedAt = now;
            changes.push({
              path: `data/recipes/${rec.id}.json`,
              contentUtf8: JSON.stringify(rec, null, 2)
            });
          }
        }

        index.updatedAt = now;
        changes.push({
          path: "data/index.json",
          contentUtf8: JSON.stringify(index, null, 2)
        });
        return { changes, responseData: { index } };
      });
    },

    async mutateWishlist(mutatorFn, commitMsg = "💛 更新想吃清单") {
      return driver.transact(commitMsg, async (tx) => {
        const [rawIndex, rawWishlist] = await Promise.all([
          tx.readJson("data/index.json"),
          tx.readJson("data/wishlist.json")
        ]);
        const index = normalizeIndex(rawIndex);
        const wishlist = normalizeWishlist(rawWishlist);
        const now = new Date().toISOString();

        const extra = await mutatorFn({ index, wishlist, now });
        pruneCheckedIngredients(wishlist, index);
        wishlist.updatedAt = now;

        const changes = [
          {
            path: "data/wishlist.json",
            contentUtf8: JSON.stringify(wishlist, null, 2)
          }
        ];
        let indexChanged = false;

        if (extra?.cookedRecipeId) {
          const cookedId = extra.cookedRecipeId;
          const rec = await tx.readJson(`data/recipes/${cookedId}.json`);
          if (rec) {
            rec.cookCount = (rec.cookCount || 0) + 1;
            rec.lastCookedAt = now;
            rec.updatedAt = now;
            changes.push({
              path: `data/recipes/${cookedId}.json`,
              contentUtf8: JSON.stringify(rec, null, 2)
            });
          }
          const summary = index.recipes.find((r) => r.id === cookedId);
          if (summary) {
            summary.cookCount = (summary.cookCount || 0) + 1;
            summary.lastCookedAt = now;
            summary.updatedAt = now;
            index.updatedAt = now;
            indexChanged = true;
          }
        }

        if (indexChanged) {
          changes.push({
            path: "data/index.json",
            contentUtf8: JSON.stringify(index, null, 2)
          });
        }

        return {
          changes,
          responseData: {
            wishlist,
            index: indexChanged ? index : null
          }
        };
      });
    },

    async saveSourcingItem(input) {
      const isUpdate = Boolean(input?.id);
      const name = String(input?.name || "").trim().slice(0, 50);
      if (!name) {
        throw createHttpError("食材或调料名称不能为空哦", 400);
      }

      return driver.transact(
        `${isUpdate ? "✏️ 更新好物渠道" : "🛒 记录买菜好物"}：${name}`,
        async (tx) => {
          const rawSourcing = await tx.readJson("data/sourcing.json");
          const sourcing = normalizeSourcing(rawSourcing);
          const now = new Date().toISOString();

          const existing = isUpdate
            ? sourcing.items.find((x) => x.id === input.id)
            : null;
          if (isUpdate && !existing) {
            throw createHttpError("找不到这条买菜渠道记录", 404);
          }

          const item = normalizeSourcingItem(
            {
              ...input,
              iconId: input.iconId === undefined ? existing?.iconId : input.iconId,
              id: existing ? existing.id : generateSourcingId(),
              createdAt: existing ? existing.createdAt : now,
              updatedAt: now
            },
            now
          );

          if (existing) {
            const idx = sourcing.items.findIndex((x) => x.id === existing.id);
            sourcing.items[idx] = item;
          } else {
            sourcing.items.unshift(item);
          }
          sourcing.updatedAt = now;

          return {
            changes: [
              {
                path: "data/sourcing.json",
                contentUtf8: JSON.stringify(sourcing, null, 2)
              }
            ],
            responseData: { item, sourcing }
          };
        }
      );
    },

    async deleteSourcingItem(itemId) {
      return driver.transact(`🗑️ 移除买菜好物：${itemId}`, async (tx) => {
        const rawSourcing = await tx.readJson("data/sourcing.json");
        const sourcing = normalizeSourcing(rawSourcing);
        const prevLen = sourcing.items.length;
        sourcing.items = sourcing.items.filter((x) => x.id !== itemId);
        if (sourcing.items.length === prevLen) {
          throw createHttpError("找不到这条买菜渠道记录", 404);
        }
        sourcing.updatedAt = new Date().toISOString();

        return {
          changes: [
            {
              path: "data/sourcing.json",
              contentUtf8: JSON.stringify(sourcing, null, 2)
            }
          ],
          responseData: { sourcing }
        };
      });
    },

    async saveFridgeItem(input) {
      const isUpdate = Boolean(input?.id);
      const name = String(input?.name || "").trim().slice(0, 50);
      if (!name) {
        throw createHttpError("食材名称不能为空哦", 400);
      }

      await ensureFridgeMigrated();
      return driver.transact(
        `${isUpdate ? "✏️ 更新冰箱库存" : "🧊 放入冰箱食材"}：${name}`,
        async (tx) => {
          const rawFridge = await tx.readJson("data/fridge.json");
          const fridge = normalizeFridge(rawFridge);
          const now = new Date().toISOString();

          const existing = isUpdate
            ? fridge.items.find((x) => x.id === input.id)
            : null;
          if (isUpdate && !existing) {
            throw createHttpError("找不到这条在库食材，可能已被清出了", 404);
          }

          let item = normalizeFridgeItem(
            {
              ...input,
              iconId: input.iconId === undefined ? existing?.iconId : input.iconId,
              packBatch: existing?.packBatch,
              packGrams: existing?.packGrams,
              id: existing ? existing.id : generateFridgeItemId(),
              createdAt: existing ? existing.createdAt : now,
              updatedAt: now
            },
            now
          );

          let merged = false;
          if (existing) {
            const idx = fridge.items.findIndex((x) => x.id === existing.id);
            fridge.items[idx] = item;
          } else {
            const mergeTarget =
              input?.mergeIntoId && isValidEntityId(input.mergeIntoId)
                ? fridge.items.find((x) => x.id === input.mergeIntoId)
                : null;
            if (mergeTarget && !mergeTarget.packBatch) {
              item = mergeFridgeItemFields(mergeTarget, item, now);
              merged = true;
            } else {
              fridge.items.unshift(item);
            }
          }
          fridge.updatedAt = now;

          return {
            changes: [
              {
                path: "data/fridge.json",
                contentUtf8: JSON.stringify(fridge, null, 2)
              }
            ],
            responseData: { item, fridge, merged }
          };
        }
      );
    },

    async saveFridgeItemsBatch(rawItems, { mergeSameZone = false } = {}) {
      if (!Array.isArray(rawItems)) {
        throw createHttpError("批量食材列表格式无效", 400);
      }
      if (rawItems.length === 0) {
        throw createHttpError("请至少选择一项食材再入冰箱哦", 400);
      }
      if (rawItems.length > 50) {
        throw createHttpError("单次最多批量放入 50 样食材哦", 400);
      }

      await ensureFridgeMigrated();
      return driver.transact("🧊 备料采买批量放入冰箱", async (tx) => {
        const rawFridge = await tx.readJson("data/fridge.json");
        const fridge = normalizeFridge(rawFridge);
        const now = new Date().toISOString();
        const created = [];
        const touched = [];
        let mergedCount = 0;

        for (const rawInput of rawItems) {
          const item = normalizeFridgeItem(
            {
              ...rawInput,
              packBatch: undefined,
              id: generateFridgeItemId(),
              createdAt: now,
              updatedAt: now
            },
            now
          );
          if (!item) continue;

          if (mergeSameZone) {
            const itemCanon = canonicalizeIngredientName(item.name);
            const existing =
              fridge.items.find(
                (x) =>
                  !x.packBatch &&
                  x.zone === item.zone &&
                  x.prepType === item.prepType &&
                  canonicalizeIngredientName(x.name) === itemCanon
              ) ||
              created.find(
                (x) =>
                  x.zone === item.zone &&
                  x.prepType === item.prepType &&
                  canonicalizeIngredientName(x.name) === itemCanon
              );
            if (existing) {
              mergeFridgeItemFields(existing, item, now);
              if (!touched.includes(existing)) touched.push(existing);
              mergedCount += 1;
              continue;
            }
          }

          created.push(item);
          touched.push(item);
        }

        if (touched.length === 0) {
          throw createHttpError("没有有效的食材名称可入库", 400);
        }

        if (created.length > 0) {
          fridge.items.unshift(...created);
        }
        fridge.updatedAt = now;

        return {
          changes: [
            {
              path: "data/fridge.json",
              contentUtf8: JSON.stringify(fridge, null, 2)
            }
          ],
          responseData: {
            addedCount: created.length + mergedCount,
            createdCount: created.length,
            mergedCount,
            items: touched,
            fridge
          }
        };
      });
    },

    async confirmFridgeScan({ mode, hashes, rows }) {
      if (!["in", "out"].includes(mode) || !Array.isArray(rows) || !rows.length || rows.length > 50 ||
          !Array.isArray(hashes) || !hashes.length || hashes.length > 5 || !hashes.every(isScanHash) ||
          new Set(hashes).size !== hashes.length) {
        throw createHttpError("请核对识别清单，每次最多 5 张图片、50 项");
      }
      await ensureFridgeMigrated();
      return driver.transact("确认拍照出入库", async (tx) => {
        const fridge = normalizeFridge(await tx.readJson("data/fridge.json"));
        if (fridge.scans?.some((scan) => scan.mode === mode && scan.hashes.some((hash) => hashes.includes(hash)))) {
          throw createHttpError("这张图片已经记过账了，未重复处理。请刷新库存查看", 409);
        }
        const before = JSON.stringify(fridge);
        const now = new Date().toISOString();
        const batch = randomUUID();
        const logs = mode === "out" ? consumeScannedPackages(fridge, rows, now) : [];
        const count = mode === "in" ? addScannedPackages(fridge, rows, batch, now) : logs.length;
        const changes = logs.length ? await appendLogsByYear(tx, logs, now) : [];
        fridge.scans = [...(fridge.scans || []), { mode, at: now, hashes }].slice(-80);
        fridge.updatedAt = now;
        const after = JSON.stringify(fridge, null, 2);
        changes.push({ path: "data/fridge.json", contentUtf8: after });
        lastScan = { batch, before, digest: fridgeDigest(after), logIds: logs.map((log) => log.id), ledger: changes[0].path };
        return { changes, responseData: { fridge, count, batch } };
      });
    },

    async undoFridgeScan(batch) {
      return driver.transact("撤销本次拍照出入库", async (tx) => {
        const receipt = lastScan;
        const current = await tx.readJson("data/fridge.json");
        if (!receipt || !current || batch !== receipt.batch ||
            fridgeDigest(JSON.stringify(current, null, 2)) !== receipt.digest) {
          throw createHttpError("库存已更新或服务已重启，请在库存或流水中逐项调整", 409);
        }
        const changes = [];
        if (receipt.logIds.length) {
          const ledger = await tx.readJson(receipt.ledger);
          if (!receipt.logIds.every((id) => ledger?.logs?.some((log) => log.id === id))) {
            throw createHttpError("流水已经变动，请到饮食统计逐笔核对", 409);
          }
          ledger.logs = ledger.logs.filter((log) => !receipt.logIds.includes(log.id));
          ledger.updatedAt = new Date().toISOString();
          changes.push({ path: receipt.ledger, contentUtf8: JSON.stringify(ledger, null, 2) });
        }
        const fridge = JSON.parse(receipt.before);
        fridge.updatedAt = new Date().toISOString();
        changes.push({ path: "data/fridge.json", contentUtf8: JSON.stringify(fridge, null, 2) });
        return { changes, responseData: { fridge } };
      });
    },

    async deleteFridgeItem(itemId) {
      await ensureFridgeMigrated();
      return driver.transact(`🗑️ 移除误录食材：${itemId}`, async (tx) => {
        const rawFridge = await tx.readJson("data/fridge.json");
        const fridge = normalizeFridge(rawFridge);
        const prevLen = fridge.items.length;
        fridge.items = fridge.items.filter((x) => x.id !== itemId);
        if (fridge.items.length === prevLen) {
          throw createHttpError("找不到这条在库食材", 404);
        }
        fridge.updatedAt = new Date().toISOString();

        return {
          changes: [
            {
              path: "data/fridge.json",
              contentUtf8: JSON.stringify(fridge, null, 2)
            }
          ],
          responseData: { fridge }
        };
      });
    },

    async consumeFridgeItem(payload) {
      const itemId = String(payload?.id || "");
      if (!isValidEntityId(itemId)) {
        throw createHttpError("无效的食材 ID", 400);
      }
      await ensureFridgeMigrated();
      return driver.transact(
        payload?.action === "discard" ? "🗑️ 清理过期食材" : "😋 记录吃掉冰箱食材",
        async (tx) => {
          const rawFridge = await tx.readJson("data/fridge.json");
          const fridge = normalizeFridge(rawFridge);
          const now = new Date().toISOString();
          const result = applyFridgeConsumption(fridge, payload, now);
          if (!result) {
            throw createHttpError("找不到这条在库食材", 404);
          }
          const inlineLogs = Array.isArray(rawFridge?.logs)
            ? normalizeFridgeLogsArray(rawFridge.logs, now)
            : [];
          const logChanges = await appendLogsByYear(tx, [result.log, ...inlineLogs], now);
          fridge.updatedAt = now;
          return {
            changes: [
              ...logChanges,
              {
                path: "data/fridge.json",
                contentUtf8: JSON.stringify(fridge, null, 2)
              }
            ],
            responseData: { fridge, log: result.log }
          };
        }
      );
    },

    async consumeFridgeBatch({ entries = [], recipeTitle = "" } = {}) {
      if (!Array.isArray(entries)) {
        throw createHttpError("批量扣减格式无效", 400);
      }
      await ensureFridgeMigrated();
      return driver.transact(
        `🍳 做菜消耗食材${recipeTitle ? `：${recipeTitle}` : ""}`,
        async (tx) => {
          const rawFridge = await tx.readJson("data/fridge.json");
          const fridge = normalizeFridge(rawFridge);
          const now = new Date().toISOString();
          const logs = [];
          for (const entry of entries) {
            const res = applyFridgeConsumption(
              fridge,
              {
                ...entry,
                recipeTitle: entry?.recipeTitle || recipeTitle
              },
              now
            );
            if (res?.log) logs.push(res.log);
          }
          if (logs.length === 0) {
            return { changes: [], responseData: { fridge, logs: [] } };
          }
          const inlineLogs = Array.isArray(rawFridge?.logs)
            ? normalizeFridgeLogsArray(rawFridge.logs, now)
            : [];
          const logChanges = await appendLogsByYear(tx, [...logs, ...inlineLogs], now);
          fridge.updatedAt = now;
          return {
            changes: [
              ...logChanges,
              {
                path: "data/fridge.json",
                contentUtf8: JSON.stringify(fridge, null, 2)
              }
            ],
            responseData: { fridge, logs }
          };
        }
      );
    },

    async getFridgeLedger({
      days = 30,
      offset = 0,
      limit = 10,
      action = "all",
      q = ""
    } = {}) {
      await ensureFridgeMigrated();
      const { allLogs, legacyStats } = await readAllFridgeLogsAndStats(driver);
      const parsedDays = Number(days);
      const safeDays = Number.isFinite(parsedDays) && parsedDays >= 0 ? Math.floor(parsedDays) : 30;
      const safeLimit = Math.min(
        50,
        Math.max(1, Number.isFinite(Number(limit)) ? Math.floor(Number(limit)) : 10)
      );
      const safeOffset = Math.max(
        0,
        Number.isFinite(Number(offset)) ? Math.floor(Number(offset)) : 0
      );
      const safeAction = action === "eat" || action === "discard" ? action : "all";
      const qClean = String(q || "").trim().toLowerCase();
      const qCanon = qClean ? canonicalizeIngredientName(qClean) : "";

      const fullStats = computeFridgeStats(
        allLogs,
        safeDays,
        Date.now(),
        safeDays === 0 ? legacyStats : null
      );
      const { filteredLogs: windowLogs, ...stats } = fullStats;

      const matchedLogs = windowLogs.filter((log) => {
        if (safeAction === "eat" && log.action === "discard") return false;
        if (safeAction === "discard" && log.action !== "discard") return false;
        if (qClean) {
          const nameRaw = String(log.name || "").toLowerCase();
          const nameCanon = canonicalizeIngredientName(log.name);
          const grpLabel = (FOOD_GROUPS[log.foodGroup]?.label || "").toLowerCase();
          const hay = [
            nameRaw,
            nameCanon,
            String(log.recipeTitle || "").toLowerCase(),
            String(log.quantityNote || "").toLowerCase(),
            grpLabel
          ].join(" ");
          if (!hay.includes(qClean) && !(qCanon && qCanon !== qClean && hay.includes(qCanon))) {
            return false;
          }
        }
        return true;
      });

      const items = matchedLogs.slice(safeOffset, safeOffset + safeLimit);
      const legacyCount = legacyStats
        ? (legacyStats.eatCount || 0) + (legacyStats.discardCount || 0)
        : 0;

      return {
        stats,
        logsPage: {
          items,
          total: matchedLogs.length,
          windowTotal: windowLogs.length,
          allTimeTotal: allLogs.length + legacyCount,
          offset: safeOffset,
          limit: safeLimit,
          hasMore: safeOffset + safeLimit < matchedLogs.length
        }
      };
    },

    async undoFridgeLog(logId) {
      await ensureFridgeMigrated();
      return driver.transact(`↩️ 撤销食材消耗记录：${logId}`, async (tx) => {
        const yearFiles = await listLedgerYearFiles(tx);
        let foundLog = null;
        let foundPath = null;
        let foundYearData = null;

        for (const filename of yearFiles) {
          const filePath = `data/fridge-logs/${filename}`;
          const rawLedger = await tx.readJson(filePath);
          const logs = Array.isArray(rawLedger?.logs) ? [...rawLedger.logs] : [];
          const idx = logs.findIndex((l) => l.id === logId);
          if (idx >= 0) {
            [foundLog] = logs.splice(idx, 1);
            foundPath = filePath;
            foundYearData = {
              version: 1,
              year: rawLedger?.year || filename.slice(0, 4),
              updatedAt: new Date().toISOString(),
              logs
            };
            break;
          }
        }

        if (!foundLog) {
          throw createHttpError("找不到这条历史消耗记录", 404);
        }

        const rawFridge = await tx.readJson("data/fridge.json");
        const fridge = normalizeFridge(rawFridge);
        const now = new Date().toISOString();

        const existingItem = foundLog.itemId
          ? fridge.items.find((i) => i.id === foundLog.itemId)
          : null;
        if (existingItem) {
          if (Number.isFinite(foundLog.grams) && foundLog.grams > 0) {
            existingItem.grams =
              Math.round(((existingItem.grams || 0) + foundLog.grams) * 10) / 10;
            if (existingItem.grams >= existingItem.packGrams) delete existingItem.packGrams;
          }
          existingItem.updatedAt = now;
        } else {
          const restored = normalizeFridgeItem(
            {
              id: isValidEntityId(foundLog.itemId) ? foundLog.itemId : generateFridgeItemId(),
              name: foundLog.name,
              iconId: foundLog.iconId,
              zone: foundLog.zone,
              prepType: foundLog.prepType,
              foodGroup: foundLog.foodGroup,
              grams: foundLog.grams,
              quantityNote: foundLog.quantityNote,
              packBatch: foundLog.packBatch,
              packGrams: foundLog.packGrams,
              note: foundLog.note,
              freshDays: foundLog.freshDays,
              storedAt: foundLog.storedAt,
              createdAt: now,
              updatedAt: now
            },
            now
          );
          if (restored) {
            fridge.items.unshift(restored);
          }
        }
        fridge.updatedAt = now;

        return {
          changes: [
            {
              path: foundPath,
              contentUtf8: JSON.stringify(foundYearData, null, 2)
            },
            {
              path: "data/fridge.json",
              contentUtf8: JSON.stringify(fridge, null, 2)
            }
          ],
          responseData: { fridge, undoneLog: foundLog }
        };
      });
    },

    async deleteFridgeLog(logId) {
      await ensureFridgeMigrated();
      return driver.transact(`🗑️ 删除历史消耗流水：${logId}`, async (tx) => {
        const yearFiles = await listLedgerYearFiles(tx);
        for (const filename of yearFiles) {
          const filePath = `data/fridge-logs/${filename}`;
          const rawLedger = await tx.readJson(filePath);
          const logs = Array.isArray(rawLedger?.logs) ? rawLedger.logs : [];
          const nextLogs = logs.filter((l) => l.id !== logId);
          if (nextLogs.length !== logs.length) {
            const nextLedger = {
              version: 1,
              year: rawLedger?.year || filename.slice(0, 4),
              updatedAt: new Date().toISOString(),
              logs: nextLogs
            };
            return {
              changes: [
                {
                  path: filePath,
                  contentUtf8: JSON.stringify(nextLedger, null, 2)
                }
              ],
              responseData: { deletedId: logId }
            };
          }
        }
        throw createHttpError("找不到这条历史消耗记录", 404);
      });
    },

    async seedStarterRecipes() {
      await ensureFridgeMigrated();
      return driver.transact("🦭 阿咩豹摆上 3 道示例菜、好物与冰箱食材", async (tx) => {
        const [rawIndex, rawSourcing, rawFridge, yearFiles] = await Promise.all([
          tx.readJson("data/index.json"),
          tx.readJson("data/sourcing.json"),
          tx.readJson("data/fridge.json"),
          listLedgerYearFiles(tx)
        ]);
        const index = normalizeIndex(rawIndex);
        const sourcing = normalizeSourcing(rawSourcing);
        const fridge = normalizeFridge(rawFridge);
        const existingIds = new Set(index.recipes.map((r) => r.id));
        const seeds = getSeedRecipes();
        const changes = [];
        let addedCount = 0;

        for (const seed of seeds) {
          if (existingIds.has(seed.id)) continue;
          mergeTagsIntoIndex(index, seed.tags);
          index.recipes.push(buildRecipeSummary(seed));
          changes.push({
            path: `data/recipes/${seed.id}.json`,
            contentUtf8: JSON.stringify(seed, null, 2)
          });
          addedCount += 1;
        }

        if (addedCount > 0) {
          index.updatedAt = new Date().toISOString();
          changes.push({
            path: "data/index.json",
            contentUtf8: JSON.stringify(index, null, 2)
          });
        }

        let sourcingAdded = false;
        if (sourcing.items.length === 0) {
          sourcing.items = getSeedSourcing();
          sourcing.updatedAt = new Date().toISOString();
          changes.push({
            path: "data/sourcing.json",
            contentUtf8: JSON.stringify(sourcing, null, 2)
          });
          sourcingAdded = true;
        }

        let hasAnyLogs = false;
        for (const yf of yearFiles) {
          const yr = await tx.readJson(`data/fridge-logs/${yf}`);
          if (Array.isArray(yr?.logs) && yr.logs.length > 0) {
            hasAnyLogs = true;
            break;
          }
        }

        let fridgeAdded = false;
        if (fridge.items.length === 0 && !hasAnyLogs) {
          const seedFridge = getSeedFridge();
          fridge.items = seedFridge.items;
          fridge.updatedAt = seedFridge.updatedAt;
          changes.push({
            path: "data/fridge.json",
            contentUtf8: JSON.stringify(fridge, null, 2)
          });
          const seedLogChanges = await appendLogsByYear(tx, seedFridge.logs, seedFridge.updatedAt);
          changes.push(...seedLogChanges);
          fridgeAdded = true;
        }

        return {
          changes,
          responseData: {
            index,
            sourcing: sourcingAdded ? sourcing : null,
            fridge: fridgeAdded ? fridge : null,
            addedCount
          }
        };
      });
    },

    async exportBackup({ includeImages = true, offset = null, limit = null } = {}) {
      const bootstrap = await this.getBootstrap();
      const shouldIncludeFridgeLogs =
        limit === null ||
        limit === undefined ||
        !Number.isFinite(Number(limit)) ||
        Number(limit) <= 0 ||
        Math.max(0, Math.floor(Number(offset) || 0)) === 0;
      const ledgerBundle = shouldIncludeFridgeLogs
        ? await readAllFridgeLogsAndStats(driver)
        : null;
      const fridgeBackup = shouldIncludeFridgeLogs
        ? {
            ...bootstrap.fridge,
            logs: ledgerBundle.allLogs,
            ...(ledgerBundle.legacyStats ? { archivedStats: ledgerBundle.legacyStats } : {})
          }
        : undefined;

      const allIds = bootstrap.index.recipes.map((r) => r.id);
      const isPaginated =
        limit !== null && limit !== undefined && Number.isFinite(Number(limit)) && Number(limit) > 0;
      const safeOffset = isPaginated ? Math.max(0, Math.floor(Number(offset) || 0)) : 0;
      const safeLimit = isPaginated ? Math.min(50, Math.max(1, Math.floor(Number(limit)))) : allIds.length;
      const ids = isPaginated ? allIds.slice(safeOffset, safeOffset + safeLimit) : allIds;

      const recipes = [];
      for (let i = 0; i < ids.length; i += 8) {
        const batch = await Promise.all(ids.slice(i, i + 8).map((id) => this.getRecipe(id)));
        for (const r of batch) {
          if (r) recipes.push(r);
        }
      }

      const images = {};
      if (includeImages) {
        const uniqueImagePaths = Array.from(
          new Set(recipes.map((r) => r.imagePath).filter((p) => p && isValidImagePath(p)))
        );
        for (let i = 0; i < uniqueImagePaths.length; i += 6) {
          const batch = uniqueImagePaths.slice(i, i + 6);
          const loaded = await Promise.all(
            batch.map(async (imgPath) => {
              const img = await driver.readImage(imgPath);
              return { imgPath, img };
            })
          );
          for (const { imgPath, img } of loaded) {
            if (!img) continue;
            images[imgPath] = {
              contentType: img.contentType,
              base64: bytesToBase64(new Uint8Array(img.bytes))
            };
          }
        }
      }

      if (isPaginated) {
        return {
          version: 2,
          exportedAt: new Date().toISOString(),
          totalRecipes: allIds.length,
          offset: safeOffset,
          limit: safeLimit,
          hasMore: safeOffset + safeLimit < allIds.length,
          ...(safeOffset === 0
            ? {
                tags: bootstrap.index.tags,
                wishlist: bootstrap.wishlist,
                sourcing: bootstrap.sourcing,
                fridge: fridgeBackup
              }
            : {}),
          recipes,
          images
        };
      }

      return {
        version: 2,
        exportedAt: new Date().toISOString(),
        tags: bootstrap.index.tags,
        recipes,
        wishlist: bootstrap.wishlist,
        sourcing: bootstrap.sourcing,
        fridge: fridgeBackup,
        images
      };
    },

    async importBackup(payload, { strategy = "merge" } = {}) {
      if (!payload || typeof payload !== "object" || !Array.isArray(payload.recipes)) {
        throw createHttpError("备份文件格式无效，缺少菜谱数据", 400);
      }
      const mode = strategy === "replace" ? "replace" : "merge";
      if (mode === "merge") {
        await ensureFridgeMigrated();
      }

      const result = await driver.transact(
        mode === "replace" ? "📥 全量恢复菜谱备份" : "📥 合并导入菜谱备份",
        async (tx) => {
          const [rawIndex, rawWishlist, rawSourcing, rawFridge] = await Promise.all([
            tx.readJson("data/index.json"),
            tx.readJson("data/wishlist.json"),
            tx.readJson("data/sourcing.json"),
            tx.readJson("data/fridge.json")
          ]);
          const now = new Date().toISOString();
          const currentIndex = normalizeIndex(rawIndex);
          const currentWishlist = normalizeWishlist(rawWishlist);
          const currentSourcing = normalizeSourcing(rawSourcing);
          const currentFridge = normalizeFridge(rawFridge);

          const baseIndex =
            mode === "replace"
              ? {
                  version: 1,
                  updatedAt: now,
                  tags: [],
                  recipes: []
                }
              : currentIndex;

          const existingTagSet = new Set(baseIndex.tags.map((t) => t.name));
          let tagsAdded = false;
          for (const t of Array.isArray(payload.tags) ? payload.tags : []) {
            const name = String(t?.name || "").trim();
            if (!name || existingTagSet.has(name)) continue;
            existingTagSet.add(name);
            tagsAdded = true;
            baseIndex.tags.push({
              name,
              emoji: String(t?.emoji || "🏷️").trim() || "🏷️",
              color: String(t?.color || "sky").trim() || "sky"
            });
          }

          const backupImages =
            payload.images && typeof payload.images === "object" ? payload.images : null;
          const changes = [];
          const writtenPaths = new Set();
          const writtenImages = new Set();
          const existingMap = new Map(baseIndex.recipes.map((r) => [r.id, r]));
          let importedRecipes = 0;

          for (const rawRec of payload.recipes) {
            if (!rawRec || typeof rawRec !== "object") continue;
            const title = String(rawRec.title || "").trim();
            if (!title) continue;
            const recipeId = isValidEntityId(rawRec.id) ? String(rawRec.id) : generateRecipeId();
            const existingSummary = existingMap.get(recipeId);

            let imagePath = null;
            const candidateImg = rawRec.imagePath;
            if (candidateImg && isValidImagePath(candidateImg)) {
              const imgEntry = backupImages?.[candidateImg];
              if (imgEntry && typeof imgEntry.base64 === "string" && imgEntry.base64.length > 0) {
                imagePath = candidateImg;
                if (!writtenImages.has(candidateImg)) {
                  writtenImages.add(candidateImg);
                  writtenPaths.add(candidateImg);
                  changes.push({
                    path: candidateImg,
                    contentBase64: imgEntry.base64
                  });
                }
              } else if (
                mode === "merge" &&
                existingSummary?.imagePath === candidateImg
              ) {
                imagePath = candidateImg;
              }
            } else if (mode === "merge" && existingSummary?.imagePath) {
              imagePath = existingSummary.imagePath;
            }

            const mainIngredients = normalizeIngredientList(rawRec.mainIngredients);
            const seasonings = normalizeIngredientList(rawRec.seasonings);
            const steps = normalizeSteps(rawRec.steps);
            const tags = normalizeTagNames(rawRec.tags);
            const tips = String(rawRec.tips || "").trim();
            const hasDetails =
              mainIngredients.length > 0 || seasonings.length > 0 || steps.length > 0;
            const status =
              rawRec.status === "draft"
                ? "draft"
                : rawRec.status === "complete"
                  ? "complete"
                  : hasDetails
                    ? "complete"
                    : "draft";

            const recipe = {
              id: recipeId,
              title,
              tags,
              mainIngredients,
              seasonings,
              steps,
              tips,
              status,
              imagePath,
              ...(isCoverId(rawRec.coverId) ? { coverId: rawRec.coverId } : {}),
              cookCount: Number.isFinite(rawRec.cookCount) ? rawRec.cookCount : 0,
              lastCookedAt: rawRec.lastCookedAt || null,
              createdAt: rawRec.createdAt || now,
              updatedAt: rawRec.updatedAt || now
            };

            mergeTagsIntoIndex(baseIndex, tags);
            const summary = buildRecipeSummary(recipe);
            const pos = baseIndex.recipes.findIndex((r) => r.id === recipeId);
            if (pos >= 0) {
              baseIndex.recipes[pos] = summary;
            } else {
              baseIndex.recipes.unshift(summary);
            }
            existingMap.set(recipeId, summary);

            const recPath = `data/recipes/${recipeId}.json`;
            writtenPaths.add(recPath);
            changes.push({
              path: recPath,
              contentUtf8: JSON.stringify(recipe, null, 2)
            });
            importedRecipes += 1;
          }

          if (baseIndex.tags.length === 0) {
            baseIndex.tags = DEFAULT_TAGS.map((t) => ({ ...t }));
          }
          if (mode === "replace" || importedRecipes > 0 || tagsAdded) {
            baseIndex.updatedAt = now;
            changes.push({
              path: "data/index.json",
              contentUtf8: JSON.stringify(baseIndex, null, 2)
            });
          }

          if (mode === "replace") {
            for (const oldRec of currentIndex.recipes) {
              const oldRecPath = `data/recipes/${oldRec.id}.json`;
              if (!writtenPaths.has(oldRecPath)) {
                changes.push({ path: oldRecPath, delete: true });
              }
              if (oldRec.imagePath && !writtenPaths.has(oldRec.imagePath)) {
                changes.push({ path: oldRec.imagePath, delete: true });
              }
            }
          }

          // Merge / replace wishlist
          const hasIncomingWishlist = payload.wishlist !== undefined && payload.wishlist !== null;
          let nextWishlist;
          let wishlistChanged = mode === "replace" || hasIncomingWishlist;
          if (mode === "replace") {
            nextWishlist = normalizeWishlist(payload.wishlist);
          } else if (hasIncomingWishlist) {
            const incomingWishlist = normalizeWishlist(payload.wishlist);
            nextWishlist = normalizeWishlist(currentWishlist);
            const itemMap = new Map(nextWishlist.items.map((i) => [i.recipeId, i]));
            for (const wItem of incomingWishlist.items) {
              if (wItem?.recipeId && !itemMap.has(wItem.recipeId)) {
                itemMap.set(wItem.recipeId, wItem);
                nextWishlist.items.push(wItem);
              }
            }
            Object.assign(nextWishlist.checkedIngredients, incomingWishlist.checkedIngredients);
            const customSet = new Set(nextWishlist.customItems.map((c) => c.id));
            for (const c of incomingWishlist.customItems) {
              if (c?.id && !customSet.has(c.id)) {
                customSet.add(c.id);
                nextWishlist.customItems.push(c);
              }
            }
            nextWishlist.feedCount = Math.max(
              nextWishlist.feedCount || 0,
              incomingWishlist.feedCount || 0
            );
            const historySeen = new Set(
              (nextWishlist.history || []).map((h) => `${h.recipeId}:${h.cookedAt}`)
            );
            const mergedHistory = [...(nextWishlist.history || [])];
            for (const h of incomingWishlist.history || []) {
              const hk = `${h.recipeId}:${h.cookedAt}`;
              if (!historySeen.has(hk)) {
                historySeen.add(hk);
                mergedHistory.push(h);
              }
            }
            mergedHistory.sort((a, b) =>
              String(b.cookedAt || "").localeCompare(String(a.cookedAt || ""))
            );
            nextWishlist.history = mergedHistory.slice(0, 50);
          } else {
            nextWishlist = normalizeWishlist(currentWishlist);
          }

          const validRecipeIds = new Set(baseIndex.recipes.map((r) => r.id));
          const prevWishItemCount = nextWishlist.items.length;
          nextWishlist.items = nextWishlist.items
            .filter((i) => validRecipeIds.has(i.recipeId))
            .map((i) => {
              const summary = existingMap.get(i.recipeId);
              return summary
                ? { ...i, title: summary.title, imagePath: summary.imagePath }
                : i;
            });
          if (nextWishlist.items.length !== prevWishItemCount) wishlistChanged = true;
          if (pruneCheckedIngredients(nextWishlist, baseIndex)) wishlistChanged = true;
          if (wishlistChanged) {
            nextWishlist.updatedAt = now;
            changes.push({
              path: "data/wishlist.json",
              contentUtf8: JSON.stringify(nextWishlist, null, 2)
            });
          }

          // Merge / replace sourcing
          const hasIncomingSourcing = payload.sourcing !== undefined && payload.sourcing !== null;
          const incomingSourcing = hasIncomingSourcing ? normalizeSourcing(payload.sourcing) : null;
          let nextSourcing = currentSourcing;
          if (mode === "replace") {
            nextSourcing = incomingSourcing || createEmptySourcing();
            nextSourcing.updatedAt = now;
            changes.push({
              path: "data/sourcing.json",
              contentUtf8: JSON.stringify(nextSourcing, null, 2)
            });
          } else if (hasIncomingSourcing) {
            nextSourcing = normalizeSourcing(currentSourcing);
            for (const item of incomingSourcing.items) {
              const idx = nextSourcing.items.findIndex((x) => x.id === item.id);
              if (idx >= 0) {
                nextSourcing.items[idx] = item;
              } else {
                nextSourcing.items.push(item);
              }
            }
            nextSourcing.updatedAt = now;
            changes.push({
              path: "data/sourcing.json",
              contentUtf8: JSON.stringify(nextSourcing, null, 2)
            });
          }

          // Merge / replace fridge (hot items in fridge.json + cold logs in fridge-logs/{year}.json)
          const hasIncomingFridge = payload.fridge !== undefined && payload.fridge !== null;
          const incomingFridge = hasIncomingFridge ? normalizeFridge(payload.fridge) : null;
          const incomingLogs = hasIncomingFridge
            ? normalizeFridgeLogsArray(payload.fridge?.logs, now)
            : [];
          const incomingArchivedStats = hasIncomingFridge
            ? normalizeArchivedStats(payload.fridge?.archivedStats)
            : null;
          let nextFridge = currentFridge;

          if (mode === "replace") {
            nextFridge = incomingFridge || createEmptyFridge();
            nextFridge.updatedAt = now;
            changes.push({
              path: "data/fridge.json",
              contentUtf8: JSON.stringify(nextFridge, null, 2)
            });

            const [existingLedgerFiles, existingArcFiles] = await Promise.all([
              typeof tx.listFiles === "function" ? tx.listFiles("data/fridge-logs") : [],
              typeof tx.listFiles === "function" ? tx.listFiles("data/fridge-archive") : []
            ]);

            const writtenLedgerPaths = new Set();
            const fallbackYear = String(new Date(now).getUTCFullYear());
            const byYear = new Map();
            for (const log of incomingLogs) {
              const year = getLogYear(log, fallbackYear);
              if (!byYear.has(year)) byYear.set(year, []);
              byYear.get(year).push(log);
            }
            for (const [year, yearLogs] of byYear.entries()) {
              const p = `data/fridge-logs/${year}.json`;
              writtenLedgerPaths.add(p);
              changes.push({
                path: p,
                contentUtf8: JSON.stringify(
                  { version: 1, year, updatedAt: now, logs: yearLogs },
                  null,
                  2
                )
              });
            }
            if (incomingArchivedStats) {
              const legacyPath = "data/fridge-logs/legacy-stats.json";
              writtenLedgerPaths.add(legacyPath);
              changes.push({
                path: legacyPath,
                contentUtf8: JSON.stringify(incomingArchivedStats, null, 2)
              });
            }
            for (const f of existingLedgerFiles) {
              const p = `data/fridge-logs/${f}`;
              if (!writtenLedgerPaths.has(p)) {
                changes.push({ path: p, delete: true });
              }
            }
            for (const f of existingArcFiles) {
              changes.push({ path: `data/fridge-archive/${f}`, delete: true });
            }
          } else if (hasIncomingFridge) {
            nextFridge = normalizeFridge(currentFridge);
            mergeScanMetadata(nextFridge, incomingFridge);
            for (const fItem of incomingFridge.items) {
              const idx = nextFridge.items.findIndex((x) => x.id === fItem.id);
              if (idx >= 0) {
                nextFridge.items[idx] = fItem;
              } else {
                nextFridge.items.push(fItem);
              }
            }
            nextFridge.updatedAt = now;
            changes.push({
              path: "data/fridge.json",
              contentUtf8: JSON.stringify(nextFridge, null, 2)
            });

            if (incomingLogs.length > 0) {
              const logChanges = await appendLogsByYear(tx, incomingLogs, now);
              changes.push(...logChanges);
            }
            if (incomingArchivedStats) {
              const existingLegacy = await tx.readJson("data/fridge-logs/legacy-stats.json");
              if (!existingLegacy) {
                changes.push({
                  path: "data/fridge-logs/legacy-stats.json",
                  contentUtf8: JSON.stringify(incomingArchivedStats, null, 2)
                });
              }
            }
          }

          return {
            changes,
            responseData: {
              index: baseIndex,
              wishlist: nextWishlist,
              sourcing: nextSourcing,
              fridge: nextFridge,
              importedRecipes,
              importedSourcing: incomingSourcing ? incomingSourcing.items.length : 0,
              importedFridgeItems: incomingFridge ? incomingFridge.items.length : 0,
              importedFridgeLogs: incomingLogs.length,
              importedImages: writtenImages.size
            }
          };
        }
      );
      migrationChecked = true;
      return result;
    }
  };
}
