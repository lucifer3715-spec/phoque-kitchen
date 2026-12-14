export const INGREDIENT_SYNONYMS = new Map([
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
  ["甜椒粉", "匈牙利红甜椒粉"],
  ["花菜", "菜花"],
  ["有机花菜", "菜花"],
  ["地瓜", "红薯"],
  ["番薯", "红薯"],
  ["芫荽", "香菜"],
  ["小米椒", "小米辣"],
  ["朝天椒", "小米辣"],
  ["鸡翅中", "鸡中翅"]
]);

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

export const CHINESE_NUM_MAP = {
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

const TENS_DIGITS = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9
};

export const WEIGHT_UNIT_FACTORS = {
  g: 1,
  克: 1,
  kg: 1000,
  千克: 1000,
  公斤: 1000,
  斤: 500,
  两: 50,
  mg: 0.001
};

const CROSS_FORM_SUFFIX_RE =
  /^(?:酱|膏|油|淀粉|汁|醋|酒|精|露|茶|奶|浆|高汤|浓汤|汤料|底料|面|挂面|意面|粉丝|粉条|年糕|饺|丸|肠|罐头|味|风味)/;

const TOKEN_CACHE = new Map();
const MAX_TOKEN_CACHE = 2000;

export function canonicalizeIngredientName(rawName) {
  const norm = String(rawName || "").trim().toLowerCase();
  if (!norm) return "";
  return INGREDIENT_SYNONYMS.get(norm) || norm;
}

export function buildPantryKey(kind, rawName) {
  const prefix = kind === "main" ? "main" : "sea";
  return `${prefix}:${canonicalizeIngredientName(rawName)}`;
}

export function parseChineseOrArabicNumber(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  if (/^\d+(?:\.\d+)?$/.test(s)) {
    const val = Number(s);
    return Number.isFinite(val) ? val : null;
  }
  if (s === "百" || s === "一百") return 100;
  if (s in CHINESE_NUM_MAP) return CHINESE_NUM_MAP[s];
  if (s.startsWith("十") && s.length === 2 && s[1] in TENS_DIGITS) {
    return 10 + TENS_DIGITS[s[1]];
  }
  if (s.length === 2 && s[1] === "十" && s[0] in TENS_DIGITS) {
    return TENS_DIGITS[s[0]] * 10;
  }
  if (s.length === 3 && s[1] === "十" && s[0] in TENS_DIGITS && s[2] in TENS_DIGITS) {
    return TENS_DIGITS[s[0]] * 10 + TENS_DIGITS[s[2]];
  }
  return null;
}

export function inferFoodGroup(name, prepType = "raw") {
  const s = String(name || "").trim().toLowerCase();
  if (!s) return prepType === "cooked" ? "cooked_dish" : "other";
  if (/牛奶|牛乳/.test(s)) return "soy_dairy";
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
  if (
    /米|面|粉|饺|馒头|吐司|面包|年糕|汤圆|燕麦|玉米|红薯|紫薯|地瓜|番薯/.test(s) ||
    (/包/.test(s) && !/包菜/.test(s))
  ) {
    return "staple";
  }
  const vegCheck = s.replace(/凉菜|剩菜|预制菜|卤菜|下酒菜/g, "");
  if (
    /菜|菇|笋|豆角|荷兰豆|豌豆|毛豆|番茄|西红柿|土豆|马铃薯|洋葱|胡萝卜|萝卜|茄子|椒|蒜|姜|葱|南瓜|冬瓜|黄瓜|丝瓜|苦瓜|西葫芦|芦笋|秋葵|莲藕|山药|芋头|木耳|银耳/.test(
      vegCheck
    )
  ) {
    return "veg_fungi";
  }
  return prepType === "cooked" ? "cooked_dish" : "other";
}

