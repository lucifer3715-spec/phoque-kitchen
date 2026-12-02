import {
  CHINESE_NUM_MAP,
  FOOD_GROUPS,
  INGREDIENT_SYNONYMS,
  WEIGHT_UNIT_FACTORS,
  buildPantryKey,
  canonicalizeIngredientName,
  computeFreshnessStatus,
  computeFridgeStats,
  extractIngredientTokens,
  findFridgeMatchesForIngredient,
  findFridgeMatchesForRecipe,
  formatWeightGrams,
  getDefaultFreshDays,
  inferFoodGroup,
  isIngredientMatch,
  isSafeIngredientSubstringMatch,
  parseChineseOrArabicNumber,
  parseWeightToGrams
} from "./domain-shared.js";

export {
  CHINESE_NUM_MAP,
  FOOD_GROUPS,
  INGREDIENT_SYNONYMS,
  WEIGHT_UNIT_FACTORS,
  buildPantryKey,
  canonicalizeIngredientName,
  computeFreshnessStatus,
  computeFridgeStats,
  extractIngredientTokens,
  findFridgeMatchesForIngredient,
  findFridgeMatchesForRecipe,
  formatWeightGrams,
  getDefaultFreshDays,
  inferFoodGroup,
  isIngredientMatch,
  isSafeIngredientSubstringMatch,
  parseChineseOrArabicNumber,
  parseWeightToGrams
};

const AMOUNT_UNITS =
  "(?:kg|g|ml|l|mg|公斤|千克|公斤|斤|两|克|毫升|升|大勺|小勺|汤匙|茶匙|勺|匙|个|颗|粒|根|条|块|片|瓣|朵|张|段|把|束|株|只|头|碗|杯|盒|袋|包|瓶|罐|滴)";

const TRAILING_AMOUNT_RE = new RegExp(
  `^(.*?)\\s*((?:[0-9]+(?:\\.[0-9]+)?(?:\\s*[-~～到]\\s*[0-9]+(?:\\.[0-9]+)?)?|半|几|一|二|两|三|四|五|六|七|八|九|十)+\\s*${AMOUNT_UNITS}(?:半)?|适量|少许|若干|一点点?)$`,
  "i"
);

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
  const trimmed = String(amountStr || "").trim();
  if (!trimmed) return null;

  const halfUnitMatch = trimmed.match(
    /^(\d+(?:\.\d+)?|[一二两三四五六七八九十百]+)\s*([a-zA-Z\u4e00-\u9fa5]+?)半$/
  );
  if (halfUnitMatch) {
    const baseVal = parseChineseOrArabicNumber(halfUnitMatch[1]);
    if (baseVal !== null) {
      const totalVal = baseVal + 0.5;
      const rawUnit = halfUnitMatch[2].toLowerCase();
      const conv = UNIT_CONVERSIONS[rawUnit];
      if (conv) {
        return { value: totalVal * conv.factor, unit: conv.unit };
      }
      return { value: totalVal, unit: rawUnit };
    }
  }

  const m = trimmed.match(
    /^(\d+(?:\.\d+)?|半|[一二两三四五六七八九十百]+)\s*([a-zA-Z\u4e00-\u9fa5]+)$/
  );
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

