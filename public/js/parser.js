const AMOUNT_UNITS =
  "(?:kg|g|ml|l|mg|公斤|千克|斤|两|克|毫升|升|大勺|小勺|汤匙|茶匙|勺|匙|个|颗|粒|根|条|块|片|瓣|朵|张|段|把|束|株|只|头|碗|杯|盒|袋|包|瓶|罐|滴)";

const TRAILING_AMOUNT_RE = new RegExp(
  `^(.*?)\\s*((?:[0-9]+(?:\\.[0-9]+)?(?:\\s*[-~～到]\\s*[0-9]+(?:\\.[0-9]+)?)?|半|几|一|二|两|三|四|五|六|七|八|九|十)+\\s*${AMOUNT_UNITS}|适量|少许|若干|一点点?)$`,
  "i"
);

const INGREDIENT_SYNONYMS = new Map([
  ["西红柿", "番茄"],
  ["马铃薯", "土豆"],
  ["洋芋", "土豆"],
  ["蒜", "大蒜"],
  ["蒜瓣", "大蒜"],
  ["蒜末", "大蒜"],
  ["蒜蓉", "大蒜"],
  ["独头蒜", "大蒜"],
  ["葱", "小葱"],
  ["葱花", "小葱"],
  ["香葱", "小葱"],
  ["姜", "生姜"],
  ["老姜", "生姜"],
  ["生姜片", "生姜"],
  ["姜片", "生姜"],
  ["姜丝", "生姜"],
  ["姜末", "生姜"],
  ["红甜椒粉", "匈牙利红甜椒粉"],
  ["甜椒粉", "匈牙利红甜椒粉"]
]);

const CHINESE_NUM_MAP = {
  半: 0.5,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
  十: 10
};

const UNIT_CONVERSIONS = {
  g: { unit: "g", factor: 1 },
  克: { unit: "g", factor: 1 },
  kg: { unit: "g", factor: 1000 },
  千克: { unit: "g", factor: 1000 },
  公斤: { unit: "g", factor: 1000 },
  斤: { unit: "g", factor: 500 },
  两: { unit: "g", factor: 50 },
  ml: { unit: "ml", factor: 1 },
  毫升: { unit: "ml", factor: 1 },
  l: { unit: "ml", factor: 1000 },
  升: { unit: "ml", factor: 1000 },
  汤匙: { unit: "大勺", factor: 1 },
  大勺: { unit: "大勺", factor: 1 },
  茶匙: { unit: "小勺", factor: 1 },
  小勺: { unit: "小勺", factor: 1 }
};

export function canonicalizeIngredientName(rawName) {
  const norm = String(rawName || "").trim().toLowerCase();
  if (!norm) return "";
  return INGREDIENT_SYNONYMS.get(norm) || norm;
}

export function buildPantryKey(kind, rawName) {
  const prefix = kind === "main" ? "main" : "sea";
  return `${prefix}:${canonicalizeIngredientName(rawName)}`;
}

function parseChineseOrArabicNumber(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  if (/^\d+(?:\.\d+)?$/.test(s)) {
    const val = Number(s);
    return Number.isFinite(val) ? val : null;
  }
  if (s in CHINESE_NUM_MAP) {
    return CHINESE_NUM_MAP[s];
  }
  if (s.startsWith("十") && s.length === 2 && s[1] in CHINESE_NUM_MAP) {
    return 10 + CHINESE_NUM_MAP[s[1]];
  }
  if (s.length === 2 && s[1] === "十" && s[0] in CHINESE_NUM_MAP) {
    return CHINESE_NUM_MAP[s[0]] * 10;
  }
  return null;
}