export function parseWeightToGrams(input) {
  if (input === null || input === undefined) return null;
  if (typeof input === "number") {
    return Number.isFinite(input) && input > 0 ? Math.round(input * 10) / 10 : null;
  }
  const raw = String(input).trim().replace(/\s+/g, "");
  if (!raw) return null;
  if (raw === "半斤") return 250;

  const halfJinMatch = raw.match(/^(\d+(?:\.\d+)?|[一二两三四五六七八九十百]+)斤半$/);
  if (halfJinMatch) {
    const baseNum = parseChineseOrArabicNumber(halfJinMatch[1]);
    if (baseNum !== null && baseNum >= 0) {
      const val = Math.round((baseNum * 500 + 250) * 10) / 10;
      return val > 0 ? val : null;
    }
  }

  const m = raw.match(
    /^(\d+(?:\.\d+)?|半|[一二两三四五六七八九十百]+)\s*(g|克|kg|千克|公斤|斤|两|mg)?$/i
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
  if (prepType === "cooked") return 4;
  if (foodGroup === "seafood") return 2;
  if (foodGroup === "red_meat") return 3;
  if (foodGroup === "poultry_egg") return /蛋/.test(s) ? 21 : 3;
  if (foodGroup === "veg_fungi") {
    return /萝卜|土豆|马铃薯|南瓜|洋葱|白菜|包菜|卷心菜|冬瓜|西葫芦|番茄|西红柿|椒|莲藕|山药/.test(
      s
    )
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
    return { level: "urgent", daysStored, limit, label: "待检查" };
  }
  if (daysStored >= Math.max(2, Math.ceil(limit * 0.7))) {
    return { level: "warn", daysStored, limit, label: "快到提醒日" };
  }
  return { level: "fresh", daysStored, limit, label: "未到提醒日" };
}

export function extractIngredientTokens(name) {
  const raw = String(name || "").trim().toLowerCase();
  if (!raw) return [];
  const hit = TOKEN_CACHE.get(raw);
  if (hit) return hit;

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
  const result = Array.from(tokens);
  if (TOKEN_CACHE.size >= MAX_TOKEN_CACHE) {
    const firstKey = TOKEN_CACHE.keys().next().value;
    if (firstKey !== undefined) TOKEN_CACHE.delete(firstKey);
  }
  TOKEN_CACHE.set(raw, result);
  return result;
}

export function isSafeIngredientSubstringMatch(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length < 2 || b.length < 2) return false;
  let longer;
  let shorter;
  if (a.includes(b)) {
    longer = a;
    shorter = b;
  } else if (b.includes(a)) {
    longer = b;
    shorter = a;
  } else {
    return false;
  }

  let searchFrom = 0;
  while (searchFrom <= longer.length - shorter.length) {
    const idx = longer.indexOf(shorter, searchFrom);
    if (idx < 0) break;
    const tail = longer.slice(idx + shorter.length);
    const blocked =
      CROSS_FORM_SUFFIX_RE.test(tail) || (tail.endsWith("粉") && !shorter.endsWith("粉"));
    if (!blocked) return true;
    searchFrom = idx + 1;
  }
  return false;
}

export function isIngredientMatch(nameA, nameB) {
  const tokensA = extractIngredientTokens(nameA);
  const tokensB = extractIngredientTokens(nameB);
  if (tokensA.length === 0 || tokensB.length === 0) return false;
  for (const a of tokensA) {
    for (const b of tokensB) {
      if (isSafeIngredientSubstringMatch(a, b)) {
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

export function computeFridgeStats(
  logs,
  windowDays = 30,
  nowMs = Date.now(),
  archivedStats = null
) {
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

  let eatCount = eatLogs.length;
  let discardCount = discardLogs.length;

  const groupMap = new Map();
  const ensureGroup = (gKey) => {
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
    return groupMap.get(gKey);
  };

  if (windowDays === 0 && archivedStats && typeof archivedStats === "object") {
    if (Number.isFinite(archivedStats.eatCount) && archivedStats.eatCount > 0) {
      eatCount += archivedStats.eatCount;
    }
    if (Number.isFinite(archivedStats.eatGrams) && archivedStats.eatGrams > 0) {
      eatGrams += archivedStats.eatGrams;
    }
    if (Number.isFinite(archivedStats.discardCount) && archivedStats.discardCount > 0) {
      discardCount += archivedStats.discardCount;
    }
    if (Number.isFinite(archivedStats.discardGrams) && archivedStats.discardGrams > 0) {
      discardGrams += archivedStats.discardGrams;
    }
    if (archivedStats.byGroup && typeof archivedStats.byGroup === "object") {
      for (const [rawKey, gVal] of Object.entries(archivedStats.byGroup)) {
        const gKey = FOOD_GROUPS[rawKey] ? rawKey : "other";
        const gEntry = ensureGroup(gKey);
        if (Number.isFinite(gVal?.count) && gVal.count > 0) {
          gEntry.count += gVal.count;
        }
        if (Number.isFinite(gVal?.grams) && gVal.grams > 0) {
          gEntry.grams = round1(gEntry.grams + gVal.grams);
        }
      }
    }
  }

  eatGrams = round1(eatGrams);
  discardGrams = round1(discardGrams);

  const totalOps = eatCount + discardCount;
  const saveRate = totalOps > 0 ? Math.round((eatCount / totalOps) * 100) : 100;
  const totalTrackedGrams = round1(eatGrams + discardGrams);
  const weightSaveRate =
    totalTrackedGrams > 0 ? Math.round((eatGrams / totalTrackedGrams) * 100) : saveRate;

  const ingMap = new Map();

  for (const l of eatLogs) {
    const gKey =
      l.foodGroup && FOOD_GROUPS[l.foodGroup]
        ? l.foodGroup
        : inferFoodGroup(l.name, l.prepType);
    const gEntry = ensureGroup(gKey);
    gEntry.count += 1;
    if (Number.isFinite(l.grams) && l.grams > 0) {
      gEntry.grams = round1(gEntry.grams + l.grams);
    }

    const canon =
      canonicalizeIngredientName(l.name) || String(l.name || "").trim().toLowerCase();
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
    .map((g) => {
      const sharePct = eatCount > 0 ? Math.round((g.count / eatCount) * 100) : 0;
      const weightSharePct =
        eatGrams > 0 ? Math.round((g.grams / eatGrams) * 100) : sharePct;
      return {
        ...g,
        sharePct,
        weightSharePct
      };
    })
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
    ameibaoAdvice = `近${windowLabel}有 ${discardCount} 样食材没来得及吃完，买菜前可以看看「待检查」。`;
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
    weightSaveRate,
    byGroup,
    topIngredients,
    ameibaoAdvice,
    filteredLogs: filtered
  };
}