function formatScaledNum(n) {
  const rounded = Number(n.toFixed(2));
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

export function scaleIngredientAmount(amountStr, factor = 1) {
  const raw = String(amountStr || "").trim();
  if (!raw) return "适量";
  if (!Number.isFinite(factor) || factor <= 0 || factor === 1) return raw;
  if (/^(适量|少许|若干|一点点?|按需)$/.test(raw)) return raw;

  const rangeMatch = raw.match(
    /^(\d+(?:\.\d+)?|半|[一二两三四五六七八九十百]+)\s*([-~～到])\s*(\d+(?:\.\d+)?|半|[一二两三四五六七八九十百]+)\s*([a-zA-Z\u4e00-\u9fa5]*)$/
  );
  if (rangeMatch) {
    const n1 = parseChineseOrArabicNumber(rangeMatch[1]);
    const n2 = parseChineseOrArabicNumber(rangeMatch[3]);
    if (n1 !== null && n2 !== null) {
      return `${formatScaledNum(n1 * factor)}${rangeMatch[2]}${formatScaledNum(n2 * factor)}${
        rangeMatch[4]
      }`;
    }
  }

  const halfUnitMatch = raw.match(
    /^(\d+(?:\.\d+)?|[一二两三四五六七八九十百]+)\s*([a-zA-Z\u4e00-\u9fa5]+?)半$/
  );
  if (halfUnitMatch) {
    const baseVal = parseChineseOrArabicNumber(halfUnitMatch[1]);
    if (baseVal !== null) {
      return `${formatScaledNum((baseVal + 0.5) * factor)}${halfUnitMatch[2]}`;
    }
  }

  const singleMatch = raw.match(
    /^(\d+(?:\.\d+)?|半|[一二两三四五六七八九十百]+)\s*([a-zA-Z\u4e00-\u9fa5]*)$/
  );
  if (singleMatch) {
    const numVal = parseChineseOrArabicNumber(singleMatch[1]);
    if (numVal !== null) {
      return `${formatScaledNum(numVal * factor)}${singleMatch[2]}`;
    }
  }

  return raw;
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
    parsedNums.every(Boolean) && parsedNums.every((p) => p.unit === parsedNums[0].unit);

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
    } else if (
      preferredName.toLowerCase() === canon &&
      map.get(key).name.toLowerCase() !== canon
    ) {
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

export function findSourcingForIngredient(ingName, sourcingItems, options = {}) {
  const targetRaw = String(ingName || "").trim().toLowerCase();
  const targetCanon = canonicalizeIngredientName(ingName);
  if (!targetCanon || !Array.isArray(sourcingItems) || sourcingItems.length === 0) {
    return null;
  }

  const preferredCategory = options?.preferredCategory || null;
  const targetTokens = extractIngredientTokens(ingName);
  const exactMatches = [];
  const fuzzyMatches = [];

  for (const item of sourcingItems) {
    if (!item?.name) continue;
    const itemRaw = String(item.name).trim().toLowerCase();
    const itemCanon = canonicalizeIngredientName(item.name);
    if (
      itemCanon === targetCanon ||
      itemRaw === targetRaw ||
      targetTokens.some((t) => t === itemCanon || t === itemRaw)
    ) {
      exactMatches.push(item);
      continue;
    }

    if (preferredCategory === "seasoning" && item.category === "main") {
      continue;
    }

    const itemTokens = extractIngredientTokens(item.name);
    let bestScore = 0;
    for (const a of targetTokens) {
      if (a.length < 2) continue;
      for (const b of itemTokens) {
        if (b.length < 2) continue;
        if (isSafeIngredientSubstringMatch(a, b)) {
          const score = Math.min(a.length, b.length);
          if (score > bestScore) bestScore = score;
        }
      }
    }
    if (bestScore > 0) {
      fuzzyMatches.push({ item, score: bestScore });
    }
  }

  const catBonus = (item) =>
    preferredCategory && item.category === preferredCategory ? 1 : 0;

  if (exactMatches.length > 0) {
    exactMatches.sort(
      (a, b) =>
        catBonus(b) - catBonus(a) ||
        (RATING_WEIGHT[b.rating] || 0) - (RATING_WEIGHT[a.rating] || 0)
    );
    return exactMatches[0];
  }
  if (fuzzyMatches.length > 0) {
    fuzzyMatches.sort(
      (a, b) =>
        b.score - a.score ||
        catBonus(b.item) - catBonus(a.item) ||
        (RATING_WEIGHT[b.item.rating] || 0) - (RATING_WEIGHT[a.item.rating] || 0)
    );
    return fuzzyMatches[0].item;
  }
  return null;
}

const TIMER_NUM_TOKEN = "(?:\\d+(?:\\.\\d+)?|半|[一二两三四五六七八九十百]+)";
const TIMER_RANGE_TOKEN = `${TIMER_NUM_TOKEN}(?:\\s*[-~～到]\\s*${TIMER_NUM_TOKEN})?`;
const STEP_TIMER_RE = new RegExp(
  [
    `(?:(${TIMER_NUM_TOKEN})\\s*个半\\s*(?:小时|钟头))`,
    `(?:(${TIMER_NUM_TOKEN})\\s*(?:小时|钟头)半)`,
    `(?:(${TIMER_NUM_TOKEN})\\s*个?(?:小时|钟头)\\s*零?\\s*(${TIMER_NUM_TOKEN})\\s*分钟?)`,
    `(?:(${TIMER_RANGE_TOKEN})\\s*个?(?:小时|钟头))`,
    `(?:(${TIMER_RANGE_TOKEN})\\s*分钟)`,
    `(?:(${TIMER_RANGE_TOKEN})\\s*秒钟?)`
  ].join("|"),
  "g"
);

function parseTimerRangeOrNum(rawExpr) {
  const parts = String(rawExpr || "")
    .split(/[-~～到]/)
    .map((s) => parseChineseOrArabicNumber(s.trim()))
    .filter((v) => v !== null && v > 0);
  if (parts.length === 0) return null;
  return parts[parts.length - 1];
}

export function extractStepTimers(stepText) {
  const text = String(stepText || "");
  if (!text) return [];
  const results = [];
  const seen = new Set();

  for (const m of text.matchAll(STEP_TIMER_RE)) {
    const label = m[0].replace(/\s+/g, "");
    let seconds = 0;
    if (m[1]) {
      const h = parseChineseOrArabicNumber(m[1]);
      if (h !== null) seconds = Math.round((h + 0.5) * 3600);
    } else if (m[2]) {
      const h = parseChineseOrArabicNumber(m[2]);
      if (h !== null) seconds = Math.round((h + 0.5) * 3600);
    } else if (m[3] && m[4]) {
      const h = parseChineseOrArabicNumber(m[3]);
      const mins = parseChineseOrArabicNumber(m[4]);
      if (h !== null && mins !== null) seconds = Math.round(h * 3600 + mins * 60);
    } else if (m[5]) {
      const h = parseTimerRangeOrNum(m[5]);
      if (h !== null) seconds = Math.round(h * 3600);
    } else if (m[6]) {
      const mins = parseTimerRangeOrNum(m[6]);
      if (mins !== null) seconds = Math.round(mins * 60);
    } else if (m[7]) {
      const secs = parseTimerRangeOrNum(m[7]);
      if (secs !== null) seconds = Math.round(secs);
    }

    if (seconds > 0) {
      const dedupKey = `${seconds}:${label}`;
      if (!seen.has(dedupKey)) {
        seen.add(dedupKey);
        results.push({ label, seconds });
      }
    }
  }
  return results;
}

const SEASONING_KEYWORDS_RE =
  /(?:盐|海盐|食盐|糖|白糖|冰糖|红糖|绵白糖|生抽|老抽|酱油|蒸鱼豉油|蚝油|料酒|黄酒|花雕|醋|陈醋|香醋|米醋|白醋|黑胡椒|白胡椒|胡椒粉|花椒粉|五香粉|十三香|孜然|椒盐|淀粉|玉米淀粉|生粉|红薯淀粉|食用油|植物油|菜籽油|玉米油|花生油|葵花籽油|色拉油|橄榄油|香油|麻油|芝麻油|辣椒油|花椒油|红油|葱油|猪油|牛油|黄油|^油$|鸡精|味精|鸡粉|松鲜鲜|豆瓣酱|番茄酱|番茄膏|甜面酱|黄豆酱|沙茶酱|辣椒粉|甜椒粉|红甜椒粉|干辣椒|小米辣|小米椒|八角|桂皮|香叶|花椒|麻椒|丁香|草果|小茴香|豆豉|腐乳|葱|小葱|葱花|香葱|大葱|姜|生姜|姜片|姜丝|姜末|蒜|大蒜|蒜末|蒜瓣|蒜蓉|芝麻|白芝麻|黑芝麻|清水|温水|开水|高汤)/;

const COOKING_VERBS_RE =
  /(?:切|炒|煮|炖|煎|炸|烤|蒸|腌|焯|下锅|大火|小火|中火|翻拌|翻炒|盛出|出锅|倒入|放入|加入|拌匀|烧开|焖|煮沸|刷|淋|搅拌)/;

const SECTION_HEADER_RE =
  /^[【\[]?\s*(菜名|标题|主料|主要食材|食材|用料|材料|配料|调料|辅料|酱汁|腌料|调味料|做法|步骤|烹饪步骤|制作步骤|小贴士|贴士|Tips|注意事项|备注)\s*[】\]]?\s*(?:[:：]\s*(.*))?$/i;

function isLikelySeasoning(name) {
  return SEASONING_KEYWORDS_RE.test(String(name || "").trim());
}

export function parseFullRecipeText(rawText) {
  const lines = String(rawText || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let title = "";
  const mainIngredients = [];
  const seasonings = [];
  const steps = [];
  const tipLines = [];

  let currentSection = null;

  const pushIngredient = (item, section) => {
    if (!item || !item.name) return;
    if (section === "seasoning") {
      seasonings.push(item);
    } else if (section === "main") {
      mainIngredients.push(item);
    } else if (isLikelySeasoning(item.name)) {
      seasonings.push(item);
    } else {
      mainIngredients.push(item);
    }
  };

  for (const line of lines) {
    const headerMatch = line.match(SECTION_HEADER_RE);
    if (headerMatch) {
      const kw = headerMatch[1].toLowerCase();
      const rest = (headerMatch[2] || "").trim();
      if (kw === "菜名" || kw === "标题") {
        if (rest) title = rest;
        currentSection = "title";
      } else if (/^(主料|主要食材|食材|用料|材料|配料)$/.test(kw)) {
        currentSection = "main";
        if (rest) {
          for (const ing of parseBatchIngredients(rest)) pushIngredient(ing, "main");
        }
      } else if (/^(调料|辅料|酱汁|腌料|调味料)$/.test(kw)) {
        currentSection = "seasoning";
        if (rest) {
          for (const ing of parseBatchIngredients(rest)) pushIngredient(ing, "seasoning");
        }
      } else if (/^(做法|步骤|烹饪步骤|制作步骤)$/.test(kw)) {
        currentSection = "steps";
        if (rest) {
          for (const st of parseBatchSteps(rest)) steps.push(st);
        }
      } else {
        currentSection = "tips";
        if (rest) tipLines.push(rest);
      }
      continue;
    }

    if (currentSection === "tips") {
      tipLines.push(line);
      continue;
    }

    if (currentSection === "steps") {
      for (const st of parseBatchSteps(line)) steps.push(st);
      continue;
    }

    if (currentSection === "main" || currentSection === "seasoning") {
      for (const ing of parseBatchIngredients(line)) {
        pushIngredient(ing, currentSection);
      }
      continue;
    }

    // No explicit section yet
    const hasStepMarker =
      /^(?:第[一二三四五六七八九十百0-9]+步|步骤\s*\d+|step\s*\d+|\d+\s*[.)、:：])/i.test(
        line
      );
    const cleanedStep = line
      .replace(/^(?:第[一二三四五六七八九十百0-9]+步|步骤\s*\d+|step\s*\d+)\s*[:：.、]?\s*/i, "")
      .replace(/^\d+\s*[.)、:：]\s*/, "")
      .trim();

    const firstLineIsIngredient = parseSingleIngredientLine(line)?.amount !== "";
    const looksLikeStepSentence =
      /(?:下锅|大火|小火|中火|翻炒|翻拌|盛出|出锅|倒入|放入|加入|拌匀|烧开|分钟|小时|秒)/.test(
        line
      );

    if (
      !title &&
      mainIngredients.length === 0 &&
      seasonings.length === 0 &&
      steps.length === 0 &&
      !hasStepMarker &&
      line.length <= 28 &&
      !firstLineIsIngredient &&
      !looksLikeStepSentence &&
      !new RegExp(`(?:${AMOUNT_UNITS}|适量|少许|[:：])$`, "i").test(line) &&
      !/[,，、;；。]/.test(line)
    ) {
      title = line;
      continue;
    }

    const looksLikeStep =
      (hasStepMarker &&
        (COOKING_VERBS_RE.test(cleanedStep) ||
          cleanedStep.length > 14 ||
          mainIngredients.length > 0)) ||
      (line.length > 18 && COOKING_VERBS_RE.test(line));

    if (looksLikeStep) {
      if (cleanedStep) steps.push(cleanedStep);
    } else {
      for (const ing of parseBatchIngredients(line)) {
        pushIngredient(ing, null);
      }
    }
  }

  return {
    title,
    mainIngredients,
    seasonings,
    steps,
    tips: tipLines.join("\n")
  };
}

export const UNIFIED_CART_CHANNELS = new Set([
  "山姆会员店",
  "山姆",
  "盒马",
  "盒马鲜生",
  "麦德龙",
  "开市客",
  "costco",
  "奥乐齐",
  "aldi",
  "叮咚买菜",
  "朴朴",
  "朴朴超市",
  "小象超市",
  "美团买菜"
]);

export function getSourcingShopKey(item, mode = "shop") {
  const channel = String(item?.channel || "").trim();
  const shop = String(item?.shopOrBrand || "").trim();
  if (mode === "channel") {
    return channel || "未分类渠道";
  }
  if (channel && UNIFIED_CART_CHANNELS.has(channel.toLowerCase())) {
    return channel;
  }
  if (shop) {
    return channel ? `${channel} · ${shop}` : shop;
  }
  return `${channel || "其他渠道"}（未填店名）`;
}

export function groupSourcingByShop(items, mode = "shop") {
  const list = Array.isArray(items) ? items : [];
  const groupsMap = new Map();

  for (const item of list) {
    const key = getSourcingShopKey(item, mode);
    const channel = String(item?.channel || "").trim();
    const shopName =
      mode === "shop" && !(channel && UNIFIED_CART_CHANNELS.has(channel.toLowerCase()))
        ? String(item?.shopOrBrand || "").trim()
        : "";
    if (!groupsMap.has(key)) {
      groupsMap.set(key, {
        key,
        title: key,
        channel,
        shopName,
        items: [],
        mustCount: 0
      });
    }
    const g = groupsMap.get(key);
    g.items.push(item);
    if (item.rating === "must") {
      g.mustCount += 1;
    }
  }

  return Array.from(groupsMap.values()).sort(
    (a, b) =>
      b.items.length - a.items.length ||
      b.mustCount - a.mustCount ||
      a.title.localeCompare(b.title, "zh-CN")
  );
}

const CUSTOM_QTY_RE =
  /^(?:\d+(?:\.\d+)?|半|[一二两三四五六七八九十百]+)\s*(?:ml|l|毫升|升|个|颗|粒|根|条|块|片|瓣|朵|把|束|只|头|盒|袋|包|瓶|罐|份)半?$/i;

const LEADING_QTY_RE =
  /^((?:\d+(?:\.\d+)?|半|[一二两三四五六七八九十百]+)\s*(?:kg|g|ml|l|公斤|千克|斤|两|克|毫升|升|个|颗|根|条|块|把|束|只|盒|袋|包|瓶|罐|份)半?)\s*(?:的\s*)?(.+)$/i;

export function parseCustomItemForFridge(rawText, sourcingItems = []) {
  const trimmed = String(rawText || "").trim();
  if (!trimmed) {
    return {
      name: "",
      grams: null,
      quantityNote: "",
      note: "",
      category: null,
      tags: []
    };
  }

  let baseText = trimmed;
  let sourceHint = "";
  let explicitAmount = "";

  const closedParen = trimmed.match(/^(.+?)\s*[（(]([^（）()]+)[）)]$/);
  const openParen = !closedParen ? trimmed.match(/^(.+?)\s*[（(]([^（）()]+)$/) : null;
  const parenMatch = closedParen || openParen;

  if (parenMatch) {
    const inner = parenMatch[2].trim();
    const isParenAmount = parseWeightToGrams(inner) !== null || CUSTOM_QTY_RE.test(inner);
    baseText = parenMatch[1].trim();
    if (isParenAmount) {
      explicitAmount = inner;
    } else {
      sourceHint = inner;
    }
  }

  let cleanName = baseText;
  if (!explicitAmount) {
    const parsedLine = parseSingleIngredientLine(baseText);
    if (parsedLine?.name && parsedLine?.amount) {
      cleanName = parsedLine.name;
      explicitAmount = parsedLine.amount;
    } else {
      const leadMatch = baseText.match(LEADING_QTY_RE);
      if (leadMatch && leadMatch[2].trim()) {
        explicitAmount = leadMatch[1].trim();
        cleanName = leadMatch[2].trim();
      }
    }
  }

  let grams = null;
  let quantityNote = "";
  if (explicitAmount) {
    const parsedGrams = parseWeightToGrams(explicitAmount);
    if (parsedGrams) {
      grams = parsedGrams;
    } else if (!/^(?:适量|少许|若干)$/.test(explicitAmount)) {
      quantityNote = explicitAmount;
    }
  }

  let category = null;
  let tags = [];
  if (Array.isArray(sourcingItems) && sourcingItems.length > 0 && cleanName) {
    const nameLower = cleanName.toLowerCase();
    const exactCandidates = sourcingItems.filter(
      (s) => String(s?.name || "").trim().toLowerCase() === nameLower
    );
    let matchedSourcing = null;
    if (exactCandidates.length > 0) {
      if (sourceHint) {
        matchedSourcing =
          exactCandidates.find((s) =>
            [s.channel, s.shopOrBrand]
              .filter(Boolean)
              .join("·")
              .startsWith(sourceHint)
          ) || exactCandidates[0];
      } else {
        matchedSourcing = exactCandidates[0];
      }
    } else if (sourceHint) {
      matchedSourcing = findSourcingForIngredient(cleanName, sourcingItems);
    }

    if (matchedSourcing) {
      category = matchedSourcing.category || null;
      tags = Array.isArray(matchedSourcing.tags) ? matchedSourcing.tags : [];
      if (!grams && !quantityNote && matchedSourcing.priceNote) {
        const slashMatch = String(matchedSourcing.priceNote).match(/\/\s*([^/]+)$/);
        if (slashMatch) {
          const spec = slashMatch[1].trim();
          const specGrams = parseWeightToGrams(spec);
          if (specGrams && specGrams > 0) {
            grams = specGrams;
          } else if (CUSTOM_QTY_RE.test(spec)) {
            quantityNote = spec;
          } else if (/^(?:盒|袋|包|瓶|罐|份|把|桶|箱)$/.test(spec)) {
            quantityNote = `1${spec}`;
          }
        }
      }
    }
  }

  return {
    name: cleanName,
    grams,
    quantityNote,
    note: sourceHint ? `采购自：${sourceHint}` : "",
    category,
    tags
  };
}