export function parseSingleIngredientLine(rawLine) {
  const line = String(rawLine || "")
    .replace(/^[\s•·\-*✅☑️]+/, "")
    .replace(/^\d+[.)、]\s*/, "")
    .trim();
  if (!line) return null;

  const colonMatch = line.match(/^([^:：]+)[:：]\s*(.+)$/);
  if (colonMatch) {
    return {
      name: colonMatch[1].trim(),
      amount: colonMatch[2].trim()
    };
  }

  const lastSpaceIdx = line.lastIndexOf(" ");
  if (lastSpaceIdx > 0) {
    const left = line.slice(0, lastSpaceIdx).trim();
    const right = line.slice(lastSpaceIdx + 1).trim();
    if (
      right &&
      (/^([0-9一二两三四五六七八九十半几]|适量|少许|若干|一点)/.test(right) ||
        new RegExp(`^${AMOUNT_UNITS}$`, "i").test(right))
    ) {
      return { name: left, amount: right };
    }
  }

  const attached = line.match(TRAILING_AMOUNT_RE);
  if (attached && attached[1].trim()) {
    return {
      name: attached[1].trim(),
      amount: attached[2].trim()
    };
  }

  return { name: line, amount: "" };
}

export function parseBatchIngredients(text) {
  const chunks = String(text || "")
    .split(/[\r\n,，、;；]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const out = [];
  for (const chunk of chunks) {
    const parsed = parseSingleIngredientLine(chunk);
    if (parsed && parsed.name) {
      out.push(parsed);
    }
  }
  return out;
}

export function parseBatchSteps(text) {
  return String(text || "")
    .split(/\r?\n+/)
    .map((line) =>
      line
        .trim()
        .replace(/^(?:第[一二三四五六七八九十百0-9]+步|步骤\s*\d+|step\s*\d+)\s*[:：.、]?\s*/i, "")
        .replace(/^\d+\s*[.)、:：]\s*/, "")
        .trim()
    )
    .filter(Boolean);
}

export function parseNumericAmount(amountStr) {
  const m = String(amountStr || "")
    .trim()
    .match(/^(\d+(?:\.\d+)?|半|[一二两三四五六七八九十]+)\s*([a-zA-Z\u4e00-\u9fa5]+)$/);
  if (!m) return null;
  const numVal = parseChineseOrArabicNumber(m[1]);
  if (numVal === null) return null;
  const rawUnit = m[2].toLowerCase();
  const conv = UNIT_CONVERSIONS[rawUnit];
  if (conv) {
    return { value: numVal * conv.factor, unit: conv.unit };
  }
  return { value: numVal, unit: rawUnit };
}

function formatGroupSummary(entryName, occurrences) {
  if (occurrences.length === 1) {
    const occ = occurrences[0];
    const label =
      occ.ingName && occ.ingName !== entryName
        ? `${occ.recipeTitle}(${occ.ingName})`
        : occ.recipeTitle;
    return {
      totalText: occ.amount || "适量",
      detailText: label
    };
  }

  const parsedNums = occurrences.map((o) => parseNumericAmount(o.amount));
  const allValidSameUnit =
    parsedNums.every(Boolean) &&
    parsedNums.every((p) => p.unit === parsedNums[0].unit);

  const detailText = occurrences
    .map((o) => {
      const label =
        o.ingName && o.ingName !== entryName
          ? `${o.recipeTitle}(${o.ingName})`
          : o.recipeTitle;
      return o.amount ? `${label} ${o.amount}` : label;
    })
    .join(" · ");

  if (allValidSameUnit) {
    const sum = parsedNums.reduce((acc, p) => acc + p.value, 0);
    const rounded = Number.isInteger(sum) ? sum : Number(sum.toFixed(1));
    return {
      totalText: `共 ${rounded}${parsedNums[0].unit}`,
      detailText
    };
  }

  const amounts = occurrences.map((o) => o.amount).filter(Boolean);
  return {
    totalText: amounts.length > 0 ? amounts.join(" + ") : `${occurrences.length}道菜需要`,
    detailText
  };
}

