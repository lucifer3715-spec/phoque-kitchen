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
