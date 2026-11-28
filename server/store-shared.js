import { bytesToBase64 } from "./auth.js";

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

export function canonicalizeIngredientName(rawName) {
  const norm = String(rawName || "").trim().toLowerCase();
  if (!norm) return "";
  return INGREDIENT_SYNONYMS.get(norm) || norm;
}

export function buildPantryKey(kind, rawName) {
  const prefix = kind === "main" ? "main" : "sea";
  return `${prefix}:${canonicalizeIngredientName(rawName)}`;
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
  return {
    id,
    name,
    category,
    channel: String(item.channel || "").trim().slice(0, 30),
    shopOrBrand: String(item.shopOrBrand || "").trim().slice(0, 80),
    priceNote: String(item.priceNote || "").trim().slice(0, 60),
    linkOrCode: String(item.linkOrCode || "").trim().slice(0, 300),
    rating,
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
      note: "挑表皮深墨绿、瓜蒂干燥硬实的，粉糯带板栗甜，打浓汤无需另放糖。",
      createdAt: now,
      updatedAt: now
    }
  ];
}

export function createKitchenStore(driver) {
  return {
    mode: driver.mode,

    async getBootstrap() {
      const { rawIndex, rawWishlist, rawSourcing } = await driver.readBootstrapRaw();
      return {
        index: normalizeIndex(rawIndex),
        wishlist: normalizeWishlist(rawWishlist),
        sourcing: normalizeSourcing(rawSourcing)
      };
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

          const index = normalizeIndex(rawIndex);
          const now = new Date().toISOString();
          const mainIngredients = normalizeIngredientList(input.mainIngredients);
          const seasonings = normalizeIngredientList(input.seasonings);
          const steps = normalizeSteps(input.steps);
          const tags = normalizeTagNames(input.tags);
          const tips = String(input.tips || "").trim();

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

    async seedStarterRecipes() {
      return driver.transact("🦭 阿咩豹摆上 3 道示例菜与好物渠道", async (tx) => {
        const [rawIndex, rawSourcing] = await Promise.all([
          tx.readJson("data/index.json"),
          tx.readJson("data/sourcing.json")
        ]);
        const index = normalizeIndex(rawIndex);
        const sourcing = normalizeSourcing(rawSourcing);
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

        return {
          changes,
          responseData: {
            index,
            sourcing: sourcingAdded ? sourcing : null,
            addedCount
          }
        };
      });
    },

    async exportBackup({ includeImages = true } = {}) {
      const bootstrap = await this.getBootstrap();
      const recipes = [];
      const ids = bootstrap.index.recipes.map((r) => r.id);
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

      return {
        version: 2,
        exportedAt: new Date().toISOString(),
        tags: bootstrap.index.tags,
        recipes,
        wishlist: bootstrap.wishlist,
        sourcing: bootstrap.sourcing,
        images
      };
    },

    async importBackup(payload, { strategy = "merge" } = {}) {
      if (!payload || typeof payload !== "object" || !Array.isArray(payload.recipes)) {
        throw createHttpError("备份文件格式无效，缺少菜谱数据", 400);
      }
      const mode = strategy === "replace" ? "replace" : "merge";

      return driver.transact(
        mode === "replace" ? "📥 全量恢复菜谱备份" : "📥 合并导入菜谱备份",
        async (tx) => {
          const [rawIndex, rawWishlist, rawSourcing] = await Promise.all([
            tx.readJson("data/index.json"),
            tx.readJson("data/wishlist.json"),
            tx.readJson("data/sourcing.json")
          ]);
          const now = new Date().toISOString();
          const currentIndex = normalizeIndex(rawIndex);
          const currentWishlist = normalizeWishlist(rawWishlist);
          const currentSourcing = normalizeSourcing(rawSourcing);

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
          for (const t of Array.isArray(payload.tags) ? payload.tags : []) {
            const name = String(t?.name || "").trim();
            if (!name || existingTagSet.has(name)) continue;
            existingTagSet.add(name);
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
          baseIndex.updatedAt = now;
          changes.push({
            path: "data/index.json",
            contentUtf8: JSON.stringify(baseIndex, null, 2)
          });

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
          const incomingWishlist = normalizeWishlist(payload.wishlist);
          let nextWishlist;
          if (mode === "replace") {
            nextWishlist = incomingWishlist;
          } else {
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
          }

          const validRecipeIds = new Set(baseIndex.recipes.map((r) => r.id));
          nextWishlist.items = nextWishlist.items
            .filter((i) => validRecipeIds.has(i.recipeId))
            .map((i) => {
              const summary = existingMap.get(i.recipeId);
              return summary
                ? { ...i, title: summary.title, imagePath: summary.imagePath }
                : i;
            });
          pruneCheckedIngredients(nextWishlist, baseIndex);
          nextWishlist.updatedAt = now;
          changes.push({
            path: "data/wishlist.json",
            contentUtf8: JSON.stringify(nextWishlist, null, 2)
          });

          // Merge / replace sourcing
          const incomingSourcing = normalizeSourcing(payload.sourcing);
          let nextSourcing;
          if (mode === "replace") {
            nextSourcing = incomingSourcing;
          } else {
            nextSourcing = normalizeSourcing(currentSourcing);
            for (const item of incomingSourcing.items) {
              const idx = nextSourcing.items.findIndex((x) => x.id === item.id);
              if (idx >= 0) {
                nextSourcing.items[idx] = item;
              } else {
                nextSourcing.items.push(item);
              }
            }
          }
          nextSourcing.updatedAt = now;
          changes.push({
            path: "data/sourcing.json",
            contentUtf8: JSON.stringify(nextSourcing, null, 2)
          });

          return {
            changes,
            responseData: {
              index: baseIndex,
              wishlist: nextWishlist,
              sourcing: nextSourcing,
              importedRecipes,
              importedSourcing: incomingSourcing.items.length,
              importedImages: writtenImages.size
            }
          };
        }
      );
    }
  };
}