export function mergePantryIngredients(wishlistItems, recipeCacheMap) {
  const mainMap = new Map();
  const seasoningMap = new Map();
  const missingRecipeIds = [];

  const pushEntry = (map, kind, rawIng, recipe) => {
    const ingName = String(rawIng?.name || "").trim();
    if (!ingName) return;
    const key = buildPantryKey(kind, ingName);
    const canon = canonicalizeIngredientName(ingName);
    const preferredName = INGREDIENT_SYNONYMS.get(ingName.toLowerCase()) || ingName;
    if (!map.has(key)) {
      map.set(key, { key, name: preferredName, canon, occurrences: [] });
    } else if (preferredName.toLowerCase() === canon && map.get(key).name.toLowerCase() !== canon) {
      map.get(key).name = preferredName;
    }
    map.get(key).occurrences.push({
      recipeId: recipe.id,
      recipeTitle: recipe.title,
      ingName,
      amount: String(rawIng?.amount || "").trim()
    });
  };

  for (const wItem of wishlistItems || []) {
    const recipe = recipeCacheMap.get(wItem.recipeId);
    if (!recipe) {
      missingRecipeIds.push(wItem.recipeId);
      continue;
    }
    for (const ing of recipe.mainIngredients || []) {
      pushEntry(mainMap, "main", ing, recipe);
    }
    for (const sea of recipe.seasonings || []) {
      pushEntry(seasoningMap, "sea", sea, recipe);
    }
  }

  const finalize = (map) =>
    Array.from(map.values()).map((entry) => ({
      key: entry.key,
      name: entry.name,
      ...formatGroupSummary(entry.name, entry.occurrences)
    }));

  return {
    mainGroups: finalize(mainMap),
    seasoningGroups: finalize(seasoningMap),
    missingRecipeIds
  };
}

const RATING_WEIGHT = { must: 3, good: 2, try: 1 };

export function findSourcingForIngredient(ingName, sourcingItems) {
  const targetRaw = String(ingName || "").trim().toLowerCase();
  const targetCanon = canonicalizeIngredientName(ingName);
  if (!targetCanon || !Array.isArray(sourcingItems) || sourcingItems.length === 0) {
    return null;
  }

  const exactMatches = [];
  const fuzzyMatches = [];

  for (const item of sourcingItems) {
    if (!item?.name) continue;
    const itemRaw = String(item.name).trim().toLowerCase();
    const itemCanon = canonicalizeIngredientName(item.name);
    if (itemCanon === targetCanon || itemRaw === targetRaw) {
      exactMatches.push(item);
      continue;
    }
    if (itemCanon.length >= 2 && targetCanon.length >= 2) {
      if (targetCanon.includes(itemCanon) || itemCanon.includes(targetCanon)) {
        fuzzyMatches.push({ item, score: Math.min(itemCanon.length, targetCanon.length) });
      }
    } else if (itemRaw.length >= 2 && targetRaw.length >= 2) {
      if (targetRaw.includes(itemRaw) || itemRaw.includes(targetRaw)) {
        fuzzyMatches.push({ item, score: Math.min(itemRaw.length, targetRaw.length) });
      }
    }
  }

  if (exactMatches.length > 0) {
    exactMatches.sort((a, b) => (RATING_WEIGHT[b.rating] || 0) - (RATING_WEIGHT[a.rating] || 0));
    return exactMatches[0];
  }
  if (fuzzyMatches.length > 0) {
    fuzzyMatches.sort(
      (a, b) =>
        b.score - a.score ||
        (RATING_WEIGHT[b.item.rating] || 0) - (RATING_WEIGHT[a.item.rating] || 0)
    );
    return fuzzyMatches[0].item;
  }
  return null;
}

export const FOOD_GROUPS = {
  red_meat: { label: "猪牛羊红肉", emoji: "🥩" },
  poultry_egg: { label: "禽肉蛋类", emoji: "🍗" },
  seafood: { label: "水产海鲜", emoji: "🐟" },
  veg_fungi: { label: "蔬菜菌菇", emoji: "🥬" },
  fruit: { label: "时令水果", emoji: "🍎" },
  soy_dairy: { label: "豆奶制品", emoji: "🫘" },
  staple: { label: "主食碳水", emoji: "🍚" },
  cooked_dish: { label: "卤味熟食", emoji: "🍱" },
  other: { label: "其他干货", emoji: "🧂" }
};

export function inferFoodGroup(name, prepType = "raw") {
  const s = String(name || "").trim().toLowerCase();
  if (!s) return prepType === "cooked" ? "cooked_dish" : "other";
  if (/牛|猪|羊|排骨|五花|肥牛|里脊|肉末|肉糜|培根|火腿|香肠/.test(s)) {
    return "red_meat";
  }
  if (/鸡|鸭|鹅|鸽|蛋|翅|腿/.test(s) && !s.includes("茄")) {
    return "poultry_egg";
  }
  if (
    /鱼|虾|蟹|蛤|蚝|鱿|参|海带|紫菜|三文鱼|鳕鱼|带鱼/.test(s) ||
    (/贝/.test(s) && !/贝贝/.test(s))
  ) {
    return "seafood";
  }
  if (/奶|芝士|奶酪|黄油|豆腐|豆干|千张|腐竹|豆浆|纳豆/.test(s)) {
    return "soy_dairy";
  }
  if (
    /苹果|梨|桃|莓|柑|橘|橙|蕉|瓜|葡萄|柠檬|蓝莓|果/.test(s) &&
    !/南瓜|冬瓜|黄瓜|苦瓜|丝瓜|西葫芦|果仁|坚果|腰果|开心果/.test(s)
  ) {
    return "fruit";
  }
  if (/米|面|粉|饺|馒头|吐司|面包|年糕|汤圆|燕麦|玉米|红薯|紫薯/.test(s) || (/包/.test(s) && !/包菜/.test(s))) {
    return "staple";
  }
  const vegCheck = s.replace(/凉菜|剩菜|预制菜|卤菜|下酒菜/g, "");
  if (/菜|菇|笋|豆角|荷兰豆|豌豆|毛豆|番茄|西红柿|土豆|马铃薯|洋葱|胡萝卜|萝卜|茄子|椒|蒜|姜|葱|南瓜|冬瓜|黄瓜|丝瓜|苦瓜|西葫芦|芦笋|秋葵|莲藕|山药|芋头|木耳|银耳/.test(vegCheck)) {
    return "veg_fungi";
  }
  return prepType === "cooked" ? "cooked_dish" : "other";
}

const WEIGHT_UNIT_FACTORS = {
  g: 1,
  克: 1,
  kg: 1000,
  千克: 1000,
  公斤: 1000,
  斤: 500,
  两: 50,
  mg: 0.001
};

export function parseWeightToGrams(input) {
  if (input === null || input === undefined) return null;
  if (typeof input === "number") {
    return Number.isFinite(input) && input > 0 ? Math.round(input * 10) / 10 : null;
  }
  const raw = String(input).trim().replace(/\s+/g, "");
  if (!raw) return null;
  if (raw === "半斤") return 250;

  const halfJinMatch = raw.match(/^(\d+(?:\.\d+)?|[一二两三四五六七八九十]+)斤半$/);
  if (halfJinMatch) {
    const baseNum = parseChineseOrArabicNumber(halfJinMatch[1]);
    if (baseNum !== null && baseNum >= 0) {
      const val = Math.round((baseNum * 500 + 250) * 10) / 10;
      return val > 0 ? val : null;
    }
  }

  const m = raw.match(
    /^(\d+(?:\.\d+)?|半|[一二两三四五六七八九十]+)\s*(g|克|kg|千克|公斤|斤|两|mg)?$/i
  );
  if (!m) return null;
  const numStr = m[1];
  const unit = m[2] ? m[2].toLowerCase() : "";
  if (!unit && !/^\d+(?:\.\d+)?$/.test(numStr)) {
    return null;
  }
  const numVal = parseChineseOrArabicNumber(numStr);
  if (numVal === null || numVal <= 0) return null;
  const factor = unit ? WEIGHT_UNIT_FACTORS[unit] : 1;
  if (!factor) return null;
  const grams = Math.round(numVal * factor * 10) / 10;
  return grams > 0 ? grams : null;
}

export function getDefaultFreshDays(zone, foodGroup, prepType, name = "") {
  const s = String(name || "").trim().toLowerCase();
  if (zone === "freezer") {
    if (prepType === "cooked") return 45;
    if (foodGroup === "seafood") return 60;
    if (foodGroup === "red_meat" || foodGroup === "poultry_egg") return 90;
    if (foodGroup === "staple") return 45;
    return 60;
  }
  if (zone === "pantry") {
    if (foodGroup === "veg_fungi") return 21;
    if (foodGroup === "fruit") return 7;
    return 120;
  }
  // chiller
  if (prepType === "cooked") return 4;
  if (foodGroup === "seafood") return 2;
  if (foodGroup === "red_meat") return 3;
  if (foodGroup === "poultry_egg") return /蛋/.test(s) ? 21 : 3;
  if (foodGroup === "veg_fungi") {
    return /萝卜|土豆|马铃薯|南瓜|洋葱|白菜|包菜|卷心菜|冬瓜|西葫芦|番茄|西红柿|椒|莲藕|山药/.test(s)
      ? 7
      : 5;
  }
  if (foodGroup === "soy_dairy") {
    return /豆腐|豆干|千张|豆浆/.test(s) ? 4 : 7;
  }
  if (foodGroup === "fruit") return 6;
  return 7;
}

export function formatWeightGrams(grams, { withJin = false } = {}) {
  if (!Number.isFinite(grams) || grams <= 0) return "";
  const rounded = Math.round(grams * 10) / 10;
  const baseText =
    rounded >= 1000
      ? `${Number((rounded / 1000).toFixed(2))}kg`
      : `${Math.round(rounded)}g`;
  if (withJin && rounded >= 100) {
    const jin = Number((rounded / 500).toFixed(1));
    return `${baseText}（约 ${jin}斤）`;
  }
  return baseText;
}

export function computeFreshnessStatus(item, nowMs = Date.now()) {
  const storedMs = Date.parse(item?.storedAt || "");
  const daysStored = Number.isFinite(storedMs)
    ? Math.max(0, Math.floor((nowMs - storedMs) / 86_400_000))
    : 0;
  const limit =
    Number.isFinite(item?.freshDays) && item.freshDays > 0
      ? item.freshDays
      : getDefaultFreshDays(
          item?.zone || "chiller",
          item?.foodGroup || "other",
          item?.prepType || "raw",
          item?.name || ""
        );

  if (daysStored >= limit) {
    return { level: "urgent", daysStored, limit, label: "🚨 优先消灭" };
  }
  if (daysStored >= Math.max(2, Math.ceil(limit * 0.7))) {
    return { level: "warn", daysStored, limit, label: "⚠️ 尽快吃" };
  }
  return { level: "fresh", daysStored, limit, label: "✨ 新鲜" };
}

function extractIngredientTokens(name) {
  const raw = String(name || "").trim().toLowerCase();
  if (!raw) return [];
  const tokens = new Set();
  const addToken = (t) => {
    const clean = t.trim();
    if (!clean) return;
    tokens.add(clean);
    const canon = canonicalizeIngredientName(clean);
    if (canon) tokens.add(canon);
    const stripped = clean.replace(
      /^(?:卤|酱|炖|红烧|清炒|白灼|冻|冰鲜|新鲜|去皮|去骨|带皮|切块|切片|盒装|袋装|自制)+/,
      ""
    );
    if (stripped.length >= 2) {
      tokens.add(stripped);
      const strippedCanon = canonicalizeIngredientName(stripped);
      if (strippedCanon) tokens.add(strippedCanon);
    }
  };
  addToken(raw);
  for (const part of raw.split(/[或/／、,，()（）\s]+/)) {
    if (part.length >= 2) addToken(part);
  }
  return Array.from(tokens);
}

function isIngredientMatch(nameA, nameB) {
  const tokensA = extractIngredientTokens(nameA);
  const tokensB = extractIngredientTokens(nameB);
  if (tokensA.length === 0 || tokensB.length === 0) return false;
  for (const a of tokensA) {
    for (const b of tokensB) {
      if (a === b) return true;
      if (a.length >= 2 && b.length >= 2 && (a.includes(b) || b.includes(a))) {
        return true;
      }
    }
  }
  return false;
}

const FRESH_LEVEL_WEIGHT = { urgent: 3, warn: 2, fresh: 1 };

export function findFridgeMatchesForIngredient(ingName, fridgeItems, nowMs = Date.now()) {
  if (!ingName || !Array.isArray(fridgeItems) || fridgeItems.length === 0) return [];
  const matches = [];
  for (const item of fridgeItems) {
    if (!item?.name) continue;
    if (isIngredientMatch(ingName, item.name)) {
      matches.push({ item, status: computeFreshnessStatus(item, nowMs) });
    }
  }
  matches.sort(
    (a, b) =>
      (FRESH_LEVEL_WEIGHT[b.status.level] || 0) - (FRESH_LEVEL_WEIGHT[a.status.level] || 0) ||
      String(a.item.storedAt || "").localeCompare(String(b.item.storedAt || ""))
  );
  return matches.map((m) => m.item);
}

export function findFridgeMatchesForRecipe(recipeOrSummary, fridgeItems, nowMs = Date.now()) {
  if (!recipeOrSummary || !Array.isArray(fridgeItems) || fridgeItems.length === 0) return [];
  const rawMains = recipeOrSummary.mainIngredients || [];
  const seenIds = new Set();
  const matched = [];
  for (const rawIng of rawMains) {
    const ingName = typeof rawIng === "string" ? rawIng : rawIng?.name;
    if (!ingName) continue;
    for (const item of findFridgeMatchesForIngredient(ingName, fridgeItems, nowMs)) {
      if (!seenIds.has(item.id)) {
        seenIds.add(item.id);
        matched.push({ item, status: computeFreshnessStatus(item, nowMs) });
      }
    }
  }
  matched.sort(
    (a, b) =>
      (FRESH_LEVEL_WEIGHT[b.status.level] || 0) - (FRESH_LEVEL_WEIGHT[a.status.level] || 0) ||
      String(a.item.storedAt || "").localeCompare(String(b.item.storedAt || ""))
  );
  return matched.map((m) => m.item);
}

export function computeFridgeStats(logs, windowDays = 30, nowMs = Date.now()) {
  const list = Array.isArray(logs) ? logs : [];
  const filtered = list.filter((log) => {
    const ts = Date.parse(log?.actedAt || "");
    if (!Number.isFinite(ts)) return false;
    if (windowDays > 0) {
      return nowMs - ts <= windowDays * 86_400_000 && ts <= nowMs + 60_000;
    }
    return true;
  });

  const eatLogs = filtered.filter((l) => l.action !== "discard");
  const discardLogs = filtered.filter((l) => l.action === "discard");

  const round1 = (n) => Math.round(n * 10) / 10;
  let eatGrams = 0;
  for (const l of eatLogs) {
    if (Number.isFinite(l.grams) && l.grams > 0) eatGrams += l.grams;
  }
  let discardGrams = 0;
  for (const l of discardLogs) {
    if (Number.isFinite(l.grams) && l.grams > 0) discardGrams += l.grams;
  }
  eatGrams = round1(eatGrams);
  discardGrams = round1(discardGrams);

  const eatCount = eatLogs.length;
  const discardCount = discardLogs.length;
  const totalOps = eatCount + discardCount;
  const saveRate = totalOps > 0 ? Math.round((eatCount / totalOps) * 100) : 100;

  const groupMap = new Map();
  const ingMap = new Map();

  for (const l of eatLogs) {
    const gKey =
      l.foodGroup && FOOD_GROUPS[l.foodGroup]
        ? l.foodGroup
        : inferFoodGroup(l.name, l.prepType);
    if (!groupMap.has(gKey)) {
      const meta = FOOD_GROUPS[gKey] || FOOD_GROUPS.other;
      groupMap.set(gKey, {
        group: gKey,
        label: meta.label,
        emoji: meta.emoji,
        count: 0,
        grams: 0
      });
    }
    const gEntry = groupMap.get(gKey);
    gEntry.count += 1;
    if (Number.isFinite(l.grams) && l.grams > 0) {
      gEntry.grams = round1(gEntry.grams + l.grams);
    }

    const canon = canonicalizeIngredientName(l.name) || String(l.name || "").trim().toLowerCase();
    if (!canon) continue;
    if (!ingMap.has(canon)) {
      ingMap.set(canon, {
        canon,
        name: String(l.name || "").trim(),
        foodGroup: gKey,
        count: 0,
        grams: 0,
        lastEatenAt: l.actedAt || ""
      });
    }
    const iEntry = ingMap.get(canon);
    iEntry.count += 1;
    if (Number.isFinite(l.grams) && l.grams > 0) {
      iEntry.grams = round1(iEntry.grams + l.grams);
    }
    if (String(l.actedAt || "") > String(iEntry.lastEatenAt || "")) {
      iEntry.lastEatenAt = l.actedAt;
      iEntry.name = String(l.name || "").trim() || iEntry.name;
    }
  }

  const byGroup = Array.from(groupMap.values())
    .map((g) => ({
      ...g,
      sharePct: eatCount > 0 ? Math.round((g.count / eatCount) * 100) : 0
    }))
    .sort((a, b) => b.count - a.count || b.grams - a.grams);

  const topIngredients = Array.from(ingMap.values())
    .sort((a, b) => b.count - a.count || b.grams - a.grams)
    .slice(0, 12);

  const uniqueIngredients = ingMap.size;
  const windowLabel =
    windowDays === 7
      ? "7 天"
      : windowDays === 30
        ? "30 天"
        : windowDays === 365
          ? "1 年"
          : "全部";

  const meatCount =
    (groupMap.get("red_meat")?.count || 0) + (groupMap.get("poultry_egg")?.count || 0);
  const vegCount = groupMap.get("veg_fungi")?.count || 0;
  const seafoodCount = groupMap.get("seafood")?.count || 0;

  let ameibaoAdvice;
  if (eatCount === 0) {
    ameibaoAdvice =
      "这段时间还没有记录吃掉的食材哦，出库点一下「😋 吃完」，阿咩豹就帮你记起饮食账本啦～";
  } else if (discardCount > 0 && saveRate < 80) {
    ameibaoAdvice = `近${windowLabel}有 ${discardCount} 样食材没来得及吃完，记得常看看「🚨 优先消灭」区呀～`;
  } else if (seafoodCount === 0 && eatCount >= 5) {
    ameibaoAdvice =
      "最近吃得很丰富，不过还没看到水产海鲜上桌，周末可以安排一顿鱼虾换换口味 🐟";
  } else if (meatCount > vegCount * 1.6 && meatCount >= 3) {
    ameibaoAdvice = `最近肉肉很充沛（吃了 ${meatCount} 次），阿咩豹提醒顺便多搭点绿叶菜更清爽平衡哦 🥬`;
  } else if (saveRate === 100 && eatCount >= 3) {
    ameibaoAdvice = `太棒了！近${windowLabel} ${eatCount} 次食材零浪费（100% 吃光），不愧是会过日子的大厨小窝 ✨`;
  } else {
    ameibaoAdvice = `近${windowLabel}共吃了 ${uniqueIngredients} 种不同食材，继续保持均衡又暖胃的节奏～`;
  }

  return {
    windowDays,
    eatCount,
    eatGrams,
    uniqueIngredients,
    discardCount,
    discardGrams,
    saveRate,
    byGroup,
    topIngredients,
    ameibaoAdvice
  };
}

