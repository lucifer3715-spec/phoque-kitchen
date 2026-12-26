import {
  api,
  buildImageUrl,
  clearOfflineData,
  compressImageFile,
  formatBytes,
  getStoredToken,
  getWriteVersion,
  loadOfflineSnapshot,
  saveOfflineSnapshot
} from "./api.js";
import { getAmeibaoSvg, nextAmeibaoQuote, renderAmeibao } from "./ameibao.js";
import { buildStockGuide, compareStockMatches, pickRecipe, recipeCover, shoppingProgress, stockHint } from "./menu.js";
import { COVER_LABELS, isCoverId } from "./covers.js";
import { FOOD_ICON_GROUPS, foodIcon, foodIconKey, foodIconGroup, foodIconLabel, isFoodIconId } from "./food-icons.js";
import { bindFridgeScanner } from "./fridge-scan.js";
import { groupPackages } from "./scan-matching.js";
import {
  FOOD_GROUPS,
  canonicalizeIngredientName,
  computeFreshnessStatus,
  extractStepTimers,
  findFridgeMatchesForIngredient,
  findFridgeMatchesForRecipe,
  findSourcingForIngredient,
  formatWeightGrams,
  getDefaultFreshDays,
  getSourcingShopKey,
  groupSourcingByShop,
  inferFoodGroup,
  mergePantryIngredients,
  parseBatchIngredients,
  parseBatchSteps,
  parseCustomItemForFridge,
  parseFullRecipeText,
  parseWeightToGrams,
  scaleIngredientAmount
} from "./parser.js";
import {
  clearDoneSteps,
  createCookingTimerManager,
  createWakeLockController,
  getDoneSteps,
  toggleDoneStep
} from "./cooking-assistant.js";

const android = window.KitchenNative;
let cabinPreview;
const CHEF_PREF_STORAGE = "ameibao_chef_pref_v1";
const FRIDGE_VIEW_PREF_STORAGE = "ameibao_fridge_view_pref_v1";
const SILENT_SYNC_INTERVAL_MS = 5000;
const RECIPE_PAGE_SIZE = 24;
const LEDGER_PAGE_SIZE = 10;
const PRESET_SOURCING_TAGS = [
  "凑单顺手买",
  "免邮必带",
  "冷冻耐囤",
  "火锅烤肉",
  "快手早餐",
  "减脂低卡",
  "空气炸锅"
];
const MODAL_STACK_ORDER = [
  "vision-modal",
  "fridge-scan-modal",
  "import-backup-modal",
  "pantry-to-fridge-modal",
  "cook-deduct-modal",
  "fridge-consume-modal",
  "fridge-editor-modal",
  "sourcing-editor-modal",
  "recipe-editor-modal",
  "settings-modal",
  "recipe-detail-modal"
];

const initialFridgePrefs = loadFridgePrefs();

const state = {
  authenticated: false,
  role: "family",
  guestEnabled: false,
  mode: "local",
  configured: true,
  missingEnv: [],
  chefMode: loadChefMode(),
  viewMode: "grid",
  desktopTab: "recipes",
  mobileTab: "catalog",
  index: { tags: [], recipes: [] },
  wishlist: {
    items: [],
    checkedIngredients: {},
    customItems: [],
    feedCount: 0,
    history: []
  },
  sourcing: { items: [] },
  fridge: { items: [] },
  recipeCache: new Map(),
  search: "",
  selectedTags: new Set(),
  tagLogic: "and",
  specialFilter: "all",
  pantryGroupMode: "type",
  pendingOnly: false,
  sourcingSearch: "",
  sourcingFilter: "all",
  sourcingViewMode: "card",
  fridgeSubtab: "stock",
  fridgeSearch: "",
  fridgeFilter: "all",
  fridgeViewMode: initialFridgePrefs.viewMode,
  fridgeGroupByZone: initialFridgePrefs.groupByZone,
  collapsedFridgeZones: new Set(initialFridgePrefs.collapsedZones),
  fridgeStatsDays: 30,
  fridgeLedgerCollapsed: false,
  fridgeLedgerPage: 0,
  fridgeLedgerAction: "all",
  fridgeLedgerSearch: "",
  fridgeLedgerData: null,
  fridgeLedgerDirty: true,
  fridgeLedgerLoading: false,
  fridgeLedgerReqSeq: 0,
  editingNoteRecipeId: null,
  detailScale: 1,
  currentDetailId: null,
  lastSyncAt: 0,
  syncCursor: "",
  pendingBackupImport: null,
  pantryToFridgeCandidates: [],
  dirtyViews: new Set(["recipes", "wishlist", "sourcing", "fridge"]),
  editor: {
    id: null,
    dirty: false,
    tags: new Set(),
    coverId: null,
    imageBase64: null,
    imageExt: "jpg",
    existingImagePath: null,
    removeImage: false,
    mainIngredients: [],
    seasonings: [],
    steps: []
  },
  sourcingEditor: {
    id: null,
    dirty: false,
    category: "main",
    rating: "must",
    tags: new Set()
  },
  fridgeEditor: {
    id: null,
    dirty: false,
    zone: "chiller",
    prepType: "raw",
    foodGroup: "other",
    groupManual: false,
    freshManual: false,
    mergeIntoId: null
  },
  fridgeConsume: {
    itemId: null,
    action: "eat"
  },
  cookDeduct: {
    recipeTitle: "",
    matches: []
  },
  tagManagerDraft: []
};

let celebrationTimer = null;
let searchDebounceTimer = null;
let sourcingSearchDebounceTimer = null;
let fridgeSearchDebounceTimer = null;
let fridgeLedgerSearchDebounceTimer = null;
let pendingPantryUpdates = {};
let pantryBeforeBatch = {};
let pantryFlushTimer = null;
let pantryFlushPromise = null;
let syncPending = false;
let syncGeneration = 0;
const recipeRequests = new Map();
const cookingIds = new Set();
const tabScroll = new Map();
let stockGuideCache = null;
let recipeLimit = RECIPE_PAGE_SIZE;
let previousFilter = "";
let pendingFridgeConsumes = [];
let fridgeConsumeFlushTimer = null;
let activeFridgeFlushPromise = null;
let fridgeScanner;
let sharedOrder;
let handlingPopState = false;

const wakeLockCtrl = createWakeLockController({
  onStatusChange: () => updateWakeLockButtonUi(),
  onUnsupported: () => showToast("当前浏览器不支持屏幕常亮控制")
});

const cookingTimers = createCookingTimerManager({
  barEl: document.getElementById("cooking-timers-bar"),
  onJumpRecipe: (rid) => {
    if (rid) openRecipeDetail(rid);
  },
  onTimerComplete: (t) => {
    showToast(`⏰「${t.recipeTitle || "倒计时"}」的 ${t.label} 到点啦！`, { timer: true });
  }
});

function toLocalDateStr(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return "";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function loadChefMode() {
  try {
    return localStorage.getItem(CHEF_PREF_STORAGE) === "1";
  } catch {
    return false;
  }
}

function saveChefMode(val) {
  try {
    localStorage.setItem(CHEF_PREF_STORAGE, val ? "1" : "0");
  } catch {
    // ignore
  }
}

function loadFridgePrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(FRIDGE_VIEW_PREF_STORAGE) || "null");
    return {
      viewMode: raw?.viewMode === "card" ? "card" : "compact",
      groupByZone: raw?.groupByZone !== false,
      collapsedZones: Array.isArray(raw?.collapsedZones)
        ? raw.collapsedZones.filter((z) => ["chiller", "freezer", "pantry"].includes(z))
        : []
    };
  } catch {
    return { viewMode: "compact", groupByZone: true, collapsedZones: [] };
  }
}

function saveFridgePrefs() {
  try {
    localStorage.setItem(
      FRIDGE_VIEW_PREF_STORAGE,
      JSON.stringify({
        viewMode: state.fridgeViewMode,
        groupByZone: state.fridgeGroupByZone,
        collapsedZones: Array.from(state.collapsedFridgeZones)
      })
    );
  } catch {
    // ignore
  }
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function showToast(message, { timer = false } = {}) {
  const stack = document.getElementById("toast-stack");
  if (!stack) return;
  const el = document.createElement("div");
  el.className = timer ? "toast-item" : "toast-item status-toast";
  if (!timer) stack.querySelector(".status-toast")?.remove();
  el.textContent = message;
  stack.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 2800);
}

async function copyText(text, success, failure = text) {
  try {
    if (android) android.copyText(text);
    else await navigator.clipboard.writeText(text);
    showToast(success);
  } catch {
    showToast(failure);
  }
}

function showCelebration(mood, title, sub) {
  const overlay = document.getElementById("ameibao-celebration");
  const sealBox = document.getElementById("celebration-ameibao");
  const titleEl = document.getElementById("celebration-title");
  const subEl = document.getElementById("celebration-sub");
  if (!overlay || !sealBox) return;

  renderAmeibao(sealBox, { mood, size: 150 });
  titleEl.textContent = title;
  subEl.textContent = sub;
  overlay.classList.remove("hidden");

  clearTimeout(celebrationTimer);
  celebrationTimer = setTimeout(() => {
    overlay.classList.add("hidden");
  }, 2400);
}

function setSpeechBubble(text) {
  const el = document.getElementById("header-speech-text");
  if (el && el.textContent !== text) el.textContent = text;
}

function updateCabinLight() {
  const hour = new Date().getHours();
  document.getElementById("app-shell").classList.toggle("evening", hour >= 18 || hour < 6);
  return hour;
}

function updateDefaultSpeech() {
  const hour = updateCabinLight();
  const total = state.index.recipes.length;
  if (state.role === "guest") {
    const srcCount = state.sourcing.items.length;
    setSpeechBubble(
      srcCount > 0
        ? `欢迎来做客！这里有 ${total} 道菜和 ${srcCount} 条买菜心得。`
        : `欢迎来做客！来翻翻这 ${total} 道私房菜吧。`
    );
    return;
  }
  const drafts = state.index.recipes.filter((r) => r.status === "draft").length;
  const wishCount = state.wishlist.items.length;
  const urgentCount = (state.fridge?.items || []).filter(
    (item) => computeFreshnessStatus(item).level === "urgent"
  ).length;
  if (wishCount > 0) {
    setSpeechBubble(`点好 ${wishCount} 道菜啦，一起去买菜吧！`);
  } else if (urgentCount > 0) {
    setSpeechBubble(`冰箱里有 ${urgentCount} 样食材待检查。`);
  } else if (total === 0) {
    setSpeechBubble("小厨房开张啦！先记哪道菜呢？");
  } else if (drafts > 0 && state.chefMode) {
    setSpeechBubble(`小本本里有 ${total} 道菜，还有 ${drafts} 道待补全。`);
  } else {
    if (hour >= 5 && hour < 10) setSpeechBubble("早呀，今天想吃点什么？");
    else if (hour >= 17 && hour < 21) setSpeechBubble("回来啦，晚饭想吃点什么？");
    else if (hour >= 21 || hour < 5) setSpeechBubble("夜深啦，想吃碗热汤面吗？");
    else setSpeechBubble("今天，你们想吃点什么？");
  }
}

function syncBodyModalLock() {
  const anyOpen = Boolean(document.querySelector(".modal-backdrop:not(.hidden)"));
  document.body.classList.toggle("modal-open", anyOpen);
}

function openModal(id, { skipHistory = false } = {}) {
  const modal = document.getElementById(id);
  if (modal) {
    const wasHidden = modal.classList.contains("hidden");
    // Don't carry the previous screen's feedback over the new controls. Timers stay visible.
    if (wasHidden) document.querySelector("#toast-stack .status-toast")?.remove();
    modal.classList.remove("hidden");
    syncBodyModalLock();
    if (!android && wasHidden && !skipHistory && !handlingPopState) {
      const nextUrl =
        id === "recipe-detail-modal" && state.currentDetailId
          ? `#recipe/${encodeURIComponent(state.currentDetailId)}`
          : window.location.href;
      try {
        history.pushState({ ameibaoModal: id, recipeId: state.currentDetailId || null }, "", nextUrl);
      } catch {
        // ignore history error
      }
    }
  }
}

function closeModal(id) {
  const modal = document.getElementById(id);
  if (modal) {
    modal.classList.add("hidden");
    fridgeScanner?.close(id);
    if (id === "import-backup-modal") state.pendingBackupImport = null;
    if (id === "recipe-detail-modal") {
      state.currentDetailId = null;
      wakeLockCtrl.release();
      if (!handlingPopState && window.location.hash.startsWith("#recipe/")) {
        try {
          history.replaceState(
            null,
            "",
            `${window.location.pathname}${window.location.search}`
          );
        } catch {
          // ignore history error
        }
      }
    }
    syncBodyModalLock();
    if (android && sharedOrder) queueMicrotask(openPendingShare);
  }
}

function attemptCloseModal(id) {
  if (id === "import-backup-modal" && document.getElementById("confirm-import-backup-btn").disabled) return false;
  if ((id === "fridge-scan-modal" || id === "vision-modal") && !fridgeScanner.canClose(id)) return false;
  if (id === "recipe-editor-modal" && state.editor.dirty) {
    if (!window.confirm("菜谱还有未保存的改动，确定要放弃修改吗？")) {
      return false;
    }
    state.editor.dirty = false;
  }
  if (id === "sourcing-editor-modal" && state.sourcingEditor.dirty) {
    if (!window.confirm("好物渠道还有未保存的改动，确定要放弃修改吗？")) {
      return false;
    }
    state.sourcingEditor.dirty = false;
  }
  if (id === "fridge-editor-modal" && state.fridgeEditor.dirty) {
    if (!window.confirm("冰箱食材还有未保存的改动，确定要放弃修改吗？")) {
      return false;
    }
    state.fridgeEditor.dirty = false;
  }
  closeModal(id);
  return true;
}

function androidBack() {
  if (window.closeAndroidPasswords?.()) return true;
  const overlay = document.getElementById("ameibao-celebration");
  if (!overlay.classList.contains("hidden")) {
    overlay.classList.add("hidden");
    return true;
  }
  const id = MODAL_STACK_ORDER.find((id) => !document.getElementById(id).classList.contains("hidden"));
  if (!id) return cabinPreview?.back() ?? false;
  attemptCloseModal(id);
  return true;
}

function updateWakeLockButtonUi() {
  const btn = document.getElementById("detail-wakelock-btn");
  if (!btn) return;
  btn.classList.toggle("active", wakeLockCtrl.state.active);
  btn.textContent = wakeLockCtrl.state.active ? "🔆 屏幕常亮中" : "💡 做菜常亮";
}

function registerServiceWorker() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // ignore SW registration failure in unsupported contexts
    });
  }
}

function takeSharedOrder() {
  const url = new URL(location.href);
  const id = url.searchParams.get("share-in");
  if (id === null && url.pathname !== "/share-in") return null;
  history.replaceState(null, "", "/");
  const worker = navigator.serviceWorker?.controller;
  const missing = { error: "未能接收分享，请从相册选择订单截图，或重新分享" };
  if (!worker || !id || id === "missing") return missing;
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timeout = setTimeout(() => finish(null), 4000);
    function finish(share) {
      clearTimeout(timeout);
      channel.port1.close();
      resolve(share || missing);
    }
    channel.port1.onmessage = (event) => finish(event.data);
    channel.port1.onmessageerror = () => finish(null);
    try {
      worker.postMessage({ type: "TAKE_SHARED_ORDER", id }, [channel.port2]);
    } catch {
      finish(null);
    }
  });
}

async function receiveAndroidShares() {
  try {
    const incoming = JSON.parse(android.takeShares());
    if (!incoming.length) return;
    const limit = 30 * 1024 * 1024;
    if (incoming.length > 5) throw new Error();
    const files = [];
    for (const item of incoming) {
      const url = new URL(item.url, location.href);
      if (url.origin !== location.origin || !url.pathname.startsWith("/incoming/") ||
          !item.type.startsWith("image/") || item.size > limit) throw new Error();
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw new Error();
      const blob = await response.blob();
      if (!blob.size || blob.size > limit) throw new Error();
      files.push(new File([blob], item.name, { type: item.type }));
    }
    // Android share intents can also come from another app without a user gesture.
    sharedOrder = { files, needsConfirmation: true };
    if (!state.authenticated) {
      document.getElementById("lock-share").classList.remove("hidden");
    } else {
      openPendingShare();
      if (sharedOrder) showToast("已收到分享图片，完成当前操作后继续入库");
    }
  } catch {
    showToast("未能接收图片，请重新分享最多 5 张图片，每张不超过 30 MB");
  }
}

function renderLockScreen() {
  cabinPreview?.lock();
  syncGeneration += 1;
  tabScroll.clear();
  state.editingNoteRecipeId = null;
  state.pendingOnly = false;
  state.syncCursor = "";
  state.recipeCache.clear();
  recipeRequests.clear();
  for (const id of MODAL_STACK_ORDER) closeModal(id);
  wakeLockCtrl.release();
  cookingTimers.clearAll();
  document.getElementById("lock-screen").classList.remove("hidden");
  document.getElementById("app-shell").classList.add("hidden");
  document.getElementById("lock-hint").classList.toggle("hidden", !state.guestEnabled);
  document.getElementById("lock-share").classList.toggle("hidden", !sharedOrder);
  document.getElementById("passcode-input").placeholder = state.guestEnabled ? "家庭密码或访客密码" : "家庭密码";

  const envWarning = document.getElementById("env-warning");
  if (!state.configured) {
    envWarning.classList.remove("hidden");
    envWarning.innerHTML = `
      <strong>后台尚未完成配置：</strong>还缺少环境变量 <code>${escapeHtml(
        state.missingEnv.join(", ")
      )}</code>。<br/>
      请先按 <code>SERVER_DEPLOY.md</code> 在 <code>.env</code> 中填写配置并重启服务。
    `;
  } else {
    envWarning.classList.add("hidden");
  }
}

function renderAppShell() {
  document.getElementById("lock-screen").classList.add("hidden");
  document.getElementById("app-shell").classList.remove("hidden");
  applyRoleUi();
  applyChefModeUi();
  renderAll();
  cabinPreview?.enter(state.role, !sharedOrder && !location.hash.startsWith("#recipe/"));
  openPendingShare();
}

function openPendingShare() {
  if (!sharedOrder || !state.authenticated) return;
  // Settings is a navigation sheet. Never discard an editor, a backup or a password dialog.
  if (document.querySelector("dialog[open], .modal-backdrop:not(.hidden):not(#settings-modal)")) return;
  const settings = document.getElementById("settings-modal");
  const inSettings = !settings.classList.contains("hidden");
  if (inSettings && (settings.querySelector("#import-backup-btn:disabled") ||
      [...settings.querySelectorAll("input[type=text]")].some(input => input.value !== input.defaultValue))) return;

  const order = sharedOrder;
  sharedOrder = null;
  if (state.role === "family") {
    if (inSettings) closeModal("settings-modal");
    cabinPreview?.leave();
    switchMobileTab("fridge");
    fridgeScanner.openSharedOrder(order);
  } else {
    showToast("访客不能入库，请用家庭密码登录后重新分享");
  }
}

function applyRoleUi() {
  const isGuest = state.role === "guest";
  if (isGuest) {
    state.chefMode = false;
    if (state.mobileTab === "wishlist" || state.mobileTab === "fridge") {
      state.mobileTab = "catalog";
    }
    if (state.desktopTab === "fridge") {
      state.desktopTab = "recipes";
    }
  }

  document.querySelectorAll(".family-only").forEach((el) => {
    if (el.classList.contains("chef-only")) return;
    el.classList.toggle("hidden", isGuest);
  });
  document.querySelectorAll(".guest-only").forEach((el) => {
    el.classList.toggle("hidden", !isGuest);
  });

  const bottomNav = document.getElementById("mobile-bottom-nav");
  if (bottomNav) {
    bottomNav.classList.toggle("guest-nav", isGuest);
  }

  const grid = document.getElementById("workspace-grid");
  if (grid) {
    grid.classList.toggle("guest-layout", isGuest);
    grid.classList.toggle("sourcing-layout", state.desktopTab === "sourcing");
    grid.classList.toggle("fridge-layout", state.desktopTab === "fridge" && !isGuest);
  }

  document.querySelectorAll(".section-tab-btn").forEach((btn) => {
    const active = btn.dataset.desktopTab === state.desktopTab;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  });

  syncMobilePanes();
}

function syncMobilePanes() {
  cabinPreview?.pane(state.mobileTab);
  document.getElementById("app-shell").dataset.pane = state.mobileTab;
  document
    .getElementById("catalog-pane")
    .classList.toggle("active-mobile-pane", state.mobileTab === "catalog");
  document
    .getElementById("wishlist-pane")
    .classList.toggle("active-mobile-pane", state.mobileTab === "wishlist" && state.role !== "guest");
  document
    .getElementById("sourcing-pane")
    .classList.toggle("active-mobile-pane", state.mobileTab === "sourcing");
  document
    .getElementById("fridge-pane")
    ?.classList.toggle("active-mobile-pane", state.mobileTab === "fridge" && state.role !== "guest");

  document.querySelectorAll(".bottom-nav-item").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === state.mobileTab);
    if (btn.dataset.tab === state.mobileTab) btn.setAttribute("aria-current", "page");
    else btn.removeAttribute("aria-current");
  });
}

function applyChefModeUi() {
  const activeChef = state.role === "family" && state.chefMode;
  const btn = document.getElementById("chef-mode-btn");
  const label = document.getElementById("chef-mode-label");
  if (btn && label) {
    btn.classList.toggle("chef-active", activeChef);
    btn.setAttribute("aria-pressed", activeChef ? "true" : "false");
    label.textContent = activeChef ? "退出编辑" : "主厨模式";
  }

  document.querySelectorAll(".chef-only").forEach((el) => {
    if (el.id === "chef-fab-btn") {
      el.classList.toggle("hidden", !activeChef || state.mobileTab !== "catalog");
    } else {
      el.classList.toggle("hidden", !activeChef);
    }
  });
}

function getTagMeta(tagName) {
  return (
    (state.index.tags || []).find((t) => t.name === tagName) || {
      name: tagName,
      emoji: "🏷️",
      color: "sky"
    }
  );
}

function lineIcon(id) {
  return `<svg class="line-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#${id}"/></svg>`;
}

function tagIcon(tag) {
  const symbol = tag.emoji || "🏷️";
  if (symbol === "🏷️" || symbol === "🍽️") return foodIcon(tag.name) || symbol;
  if (["肉菜🍖", "素菜🥬", "快手下饭🍚", "主食面点🍜", "甜点小食🍮"].includes(tag.name + symbol)) {
    return foodIcon(tag.name) || symbol;
  }
  return escapeHtml(symbol);
}

function queryMatchesIngredientText(text, q, qCanon) {
  const raw = String(text || "").toLowerCase();
  if (!raw) return false;
  if (raw.includes(q)) return true;
  if (qCanon && qCanon !== q && raw.includes(qCanon)) return true;
  const canon = canonicalizeIngredientName(raw);
  if (canon && (canon.includes(q) || (qCanon && canon.includes(qCanon)))) return true;
  return false;
}

function getStockGuide() {
  const recipes = state.index.recipes;
  const stock = state.role === "family" ? state.fridge.items : null;
  const minute = Math.floor(Date.now() / 60000);
  if (stockGuideCache?.recipes !== recipes || stockGuideCache.stock !== stock || stockGuideCache.minute !== minute) {
    const guide = buildStockGuide(stock?.length ? recipes : [], stock);
    stockGuideCache = { recipes, stock, minute, ...guide };
  }
  return stockGuideCache;
}

function getFilteredRecipes() {
  const q = state.search.trim().toLowerCase();
  const qCanon = q ? canonicalizeIngredientName(q) : "";
  const selected = Array.from(state.selectedTags);
  const guide = getStockGuide();

  let list = state.index.recipes.filter((rec) => {
    if (state.specialFilter === "draft" && rec.status !== "draft") {
      return false;
    }
    if (state.specialFilter === "fridge") {
      if (state.role !== "family") return false;
      if (!guide.dishes.has(rec.id)) return false;
    }
    if (selected.length > 0) {
      const recTags = new Set(rec.tags || []);
      if (state.tagLogic === "and") {
        if (!selected.every((t) => recTags.has(t))) return false;
      } else {
        if (!selected.some((t) => recTags.has(t))) return false;
      }
    }
    if (q) {
      const titleHit = queryMatchesIngredientText(rec.title, q, qCanon);
      const tagHit = (rec.tags || []).some((t) => t.toLowerCase().includes(q));
      const mainHit = (rec.mainIngredients || []).some((m) =>
        queryMatchesIngredientText(m, q, qCanon)
      );
      const seaHit = (rec.seasonings || []).some((s) =>
        queryMatchesIngredientText(s, q, qCanon)
      );
      const noteHit = (rec.notePreview || "").toLowerCase().includes(q);
      if (!titleHit && !tagHit && !mainHit && !seaHit && !noteHit) return false;
    }
    return true;
  });

  if (state.specialFilter === "fridge") {
    list.sort((left, right) => compareStockMatches(guide.dishes.get(left.id), guide.dishes.get(right.id)));
  } else if (state.specialFilter === "popular") {
    list = [...list].sort((a, b) => (b.cookCount || 0) - (a.cookCount || 0));
  } else if (state.specialFilter === "stale") {
    list = [...list].sort((a, b) => {
      const da = a.lastCookedAt ? Date.parse(a.lastCookedAt) || 0 : 0;
      const db = b.lastCookedAt ? Date.parse(b.lastCookedAt) || 0 : 0;
      if (da !== db) return da - db;
      return (a.cookCount || 0) - (b.cookCount || 0);
    });
  }
  return list;
}

function findQueryIngredientMatch(rec, query) {
  const q = query.trim().toLowerCase();
  if (!q) return "";
  const qCanon = canonicalizeIngredientName(q);
  if (queryMatchesIngredientText(rec.title, q, qCanon)) return "";
  const mainMatch = (rec.mainIngredients || []).find((m) =>
    queryMatchesIngredientText(m, q, qCanon)
  );
  if (mainMatch) return `主料含：${mainMatch}`;
  const seaMatch = (rec.seasonings || []).find((s) =>
    queryMatchesIngredientText(s, q, qCanon)
  );
  if (seaMatch) return `调料含：${seaMatch}`;
  return "";
}

function renderFilterChips() {
  const container = document.getElementById("tag-filter-list");
  const recipes = state.index.recipes || [];
  const tagCounts = new Map();
  let draftCount = 0;

  for (const r of recipes) {
    if (r.status === "draft") draftCount += 1;
    for (const t of r.tags || []) {
      tagCounts.set(t, (tagCounts.get(t) || 0) + 1);
    }
  }

  const chips = [];
  const isAll = state.selectedTags.size === 0 && state.specialFilter === "all";
  chips.push(
    `<button type="button" class="tag-chip ${isAll ? "active" : ""}" data-filter-all="1">全部 <span class="tag-chip-count">${recipes.length}</span></button>`
  );

  if (state.role === "family" && (draftCount > 0 || state.chefMode)) {
    chips.push(
      `<button type="button" class="tag-chip draft-chip ${
        state.specialFilter === "draft" ? "active" : ""
      }" data-special-filter="draft">📝 待补全 <span class="tag-chip-count">${draftCount}</span></button>`
    );
  }

  if (state.role === "family" && (state.fridge.items.length || state.specialFilter === "fridge")) {
    const fridgeRecipeCount = getStockGuide().count;
    chips.push(
      `<button type="button" class="tag-chip ${
        state.specialFilter === "fridge" ? "active" : ""
      }" data-special-filter="fridge">按冰箱选菜 <span class="tag-chip-count">${fridgeRecipeCount}</span></button>`
    );
  }

  chips.push(
    `<button type="button" class="tag-chip ${
      state.specialFilter === "popular" ? "active" : ""
    }" data-special-filter="popular">经常做</button>`
  );

  chips.push(
    `<button type="button" class="tag-chip ${
      state.specialFilter === "stale" ? "active" : ""
    }" data-special-filter="stale">好久没吃</button>`
  );

  for (const tag of state.index.tags || []) {
    const count = tagCounts.get(tag.name) || 0;
    const active = state.selectedTags.has(tag.name);
    chips.push(
      `<button type="button" class="tag-chip ${active ? "active" : ""}" data-tag-filter="${escapeHtml(
        tag.name
      )}">${tagIcon(tag)} ${escapeHtml(
        tag.name
      )} <span class="tag-chip-count">${count}</span></button>`
    );
  }

  container.innerHTML = chips.join("");

  const logicBtn = document.getElementById("tag-logic-btn");
  logicBtn.classList.toggle("hidden", state.selectedTags.size < 2);
  logicBtn.textContent =
    state.tagLogic === "and" ? "同时包含所选标签" : "包含任一所选标签";

  const hasFilters =
    Boolean(state.search.trim()) ||
    state.selectedTags.size > 0 ||
    state.specialFilter !== "all";
  document.getElementById("clear-filters-btn").classList.toggle("hidden", !hasFilters);
}

function recipeThumbnail(recipe) {
  const src = recipe.imagePath
    ? buildImageUrl(recipe.imagePath)
    : `/icons/cabin/dish-${recipeCover(recipe)}.webp`;
  const alt = recipe.imagePath ? recipe.title : "";
  return `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" loading="lazy" decoding="async" />`;
}

function renderRecipeGrid(append = false) {
  const container = document.getElementById("recipe-list-container");
  container.classList.toggle("list-mode", state.viewMode === "list");
  const filter = JSON.stringify([state.search, state.specialFilter, state.tagLogic, ...state.selectedTags]);
  if (filter !== previousFilter) recipeLimit = RECIPE_PAGE_SIZE;
  previousFilter = filter;
  const start = append ? container.childElementCount : 0;
  if (append) recipeLimit += RECIPE_PAGE_SIZE;
  const filtered = getFilteredRecipes();
  cabinPreview?.suggest("catalog", filtered, state.search.trim() ? "search" : state.specialFilter);
  const guide = getStockGuide();
  const byStock = state.specialFilter === "fridge";
  document.getElementById("stock-guide-note").classList.toggle("hidden", !byStock);
  const more = document.getElementById("more-recipes-btn");
  more.classList.toggle("hidden", filtered.length <= recipeLimit);
  more.textContent = `再看 ${Math.min(RECIPE_PAGE_SIZE, Math.max(0, filtered.length - recipeLimit))} 道菜`;
  document.getElementById("recipe-count-label").textContent = filtered.length === state.index.recipes.length
    ? `共 ${filtered.length} 道菜` : `找到 ${filtered.length} 道菜`;

  if (state.index.recipes.length === 0) {
    const emptyActions =
      state.role === "family"
        ? `
          <div class="empty-state-actions">
            <button type="button" class="btn btn-ice" id="empty-seed-btn">放入 3 道示例菜</button>
            <button type="button" class="btn btn-primary" id="empty-add-btn">＋ 记第一道菜</button>
          </div>
        `
        : "";

    container.innerHTML = `
      <div class="empty-state-card">
        <img class="empty-seal" src="/icons/cabin/book.webp" alt="" />
        <h3>菜谱的第一页还空着呢</h3>
        <p class="muted-text">${
          state.role === "family"
            ? "记下你们最爱的一道菜，或先用示例菜试试点菜。"
            : "等主人写下拿手菜，再来一起翻翻吧。"
        }</p>
        ${emptyActions}
      </div>
    `;
    return;
  }

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="empty-state-card">
        <img class="empty-seal" src="/icons/cabin/book.webp" alt="" />
        <h3>小本本里没找到这道菜</h3>
        <p class="muted-text">换个食材关键词试试，或者重置筛选看看全部菜谱～</p>
        <div class="empty-state-actions">
          <button type="button" class="btn btn-ice" id="empty-reset-btn">查看全部菜谱</button>
        </div>
      </div>
    `;
    return;
  }

  const wishlistSet = new Set((state.wishlist.items || []).map((i) => i.recipeId));
  const isFamily = state.role === "family";
  const canEdit = isFamily && state.chefMode;

  const markup = filtered.slice(start, recipeLimit)
    .map((rec) => {
      const inWish = wishlistSet.has(rec.id);

      const tagHtml = (rec.tags || [])
        .slice(0, 3)
        .map((tagName) => {
          const meta = getTagMeta(tagName);
          return `<span class="mini-tag color-${escapeHtml(meta.color || "sky")}">${tagIcon(meta)} ${escapeHtml(tagName)}</span>`;
        })
        .join("");
      const extraTags =
        (rec.tags || []).length > 3
          ? `<span class="mini-tag">+${rec.tags.length - 3}</span>`
          : "";

      const ingPreview = (rec.mainIngredients || []).slice(0, 4).join(" · ");
      const matchHint = findQueryIngredientMatch(rec, state.search);
      const match = guide.dishes.get(rec.id);
      let fridgeHintHtml = "";
      if (match) {
        const hint = byStock || !match.missing.length ? stockHint(match) : `冰箱有 ${match.first.name}`;
        fridgeHintHtml = `<span class="match-hint-pill fridge-ok">${escapeHtml(hint)}</span>`;
        if (match.urgent) {
          fridgeHintHtml += `<span class="match-hint-pill fridge-urgent">先检查 ${escapeHtml(match.urgent.name)}</span>`;
        }
      }

      return `
        <article class="recipe-card" data-open-recipe="${escapeHtml(rec.id)}">
          <div class="recipe-card-media">
            ${recipeThumbnail(rec)}
            ${rec.status === "draft" ? '<span class="card-badge-draft">📝 待补全</span>' : ""}
            ${
              isFamily
                ? `<button
                    type="button"
                    class="card-wish-btn ${inWish ? "in-wishlist" : ""}"
                    data-toggle-wish="${escapeHtml(rec.id)}"
                    aria-pressed="${inWish}"
                    aria-label="${inWish ? "已在想吃清单" : "加入想吃清单"}"
                  >
                    <svg class="line-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#nav-heart"/></svg>想吃
                  </button>`
                : ""
            }
            ${
              canEdit
                ? `<button type="button" class="card-edit-btn" data-edit-recipe="${escapeHtml(
                    rec.id
                  )}" title="编辑菜谱" aria-label="编辑菜谱">✏️</button>`
                : ""
            }
          </div>
          <div class="recipe-card-body">
            <h3 class="recipe-card-title"><button type="button" class="recipe-title-btn">${escapeHtml(rec.title)}</button></h3>
            <div class="recipe-card-tags">${tagHtml}${extraTags}</div>
            ${matchHint ? `<span class="match-hint-pill">${escapeHtml(matchHint)}</span>` : ""}
            ${fridgeHintHtml}
            <p class="recipe-card-ings${byStock ? " stock-ingredients" : ""}">${
              byStock && match?.missing.length > 1
                ? escapeHtml(match.missing.join("、"))
                : ingPreview
                ? escapeHtml(ingPreview)
                : isFamily
                  ? "点击查看或补全材料"
                  : "点击查看详情"
            }</p>
          </div>
        </article>
      `;
    })
    .join("");
  if (append) container.insertAdjacentHTML("beforeend", markup);
  else container.innerHTML = markup;
}

function loadRecipe(recipeId) {
  if (state.recipeCache.has(recipeId)) return Promise.resolve(state.recipeCache.get(recipeId));
  if (recipeRequests.has(recipeId)) return recipeRequests.get(recipeId);
  const request = api.getRecipe(recipeId).then(({ recipe }) => {
    if (recipeRequests.get(recipeId) !== request) return state.recipeCache.get(recipeId);
    state.recipeCache.set(recipeId, recipe);
    return recipe;
  }).finally(() => {
    if (recipeRequests.get(recipeId) === request) recipeRequests.delete(recipeId);
  });
  recipeRequests.set(recipeId, request);
  return request;
}

async function ensureWishlistRecipesLoaded() {
  if (state.role !== "family") return;
  const items = state.wishlist.items || [];
  const missing = items
    .map((i) => i.recipeId)
    .filter((id) => !state.recipeCache.has(id));
  if (missing.length === 0) return;

  await Promise.allSettled(missing.map(loadRecipe));
  if (!state.authenticated || state.role !== "family") return;
  persistLocalSnapshot();
  state.dirtyViews.add("wishlist");
  flushDirtyVisibleViews();
}

async function flushPendingPantryUpdates() {
  clearTimeout(pantryFlushTimer);
  pantryFlushTimer = null;
  if (pantryFlushPromise) return pantryFlushPromise;
  if (!Object.keys(pendingPantryUpdates).length) return;
  pantryFlushPromise = (async () => {
    while (Object.keys(pendingPantryUpdates).length) {
      const batch = pendingPantryUpdates;
      const original = pantryBeforeBatch;
      pendingPantryUpdates = {};
      pantryBeforeBatch = {};
      try {
        const res = await api.checkPantry({ updates: batch });
        state.wishlist = res.wishlist;
      } catch {
        for (const [key, checked] of Object.entries(original)) {
          if (checked) state.wishlist.checkedIngredients[key] = true;
          else delete state.wishlist.checkedIngredients[key];
        }
        state.syncCursor = "";
        showToast(android ? "保存失败，勾选已恢复" : "勾选未同步，已恢复原状态，请联网后重试");
      }
      for (const [key, checked] of Object.entries(pendingPantryUpdates)) {
        pantryBeforeBatch[key] = Boolean(state.wishlist.checkedIngredients[key]);
        if (checked) state.wishlist.checkedIngredients[key] = true;
        else delete state.wishlist.checkedIngredients[key];
      }
      if (!Object.keys(pendingPantryUpdates).length) persistLocalSnapshot();
      renderWishlistPane();
    }
  })().finally(() => { pantryFlushPromise = null; });
  return pantryFlushPromise;
}

function queuePantryUpdate(key, checked) {
  if (!state.wishlist.checkedIngredients) {
    state.wishlist.checkedIngredients = {};
  }
  pantryBeforeBatch[key] ??= Boolean(state.wishlist.checkedIngredients[key]);
  if (checked) state.wishlist.checkedIngredients[key] = true;
  else delete state.wishlist.checkedIngredients[key];
  pendingPantryUpdates[key] = Boolean(checked);
  renderWishlistPane();

  clearTimeout(pantryFlushTimer);
  pantryFlushTimer = setTimeout(flushPendingPantryUpdates, 350);
}

function buildSourcingShopCounts(sourcingItems) {
  const counts = new Map();
  for (const s of sourcingItems || []) {
    const key = getSourcingShopKey(s, "shop");
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
}

function renderWishlistPane() {
  cabinPreview?.suggest("wishlist", state.wishlist.items);
  if (state.role !== "family") return;

  const items = state.wishlist.items || [];
  const customItems = state.wishlist.customItems || [];
  const feedBadgeText = document.getElementById("feed-badge-text");
  if (feedBadgeText) {
    feedBadgeText.textContent = `已投喂 ${state.wishlist.feedCount || 0} 次`;
  }

  document.getElementById("wishlist-count-pill").textContent = `${items.length} 道`;
  const pendingCustomCount = customItems.filter((c) => !c.checked).length;
  const badgeCount = items.length + pendingCustomCount;
  const mobileBadge = document.getElementById("mobile-wishlist-badge");
  if (mobileBadge) {
    mobileBadge.textContent = String(badgeCount);
    mobileBadge.classList.toggle("hidden", badgeCount === 0);
  }

  const dishesEl = document.getElementById("wishlist-dishes");
  const draft = dishesEl.querySelector("[data-note-input]");
  if (state.editingNoteRecipeId && !items.some((item) => item.recipeId === state.editingNoteRecipeId)) {
    state.editingNoteRecipeId = null;
  }
  if (items.length === 0) {
    dishesEl.innerHTML = `
      <div class="muted-text empty-wishes">
        <img src="/icons/cabin/heart.webp" width="96" height="96" alt="" />
        在菜单点 <strong>♡ 想吃</strong>，${android ? "就能把菜加到这里" : "两个人都能看到"}。
      </div>
    `;
  } else {
    const quickWishNotes = ["今晚吃", "明天做", "周末大餐", "带饭便当", "少油少辣"];
    const recipesById = new Map(state.index.recipes.map((recipe) => [recipe.id, recipe]));
    dishesEl.innerHTML = items
      .map((item) => {
        const thumb = recipeThumbnail(recipesById.get(item.recipeId) || item);

        const isEditingNote = state.editingNoteRecipeId === item.recipeId;
        const note = draft?.dataset.noteInput === item.recipeId ? draft.value : item.note;
        const notePart = isEditingNote
          ? `
            <input type="text" class="inline-wish-note-input" maxlength="80" data-note-input="${escapeHtml(
              item.recipeId
            )}" value="${escapeHtml(note || "")}" placeholder="例如少辣" aria-label="点菜备注" />
            <div class="quick-wish-notes">
              <button type="button" class="mini-pill-btn active" data-save-note="${escapeHtml(
                item.recipeId
              )}">保存</button>
              <button type="button" class="mini-link-btn" data-cancel-note>取消</button>
            </div>
            <div class="quick-wish-notes">
              ${quickWishNotes
                .map(
                  (qn) =>
                    `<button type="button" class="mini-pill-btn" data-quick-wish-note="${escapeHtml(
                      item.recipeId
                    )}" data-note-val="${escapeHtml(qn)}">${escapeHtml(qn)}</button>`
                )
                .join("")}
            </div>
          `
          : `
            <button type="button" class="wishlist-dish-note-btn" data-edit-note="${escapeHtml(
              item.recipeId
            )}">
              ${item.note ? `💬 ${escapeHtml(item.note)}` : "+ 加备注"}
            </button>
          `;

        return `
          <div class="wishlist-dish-row">
            <div class="wishlist-dish-thumb" data-open-recipe="${escapeHtml(item.recipeId)}">
              ${thumb}
            </div>
            <div class="wishlist-dish-info">
              <div class="wishlist-dish-name" data-open-recipe="${escapeHtml(
                item.recipeId
              )}">${escapeHtml(item.title)}</div>
              ${notePart}
            </div>
            <div class="wishlist-dish-actions">
              <button type="button" class="btn btn-ice btn-sm" data-cook-dish="${escapeHtml(
                item.recipeId
              )}">做好了 ✓</button>
              <button type="button" class="mini-link-btn danger" data-remove-wish="${escapeHtml(
                item.recipeId
              )}">移出</button>
            </div>
          </div>
        `;
      })
      .join("");
  }

  const ingredients = mergePantryIngredients(items, state.recipeCache);
  const merged = shoppingProgress(ingredients, state.wishlist, state.pendingOnly);
  const checkedMap = state.wishlist.checkedIngredients || {};
  const pantryEl = document.getElementById("pantry-merged-list");
  const hasCheckedCustom = customItems.some((c) => c.checked);
  const hasAnyChecked = Object.keys(checkedMap).length > 0 || hasCheckedCustom;
  const hasCheckedMain = ingredients.mainGroups.some((g) => Boolean(checkedMap[g.key]));
  const hasCheckedFridgeable = hasCheckedMain || hasCheckedCustom;
  const hasAnyPantry = merged.total > 0;
  const incomplete = ingredients.missingRecipeIds.length > 0;
  document.getElementById("shopping-progress").classList.toggle("hidden", !hasAnyPantry);
  document.getElementById("shopping-count").textContent = `待买 ${merged.pending} / ${merged.total} 样`;
  const meter = document.getElementById("shopping-meter");
  meter.max = merged.total || 1;
  meter.value = merged.total - merged.pending;
  const pendingButton = document.getElementById("pending-only-btn");
  pendingButton.classList.toggle("active", state.pendingOnly);
  pendingButton.setAttribute("aria-pressed", String(state.pendingOnly));
  document.getElementById("pantry-incomplete").classList.toggle("hidden", !incomplete);

  document
    .getElementById("clear-checked-pantry-btn")
    ?.classList.toggle("hidden", !hasAnyChecked);
  document
    .getElementById("pantry-batch-fridge-btn")
    ?.classList.toggle("hidden", !hasCheckedFridgeable);
  document
    .getElementById("copy-pantry-list-btn")
    ?.classList.toggle("hidden", !merged.pending || incomplete);
  const modeBtn = document.getElementById("pantry-group-mode-btn");
  if (modeBtn) {
    const hasRecipes =
      ingredients.mainGroups.length > 0 || ingredients.seasoningGroups.length > 0;
    modeBtn.classList.toggle("hidden", !hasRecipes);
    modeBtn.classList.toggle("active", state.pantryGroupMode === "channel");
    modeBtn.textContent =
      state.pantryGroupMode === "channel" ? "按主辅料" : "按渠道";
  }

  if (!hasAnyPantry) {
    pantryEl.innerHTML = incomplete ? "" : '<p class="muted-text">点菜后，食材和用量会自动合并到这里。</p>';
    return;
  }
  if (state.pendingOnly && !merged.pending) {
    pantryEl.innerHTML = incomplete ? "" : '<p class="shopping-done">都备齐了，回家开饭！</p>';
    return;
  }

  const sourcingItems = state.sourcing?.items || [];
  const shopCounts = buildSourcingShopCounts(sourcingItems);
  const fridgeItems = state.fridge?.items || [];
  const zoneLabelMap = { freezer: "❄️ 冷冻", chiller: "🧊 冷藏", pantry: "🧺 常温" };

  const renderPantryRows = (groups, defaultIsMain) =>
    groups
      .map((g) => {
        const isMainGroup = g._kind ? g._kind === "main" : defaultIsMain;
        const checked = Boolean(checkedMap[g.key]);
        const srcMatch =
          g._srcMatch !== undefined
            ? g._srcMatch
            : findSourcingForIngredient(g.name, sourcingItems, {
                preferredCategory: isMainGroup ? "main" : "seasoning"
              });
        const srcText =
          srcMatch && (srcMatch.channel || srcMatch.shopOrBrand)
            ? [srcMatch.channel, srcMatch.shopOrBrand].filter(Boolean).join(" · ")
            : "";
        const shopKey = srcMatch ? getSourcingShopKey(srcMatch, "shop") : "";
        const extraBundleCount = shopKey ? Math.max(0, (shopCounts.get(shopKey) || 0) - 1) : 0;
        const bundleBtn =
          extraBundleCount >= 1
            ? `<button type="button" class="pantry-bundle-link" data-jump-sourcing-shop="${escapeHtml(
                shopKey
              )}">🤝 同店还有 ${extraBundleCount} 样可凑单</button>`
            : "";

        const fridgeMatches = findFridgeMatchesForIngredient(g.name, fridgeItems);
        const topFridge = fridgeMatches[0] || null;
        const fridgeText = topFridge
          ? `🧊 冰箱现有：${zoneLabelMap[topFridge.zone] || ""} ${topFridge.name}${
              topFridge.grams ? ` ${formatWeightGrams(topFridge.grams)}` : ""
            }`
          : "";
        return `
          <div class="pantry-item-row ${checked ? "checked" : ""}" data-toggle-pantry="${escapeHtml(
            g.key
          )}">
            <button type="button" aria-pressed="${checked}" aria-label="${escapeHtml(g.name)}已备好" class="pantry-checkbox">${checked ? "✓" : ""}</button>
            <div class="pantry-item-text">
              <div class="pantry-item-top">
                <span class="pantry-item-name">${foodIcon(g.name, isMainGroup ? "" : "seasoning", topFridge?.iconId || srcMatch?.iconId)}${escapeHtml(g.name)}</span>
                <span class="pantry-item-amount">${escapeHtml(g.totalText)}</span>
              </div>
              <div class="pantry-item-sources">${escapeHtml(g.detailText)}</div>
              ${
                srcText
                  ? `<div class="pantry-item-sourcing">📍 常买渠道：${escapeHtml(
                      srcText
                    )}${bundleBtn}</div>`
                  : ""
              }
              ${
                fridgeText || isMainGroup
                  ? `<div class="pantry-item-fridge-row">
                      <span class="pantry-item-fridge">${escapeHtml(fridgeText)}</span>
                      <button type="button" class="pantry-to-fridge-btn" data-pantry-to-fridge="${escapeHtml(
                        g.name
                      )}" data-pantry-amount="${escapeHtml(g.totalText)}">📥 入冰箱</button>
                    </div>`
                  : ""
              }
            </div>
          </div>
        `;
      })
      .join("");

  const renderGroup = (title, groups, isMainGroup = false) => {
    if (groups.length === 0) return "";
    return `
      <div class="pantry-group-title">${title}</div>
      ${renderPantryRows(groups, isMainGroup)}
    `;
  };

  const customHtml =
    merged.custom.length > 0
      ? `
        <div class="pantry-group-title">📝 临时顺便买</div>
        ${merged.custom
          .map((c) => {
            const parsedCustom = parseCustomItemForFridge(c.text, sourcingItems);
            const customFridgeMatches = parsedCustom.name
              ? findFridgeMatchesForIngredient(parsedCustom.name, fridgeItems)
              : [];
            const topFridge = customFridgeMatches[0] || null;
            const fridgeText = topFridge
              ? `🧊 冰箱现有：${zoneLabelMap[topFridge.zone] || ""} ${topFridge.name}${
                  topFridge.grams ? ` ${formatWeightGrams(topFridge.grams)}` : ""
                }`
              : "";
            return `
              <div class="pantry-item-row ${c.checked ? "checked" : ""}" data-toggle-custom="${escapeHtml(
                c.id
              )}">
                <button type="button" aria-pressed="${Boolean(c.checked)}" aria-label="${escapeHtml(c.text)}已备好" class="pantry-checkbox">${c.checked ? "✓" : ""}</button>
                <div class="pantry-item-text">
                  <div class="pantry-item-top">
                    <span class="pantry-item-name">${foodIcon(c.text)}${escapeHtml(c.text)}</span>
                    <button type="button" class="mini-link-btn danger" data-remove-custom="${escapeHtml(
                      c.id
                    )}">删</button>
                  </div>
                  <div class="pantry-item-fridge-row">
                    <span class="pantry-item-fridge">${escapeHtml(fridgeText)}</span>
                    <button type="button" class="pantry-to-fridge-btn" data-custom-to-fridge="${escapeHtml(
                      c.id
                    )}">📥 入冰箱</button>
                  </div>
                </div>
              </div>
            `;
          })
          .join("")}
      `
      : "";

  if (state.pantryGroupMode === "channel") {
    const channelMap = new Map();
    const allGroups = [
      ...merged.mainGroups.map((g) => ({
        ...g,
        _kind: "main",
        _srcMatch: findSourcingForIngredient(g.name, sourcingItems, {
          preferredCategory: "main"
        })
      })),
      ...merged.seasoningGroups.map((g) => ({
        ...g,
        _kind: "seasoning",
        _srcMatch: findSourcingForIngredient(g.name, sourcingItems, {
          preferredCategory: "seasoning"
        })
      }))
    ];
    const FALLBACK_CHAN = "🛒 菜场 / 自备 / 未指定渠道";
    for (const g of allGroups) {
      const ch = g._srcMatch?.channel?.trim() || FALLBACK_CHAN;
      if (!channelMap.has(ch)) channelMap.set(ch, []);
      channelMap.get(ch).push(g);
    }
    const sortedChannels = Array.from(channelMap.entries()).sort((a, b) => {
      if (a[0] === FALLBACK_CHAN) return 1;
      if (b[0] === FALLBACK_CHAN) return -1;
      return b[1].length - a[1].length || a[0].localeCompare(b[0], "zh-CN");
    });
    const channelHtml = sortedChannels
      .map(
        ([ch, grpItems]) => `
          <div class="pantry-group-title">${ch === FALLBACK_CHAN ? ch : `📍 ${escapeHtml(ch)} (${grpItems.length})`}</div>
          ${renderPantryRows(grpItems, true)}
        `
      )
      .join("");
    pantryEl.innerHTML = channelHtml + customHtml;
    return;
  }

  pantryEl.innerHTML =
    renderGroup("🥩 主料采买", merged.mainGroups, true) +
    renderGroup("🧂 调料核对", merged.seasoningGroups, false) +
    customHtml;
}

function getFilteredSourcingItems() {
  const items = state.sourcing?.items || [];
  const q = state.sourcingSearch.trim().toLowerCase();
  const f = state.sourcingFilter;

  return items.filter((item) => {
    if (f === "must" && item.rating !== "must") return false;
    if (f === "cat:main" && item.category !== "main") return false;
    if (f === "cat:seasoning" && item.category !== "seasoning") return false;
    if (f === "cat:other" && item.category !== "other") return false;
    if (f.startsWith("chan:")) {
      const targetChan = f.slice(5);
      if ((item.channel || "").trim() !== targetChan) return false;
    }
    if (f.startsWith("tag:")) {
      const targetTag = f.slice(4);
      if (!(item.tags || []).includes(targetTag)) return false;
    }
    if (f.startsWith("shop:")) {
      const targetShop = f.slice(5);
      if (getSourcingShopKey(item, "shop") !== targetShop) return false;
    }
    if (q) {
      const hay = [
        item.name,
        item.channel,
        item.shopOrBrand,
        item.priceNote,
        item.note,
        item.linkOrCode,
        ...(item.tags || [])
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderSourcingView() {
  const items = state.sourcing?.items || [];
  const countBadge = document.getElementById("sourcing-count-badge");
  if (countBadge) countBadge.textContent = String(items.length);
  const mobileSrcBadge = document.getElementById("mobile-sourcing-badge");
  if (mobileSrcBadge) {
    mobileSrcBadge.textContent = String(items.length);
    mobileSrcBadge.classList.toggle("hidden", items.length === 0);
  }

  document.querySelectorAll("[data-src-view]").forEach((btn) => {
    const active = btn.dataset.srcView === state.sourcingViewMode;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  });

  const filterListEl = document.getElementById("sourcing-filter-list");
  if (filterListEl) {
    const channels = Array.from(
      new Set(items.map((x) => (x.channel || "").trim()).filter(Boolean))
    );
    const customTags = Array.from(
      new Set(items.flatMap((x) => x.tags || []).filter(Boolean))
    );
    const baseFilters = [
      { key: "all", label: `全部 (${items.length})` },
      { key: "must", label: "⭐ 无限回购" },
      { key: "cat:main", icon: foodIcon("牛肉"), label: "好食材" },
      { key: "cat:seasoning", icon: foodIcon("盐"), label: "好调料" },
      { key: "cat:other", icon: foodIcon("坚果"), label: "干货其他" }
    ];
    const channelFilters = channels.map((ch) => ({
      key: `chan:${ch}`,
      label: `📍 ${ch}`
    }));
    const tagFilters = customTags.map((tag) => ({
      key: `tag:${tag}`,
      icon: foodIcon(tag) || "🏷️", label: tag
    }));
    const activeShopFilter = state.sourcingFilter.startsWith("shop:")
      ? [{ key: state.sourcingFilter, label: `🏪 ${state.sourcingFilter.slice(5)}` }]
      : [];

    filterListEl.innerHTML = [
      ...baseFilters,
      ...activeShopFilter,
      ...channelFilters,
      ...tagFilters
    ]
      .map(
        (f) =>
          `<button type="button" class="tag-chip ${
            state.sourcingFilter === f.key ? "active" : ""
          }" data-src-filter="${escapeHtml(f.key)}">${f.icon || ""}${escapeHtml(f.label)}</button>`
      )
      .join("");
  }

  const filtered = getFilteredSourcingItems();
  cabinPreview?.suggest("sourcing", filtered);
  const countLabel = document.getElementById("sourcing-count-label");
  if (countLabel) {
    countLabel.textContent = filtered.length === items.length ? `共 ${items.length} 条好物` : `${filtered.length} / ${items.length} 条好物`;
  }
  const hasFilters = Boolean(state.sourcingSearch.trim()) || state.sourcingFilter !== "all";
  document
    .getElementById("sourcing-clear-filters-btn")
    ?.classList.toggle("hidden", !hasFilters);

  const listEl = document.getElementById("sourcing-list-container");
  if (!listEl) return;

  if (items.length === 0) {
    listEl.className = "sourcing-grid";
    listEl.innerHTML = `
      <div class="empty-state-card">
        <img class="empty-seal" src="/icons/cabin/basket.webp" alt="" />
        <h3>菜篮子里还没有好物</h3>
        <p class="muted-text">${
          state.role === "family"
            ? "记下喜欢的食材、调料和常去的店，下次就能按店凑单。"
            : "主人还没有整理买菜好物渠道心得呢～"
        }</p>
        ${
          state.role === "family"
            ? '<div class="empty-state-actions"><button type="button" class="btn btn-warm" id="empty-add-sourcing-btn">+ 记第一条好物渠道</button></div>'
            : ""
        }
      </div>
    `;
    return;
  }

  if (filtered.length === 0) {
    listEl.className = "sourcing-grid";
    listEl.innerHTML = `
      <div class="empty-state-card">
        <img class="empty-seal" src="/icons/cabin/basket.webp" alt="" />
        <h3>没有找到匹配的买菜好物</h3>
        <p class="muted-text">换个渠道、标签或名称关键词试试吧～</p>
        <div class="empty-state-actions">
          <button type="button" class="btn btn-ice" id="empty-reset-sourcing-btn">查看全部好物</button>
        </div>
      </div>
    `;
    return;
  }

  const catEmoji = { main: "🥩", seasoning: "🧂", other: "🧀" };
  const ratingMeta = {
    must: { label: "⭐ 无限回购", cls: "must" },
    good: { label: "👍 稳定好用", cls: "good" },
    try: { label: "📝 备选待试", cls: "try" }
  };
  const isFamily = state.role === "family";
  const canEdit = isFamily && state.chefMode;
  const shopCounts = buildSourcingShopCounts(items);

  const renderSourcingTags = (item) =>
    (item.tags || []).length > 0
      ? `<div class="sourcing-tags-row">${item.tags
          .map(
            (t) =>
              `<button type="button" class="sourcing-tag-pill" data-src-filter="tag:${escapeHtml(
                t
              )}"># ${escapeHtml(t)}</button>`
          )
          .join("")}</div>`
      : "";

  const renderItemActions = (item, showSearchRecipe = true) => {
    const isHttpUrl = /^https?:\/\//i.test(item.linkOrCode || "");
    return `
      <div class="sourcing-card-actions">
        <div class="sourcing-action-left">
          ${
            isHttpUrl
              ? `<a class="mini-pill-btn" href="${escapeHtml(
                  item.linkOrCode
                )}" target="_blank" rel="noopener noreferrer">🔗 直达链接</a>`
              : ""
          }
          <button type="button" class="mini-pill-btn" data-copy-sourcing="${escapeHtml(
            item.id
          )}">${lineIcon("icon-copy")} 复制信息</button>
          ${
            isFamily
              ? `<button type="button" class="mini-pill-btn" data-src-to-pantry="${escapeHtml(
                  item.id
                )}">${lineIcon("nav-shop")} 顺手加购</button>`
              : ""
          }
          ${
            showSearchRecipe
              ? `<button type="button" class="mini-pill-btn" data-search-recipe-from-src="${escapeHtml(
                  item.name
                )}">${lineIcon("nav-book")} 找菜谱</button>`
              : ""
          }
        </div>
        ${
          canEdit
            ? `
              <div class="sourcing-action-right">
                <button type="button" class="mini-link-btn" data-edit-sourcing="${escapeHtml(
                  item.id
                )}">${lineIcon("icon-edit")} 编辑</button>
                <button type="button" class="mini-link-btn danger" data-delete-sourcing="${escapeHtml(
                  item.id
                )}">${lineIcon("icon-bin")} 删除</button>
              </div>
            `
            : ""
        }
      </div>
    `;
  };

  if (state.sourcingViewMode === "shop" || state.sourcingViewMode === "channel") {
    listEl.className = "sourcing-group-list";
    const groups = groupSourcingByShop(filtered, state.sourcingViewMode);
    const prefixIcon = state.sourcingViewMode === "shop" ? "🏪" : "📍";
    listEl.innerHTML = groups
      .map(
        (grp) => `
          <section class="sourcing-group-card">
            <div class="sourcing-group-header">
              <div class="sourcing-group-title-wrap">
                <h3 class="sourcing-group-title">${prefixIcon} ${escapeHtml(grp.title)}</h3>
                <span class="mini-tag color-sky">${grp.items.length} 件好物</span>
                ${
                  grp.mustCount > 0
                    ? `<span class="mini-tag color-gold">⭐ ${grp.mustCount} 件无限回购</span>`
                    : ""
                }
              </div>
              <button type="button" class="btn btn-ice btn-sm" data-copy-shop-bundle="${escapeHtml(
                grp.key
              )}">${lineIcon("icon-copy")} 复制本店凑单清单</button>
            </div>
            <div class="sourcing-group-items">
              ${grp.items
                .map((item) => {
                  const rm = ratingMeta[item.rating] || ratingMeta.must;
                  const icon = foodIcon(item.name, item.category, item.iconId) || catEmoji[item.category] || "🛒";
                  return `
                    <article class="sourcing-group-item">
                      <div class="sourcing-card-top">
                        <div class="sourcing-card-title-row">
                          <h4 class="sourcing-card-title">${icon} ${escapeHtml(item.name)}</h4>
                          <span class="sourcing-rating-badge ${rm.cls}">${rm.label}</span>
                        </div>
                        ${
                          item.priceNote
                            ? `<span class="sourcing-price-tag">💰 ${escapeHtml(
                                item.priceNote
                              )}</span>`
                            : ""
                        }
                      </div>
                      ${
                        state.sourcingViewMode === "channel" && item.shopOrBrand
                          ? `<div class="sourcing-meta-row"><span>🏪 ${escapeHtml(
                              item.shopOrBrand
                            )}</span></div>`
                          : ""
                      }
                      ${renderSourcingTags(item)}
                      ${
                        item.note
                          ? `<div class="sourcing-note-box">💡 ${escapeHtml(item.note)}</div>`
                          : ""
                      }
                      ${renderItemActions(item, true)}
                    </article>
                  `;
                })
                .join("")}
            </div>
          </section>
        `
      )
      .join("");
    return;
  }

  listEl.className = "sourcing-grid";
  listEl.innerHTML = filtered
    .map((item) => {
      const rm = ratingMeta[item.rating] || ratingMeta.must;
      const icon = foodIcon(item.name, item.category, item.iconId) || catEmoji[item.category] || "🛒";
      const shopKey = getSourcingShopKey(item, "shop");
      const shopTotal = shopCounts.get(shopKey) || 0;
      return `
        <article class="sourcing-card">
          <div class="sourcing-card-top">
            <div class="sourcing-card-title-row">
              <h3 class="sourcing-card-title">${icon} ${escapeHtml(item.name)}</h3>
              <span class="sourcing-rating-badge ${rm.cls}">${rm.label}</span>
            </div>
            ${
              item.channel
                ? `<span class="sourcing-channel-pill">📍 ${escapeHtml(item.channel)}</span>`
                : ""
            }
          </div>

          ${
            item.shopOrBrand || item.priceNote || shopTotal >= 2
              ? `
                <div class="sourcing-meta-row">
                  ${
                    item.shopOrBrand
                      ? `<span>🏪 <button type="button" class="sourcing-shop-btn" data-src-filter="shop:${escapeHtml(
                          shopKey
                        )}">${escapeHtml(item.shopOrBrand)}</button></span>`
                      : ""
                  }
                  ${
                    item.priceNote
                      ? `<span class="sourcing-price-tag">💰 ${escapeHtml(item.priceNote)}</span>`
                      : ""
                  }
                  ${
                    shopTotal >= 2
                      ? `<button type="button" class="sourcing-bundle-pill" data-open-shop-bundle="${escapeHtml(
                          shopKey
                        )}">🤝 同店 ${shopTotal} 件 · 去凑单</button>`
                      : ""
                  }
                </div>
              `
              : ""
          }

          ${renderSourcingTags(item)}

          ${
            item.note
              ? `<div class="sourcing-note-box">💡 ${escapeHtml(item.note)}</div>`
              : ""
          }

          ${renderItemActions(item, true)}
        </article>
      `;
    })
    .join("");
}

function getFilteredFridgeItems() {
  const items = state.fridge?.items || [];
  const q = state.fridgeSearch.trim().toLowerCase();
  const f = state.fridgeFilter;
  const nowMs = Date.now();

  const filtered = items.filter((item) => {
    const st = computeFreshnessStatus(item, nowMs);
    if (f === "urgent" && st.level !== "urgent") return false;
    if (f === "cooked" && item.prepType !== "cooked") return false;
    if (f.startsWith("zone:") && item.zone !== f.slice(5)) return false;
    if (f.startsWith("grp:") && item.foodGroup !== f.slice(4)) return false;
    if (q) {
      const groupLabel = FOOD_GROUPS[item.foodGroup]?.label || "";
      const hay = [item.name, item.note, item.quantityNote, groupLabel]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const levelWeight = { urgent: 3, warn: 2, fresh: 1 };
  return filtered.sort((a, b) => {
    const sa = computeFreshnessStatus(a, nowMs);
    const sb = computeFreshnessStatus(b, nowMs);
    const diff = (levelWeight[sb.level] || 0) - (levelWeight[sa.level] || 0);
    if (diff !== 0) return diff;
    return String(a.storedAt || "").localeCompare(String(b.storedAt || ""));
  });
}

async function flushPendingFridgeConsumes() {
  clearTimeout(fridgeConsumeFlushTimer);
  fridgeConsumeFlushTimer = null;
  if (activeFridgeFlushPromise) {
    await activeFridgeFlushPromise;
  }
  if (pendingFridgeConsumes.length === 0) return;

  activeFridgeFlushPromise = (async () => {
    while (pendingFridgeConsumes.length > 0) {
      const batch = pendingFridgeConsumes.splice(0, pendingFridgeConsumes.length);
      try {
        const res = await api.consumeFridgeBatch(batch.map((b) => b.entry));
        state.fridgeLedgerDirty = true;
        if (res?.fridge) {
          const stillPendingIds = new Set(pendingFridgeConsumes.map((p) => p.id));
          state.fridge = {
            ...res.fridge,
            items: (res.fridge.items || []).filter((x) => !stillPendingIds.has(x.id))
          };
          persistLocalSnapshot();
          renderAll();
        }
      } catch (err) {
        const currentIds = new Set((state.fridge?.items || []).map((x) => x.id));
        const pendingIds = new Set(pendingFridgeConsumes.map((p) => p.id));
        const toRestore = [];
        for (const item of batch) {
          if (!currentIds.has(item.id) && !pendingIds.has(item.id)) {
            toRestore.push(item.itemSnapshot);
          }
        }
        if (toRestore.length > 0) {
          state.fridge.items = [...toRestore, ...(state.fridge?.items || [])];
          persistLocalSnapshot();
          renderAll();
        }
        showToast(`出库失败，已恢复到冰箱：${err.message}`);
      }
    }
  })().finally(() => {
    activeFridgeFlushPromise = null;
  });

  return activeFridgeFlushPromise;
}

function queueOptimisticFridgeEatAll(item) {
  const snapshot = structuredClone(item);
  state.fridge.items = (state.fridge?.items || []).filter((x) => x.id !== item.id);
  state.fridgeLedgerDirty = true;
  persistLocalSnapshot();
  renderAll();
  showToast(`😋 已吃完「${item.name}」并记入饮食账本！`);

  pendingFridgeConsumes.push({
    id: item.id,
    itemSnapshot: snapshot,
    entry: { id: item.id, action: "eat", clearAll: true }
  });
  clearTimeout(fridgeConsumeFlushTimer);
  fridgeConsumeFlushTimer = setTimeout(() => {
    flushPendingFridgeConsumes();
  }, 220);
}

async function loadFridgeLedger() {
  if (state.role !== "family") return;
  const seq = ++state.fridgeLedgerReqSeq;
  state.fridgeLedgerLoading = true;
  renderFridgeStatsView();

  try {
    await flushPendingFridgeConsumes();
    const res = await api.getFridgeLedger({
      days: state.fridgeStatsDays,
      offset: state.fridgeLedgerPage * LEDGER_PAGE_SIZE,
      limit: LEDGER_PAGE_SIZE,
      action: state.fridgeLedgerAction,
      q: state.fridgeLedgerSearch.trim()
    });
    if (seq !== state.fridgeLedgerReqSeq) return;

    if (
      res?.logsPage?.items?.length === 0 &&
      res?.logsPage?.total > 0 &&
      state.fridgeLedgerPage > 0
    ) {
      state.fridgeLedgerPage = Math.max(0, Math.ceil(res.logsPage.total / LEDGER_PAGE_SIZE) - 1);
      state.fridgeLedgerLoading = false;
      return loadFridgeLedger();
    }

    state.fridgeLedgerData = res;
    state.fridgeLedgerDirty = false;
    state.fridgeLedgerLoading = false;
    renderFridgeStatsView();
  } catch (err) {
    if (seq !== state.fridgeLedgerReqSeq) return;
    state.fridgeLedgerLoading = false;
    renderFridgeStatsView();
    showToast(err.message);
  }
}

function renderFridgeView() {
  if (state.role !== "family") return;
  const items = state.fridge?.items || [];

  const countBadge = document.getElementById("fridge-count-badge");
  if (countBadge) countBadge.textContent = String(items.length);
  const mobileBadge = document.getElementById("mobile-fridge-badge");
  if (mobileBadge) {
    mobileBadge.textContent = String(items.length);
    mobileBadge.classList.toggle("hidden", items.length === 0);
  }

  document.querySelectorAll("[data-fridge-subtab]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.fridgeSubtab === state.fridgeSubtab);
    btn.setAttribute("aria-pressed", String(btn.dataset.fridgeSubtab === state.fridgeSubtab));
  });
  document
    .getElementById("fridge-stock-view")
    ?.classList.toggle("hidden", state.fridgeSubtab !== "stock");
  document
    .getElementById("fridge-stats-view")
    ?.classList.toggle("hidden", state.fridgeSubtab !== "stats");

  if (state.fridgeSubtab === "stats") {
    cabinPreview?.suggest("fridge", [], "stats");
    renderFridgeStatsView();
    if (state.fridgeLedgerDirty || !state.fridgeLedgerData) {
      loadFridgeLedger();
    }
    return;
  }

  const nowMs = Date.now();
  const zones = [
    { key: "chiller", label: "🧊 冷藏室" },
    { key: "freezer", label: "❄️ 冷冻室" },
    { key: "pantry", label: "🧺 常温储物" }
  ];

  const zoneSummaryEl = document.getElementById("fridge-zone-summary");
  if (zoneSummaryEl) {
    zoneSummaryEl.innerHTML = zones
      .map((z) => {
        const zItems = items.filter((i) => i.zone === z.key);
        const zUrgent = zItems.filter(
          (i) => computeFreshnessStatus(i, nowMs).level === "urgent"
        ).length;
        const zGrams = zItems.reduce(
          (sum, i) => sum + (Number.isFinite(i.grams) && i.grams > 0 ? i.grams : 0),
          0
        );
        const active = state.fridgeFilter === `zone:${z.key}`;
        return `
          <button type="button" class="zone-summary-card ${
            active ? "active" : ""
          }" data-frg-filter="zone:${z.key}">
            <div class="zone-summary-title">
              <span>${{ chiller: "冷藏", freezer: "冷冻", pantry: "常温" }[z.key]}</span>
              ${zUrgent > 0 ? `<span class="zone-urgent-pill">${zUrgent} 待查</span>` : ""}
            </div>
            <div class="zone-summary-meta">
              ${zItems.length} 份${zGrams > 0 ? ` · ${formatWeightGrams(zGrams)}` : ""}
            </div>
          </button>
        `;
      })
      .join("");
  }

  const filterEl = document.getElementById("fridge-filter-list");
  if (filterEl) {
    const urgentCount = items.filter(
      (i) => computeFreshnessStatus(i, nowMs).level === "urgent"
    ).length;
    const cookedCount = items.filter((i) => i.prepType === "cooked").length;
    const groupCounts = new Map();
    for (const item of items) {
      const gKey = FOOD_GROUPS[item.foodGroup] ? item.foodGroup : "other";
      groupCounts.set(gKey, (groupCounts.get(gKey) || 0) + 1);
    }
    const groupFilters = Object.entries(FOOD_GROUPS)
      .filter(([key]) => (groupCounts.get(key) || 0) > 0)
      .map(([key, meta]) => ({
        key: `grp:${key}`,
        icon: foodIcon("", key) || meta.emoji,
        label: `${meta.label} (${groupCounts.get(key)})`
      }));

    const filters = [
      { key: "all", label: `全部 (${items.length})` },
      { key: "urgent", label: `待检查 (${urgentCount})` },
      { key: "cooked", label: `🍱 熟食/卤味 (${cookedCount})` },
      ...groupFilters
    ];
    filterEl.innerHTML = filters
      .map(
        (f) =>
          `<button type="button" class="tag-chip ${
            state.fridgeFilter === f.key ? "active" : ""
          }" data-frg-filter="${escapeHtml(f.key)}">${f.icon || ""}${escapeHtml(f.label)}</button>`
      )
      .join("");
  }

  const filtered = getFilteredFridgeItems();
  cabinPreview?.suggest("fridge", filtered, state.fridgeFilter);
  const countLabel = document.getElementById("fridge-count-label");
  if (countLabel) {
    countLabel.textContent = filtered.length === items.length ? `在库 ${items.length} 份` : `${filtered.length} / ${items.length} 份`;
  }
  const hasFilters = Boolean(state.fridgeSearch.trim()) || state.fridgeFilter !== "all";
  document
    .getElementById("fridge-clear-filters-btn")
    ?.classList.toggle("hidden", !hasFilters);

  const groupZoneBtn = document.getElementById("fridge-group-zone-btn");
  if (groupZoneBtn) {
    groupZoneBtn.classList.toggle("active", state.fridgeGroupByZone);
    groupZoneBtn.setAttribute("aria-pressed", String(state.fridgeGroupByZone));
  }
  const viewModeBtn = document.getElementById("fridge-view-mode-btn");
  if (viewModeBtn) {
    viewModeBtn.classList.toggle("active", state.fridgeViewMode === "compact");
    viewModeBtn.textContent = state.fridgeViewMode === "compact" ? "紧凑" : "卡片";
    viewModeBtn.setAttribute("aria-pressed", String(state.fridgeViewMode === "compact"));
  }

  const listEl = document.getElementById("fridge-list-container");
  if (!listEl) return;

  if (items.length === 0) {
    listEl.className = "fridge-grid";
    listEl.innerHTML = `
      <div class="empty-state-card">
        <img class="empty-seal" src="/icons/cabin/fridge.webp" alt="" />
        <h3>冰箱还是空空的呀</h3>
        <p class="muted-text">把刚买的食材记下来，到时间阿咩豹会提醒你检查。</p>
        <div class="empty-state-actions">
          <button type="button" class="btn btn-warm" id="empty-add-fridge-btn">+ 放入第一样食材</button>
        </div>
      </div>
    `;
    return;
  }

  if (filtered.length === 0) {
    listEl.className = "fridge-grid";
    listEl.innerHTML = `
      <div class="empty-state-card">
        <img class="empty-seal" src="/icons/cabin/fridge.webp" alt="" />
        <h3>没有找到匹配的冰箱食材</h3>
        <p class="muted-text">换个关键词或重置筛选试试看～</p>
        <div class="empty-state-actions">
          <button type="button" class="btn btn-ice" id="empty-reset-fridge-btn">查看全部在库食材</button>
        </div>
      </div>
    `;
    return;
  }

  const zoneText = { chiller: "🧊 冷藏", freezer: "❄️ 冷冻", pantry: "🧺 常温" };
  const prepText = { raw: "生鲜", cooked: "熟食/卤味", ready: "开封即食" };

  const renderFridgeItemHtml = (item, { showZoneInMeta = true } = {}) => {
    const st = computeFreshnessStatus(item, nowMs);
    const grp = FOOD_GROUPS[item.foodGroup] || FOOD_GROUPS.other;
    const icon = foodIcon(item.name, item.foodGroup, item.iconId) || grp.emoji;
    const packs = [
      item.packGrams ? `<span class="mini-tag color-wheat">原装 ${escapeHtml(formatWeightGrams(item.packGrams))}</span>` : "",
      item.packCount > 1 ? `<span class="pack-count">× ${item.packCount} 包</span>` : ""
    ].join("");
    const eatText = item.packCount > 1 ? "吃一包" : "吃完";

    if (state.fridgeViewMode === "compact") {
      const compactWeight = formatWeightGrams(item.grams);
      const compactFresh =
        st.level === "fresh"
          ? (st.daysStored === 0 ? "今天入库" : `${st.daysStored}天`)
          : `${st.daysStored}天 · ${st.label}`;
      return `
        <article class="fridge-compact-row freshness-${st.level}">
          <div class="fridge-compact-main" data-frg-edit="${escapeHtml(item.id)}">
            <div class="fridge-compact-top">
              <span class="fridge-compact-name">${icon} ${escapeHtml(item.name)}</span>
              ${compactWeight ? `<span class="fridge-weight-pill">${escapeHtml(compactWeight)}</span>` : ""}
              ${packs}
              ${
                item.quantityNote
                  ? `<span class="mini-tag color-wheat">${escapeHtml(item.quantityNote)}</span>`
                  : ""
              }
              ${
                item.prepType === "cooked"
                  ? '<span class="mini-tag color-sky">🍱 熟食</span>'
                  : ""
              }
              <span class="freshness-pill ${st.level}">
                ${showZoneInMeta ? `${zoneText[item.zone] || ""} · ` : ""}${compactFresh}
              </span>
            </div>
            ${item.note ? `<div class="fridge-compact-note">💡 ${escapeHtml(item.note)}</div>` : ""}
          </div>
          <div class="fridge-compact-actions">
            <button type="button" class="btn btn-ice btn-xs" data-frg-eat-all="${escapeHtml(
              item.id
            )}">${lineIcon("icon-check")} ${eatText}</button>
            <button type="button" class="mini-pill-btn" data-frg-consume="${escapeHtml(
              item.id
            )}">${lineIcon("icon-portion")} 吃一部分</button>
            <button type="button" class="icon-mini-btn" data-frg-find-recipe="${escapeHtml(
              item.name
            )}" title="找相关菜谱" aria-label="找相关菜谱">${lineIcon("nav-book")}</button>
            <button type="button" class="icon-mini-btn" data-frg-edit="${escapeHtml(
              item.id
            )}" title="编辑" aria-label="编辑">${lineIcon("icon-edit")}</button>
            <button type="button" class="icon-mini-btn danger" data-frg-discard-all="${escapeHtml(
              item.id
            )}" title="坏掉丢弃" aria-label="坏掉丢弃">${lineIcon("icon-bin")}</button>
          </div>
        </article>
      `;
    }

    const weightText = formatWeightGrams(item.grams, { withJin: true });
    return `
      <article class="fridge-card freshness-${st.level}">
        <div class="sourcing-card-top">
          <div class="sourcing-card-title-row">
            <h3 class="sourcing-card-title">${icon} ${escapeHtml(item.name)}</h3>
            <span class="freshness-pill ${st.level}">
              ${showZoneInMeta ? `${zoneText[item.zone] || ""} ` : ""}${st.daysStored}天 · ${st.label}
            </span>
          </div>
        </div>

        <div class="fridge-tags-row">
          <span class="mini-tag color-sky">${prepText[item.prepType] || "生鲜"}</span>
          <span class="mini-tag color-sage">${grp.label}</span>
          ${weightText ? `<span class="fridge-weight-pill">⚖️ ${escapeHtml(weightText)}</span>` : ""}
          ${packs}
          ${
            item.quantityNote
              ? `<span class="mini-tag color-wheat">${escapeHtml(item.quantityNote)}</span>`
              : ""
          }
        </div>

        ${item.note ? `<div class="sourcing-note-box">💡 ${escapeHtml(item.note)}</div>` : ""}

        <div class="sourcing-card-actions">
          <div class="sourcing-action-left">
            <button type="button" class="btn btn-ice btn-sm" data-frg-eat-all="${escapeHtml(
              item.id
            )}">${lineIcon("icon-check")} ${eatText}</button>
            <button type="button" class="mini-pill-btn" data-frg-consume="${escapeHtml(
              item.id
            )}">${lineIcon("icon-portion")} 吃一部分</button>
            <button type="button" class="mini-pill-btn" data-frg-find-recipe="${escapeHtml(
              item.name
            )}">${lineIcon("nav-book")} 找菜谱</button>
          </div>
          <div class="sourcing-action-right">
            <button type="button" class="mini-link-btn" data-frg-edit="${escapeHtml(
              item.id
            )}">${lineIcon("icon-edit")} 编辑</button>
            <button type="button" class="mini-link-btn danger" data-frg-discard-all="${escapeHtml(
              item.id
            )}">${lineIcon("icon-bin")} 丢弃</button>
          </div>
        </div>
      </article>
    `;
  };

  const shouldGroupByZone =
    state.fridgeGroupByZone && !state.fridgeFilter.startsWith("zone:");
  const itemsWrapClass =
    state.fridgeViewMode === "compact" ? "fridge-compact-grid" : "fridge-grid";

  if (shouldGroupByZone) {
    const forceExpandZones =
      Boolean(state.fridgeSearch.trim()) || state.fridgeFilter === "urgent";
    listEl.className = "fridge-zone-sections";
    listEl.innerHTML = zones
      .map((z) => {
        const zItems = filtered.filter((i) => i.zone === z.key);
        if (zItems.length === 0) return "";
        const zUrgent = zItems.filter(
          (i) => computeFreshnessStatus(i, nowMs).level === "urgent"
        ).length;
        const zGrams = zItems.reduce(
          (sum, i) => sum + (Number.isFinite(i.grams) && i.grams > 0 ? i.grams : 0),
          0
        );
        const isCollapsed = !forceExpandZones && state.collapsedFridgeZones.has(z.key);
        return `
          <section class="fridge-zone-section">
            <button
              type="button"
              class="fridge-zone-section-header"
              data-toggle-zone-collapse="${z.key}"
              aria-expanded="${!isCollapsed}"
            >
              <div class="fridge-zone-section-title">
                <span>${z.label}</span>
                <span class="mini-tag color-sky">${zItems.length} 份</span>
                ${
                  zGrams > 0
                    ? `<span class="fridge-weight-pill">${escapeHtml(
                        formatWeightGrams(zGrams)
                      )}</span>`
                    : ""
                }
                ${zUrgent > 0 ? `<span class="zone-urgent-pill">${zUrgent} 待查</span>` : ""}
              </div>
              <span class="fridge-zone-collapse-hint">${
                isCollapsed ? `▸ 展开（${zItems.length} 份）` : "▾ 收起"
              }</span>
            </button>
            ${
              isCollapsed
                ? ""
                : `<div class="${itemsWrapClass} fridge-zone-section-body">
                     ${groupPackages(zItems)
                       .map((item) => renderFridgeItemHtml(item, { showZoneInMeta: false }))
                       .join("")}
                   </div>`
            }
          </section>
        `;
      })
      .join("");
    return;
  }

  listEl.className = itemsWrapClass;
  listEl.innerHTML = groupPackages(filtered)
    .map((item) => renderFridgeItemHtml(item, { showZoneInMeta: true }))
    .join("");
}

function formatLedgerDateLabel(dateStr, todayStr, yesterdayStr) {
  if (!dateStr) return "未知日期";
  if (dateStr === todayStr) return `今天 · ${dateStr}`;
  if (dateStr === yesterdayStr) return `昨天 · ${dateStr}`;
  return dateStr;
}

function renderFridgeStatsView() {
  document.querySelectorAll("[data-stats-days]").forEach((btn) => {
    btn.classList.toggle("active", Number(btn.dataset.statsDays) === state.fridgeStatsDays);
  });
  document.querySelectorAll("[data-ledger-action]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.ledgerAction === state.fridgeLedgerAction);
  });

  const ledgerSearchEl = document.getElementById("fridge-ledger-search");
  if (ledgerSearchEl && document.activeElement !== ledgerSearchEl) {
    ledgerSearchEl.value = state.fridgeLedgerSearch;
  }

  const collapseBtn = document.getElementById("fridge-logs-collapse-btn");
  const ledgerBody = document.getElementById("fridge-ledger-body");
  if (collapseBtn && ledgerBody) {
    collapseBtn.textContent = state.fridgeLedgerCollapsed ? "▾ 展开流水" : "▴ 收起流水";
    ledgerBody.classList.toggle("hidden", state.fridgeLedgerCollapsed);
  }

  const data = state.fridgeLedgerData;
  const cardsEl = document.getElementById("fridge-stats-cards");
  const adviceEl = document.getElementById("fridge-stats-advice");
  const groupsEl = document.getElementById("fridge-stats-groups");
  const topEl = document.getElementById("fridge-stats-top");
  const logsCountEl = document.getElementById("fridge-logs-count-label");
  const logsEl = document.getElementById("fridge-logs-list");
  const pagEl = document.getElementById("fridge-logs-pagination");

  if (!data) {
    if (cardsEl) {
      cardsEl.innerHTML =
        '<div class="stats-kpi-card"><div class="stats-kpi-label">加载中</div><div class="stats-kpi-value">…</div></div>';
    }
    if (adviceEl) adviceEl.classList.add("hidden");
    if (groupsEl) groupsEl.innerHTML = '<p class="muted-text">正在读取年度饮食账本…</p>';
    if (topEl) topEl.innerHTML = '<p class="muted-text">正在统计常吃排行…</p>';
    if (logsEl) logsEl.innerHTML = '<p class="muted-text">正在翻看历史流水…</p>';
    pagEl?.classList.add("hidden");
    return;
  }

  const stats = data.stats;
  const logsPage = data.logsPage || {
    items: [],
    total: 0,
    windowTotal: 0,
    allTimeTotal: 0,
    offset: 0,
    limit: LEDGER_PAGE_SIZE,
    hasMore: false
  };

  if (cardsEl) {
    const totalWeightMain = stats.eatGrams > 0 ? formatWeightGrams(stats.eatGrams) : "0g";
    const totalWeightSub =
      stats.eatGrams >= 100
        ? `约 ${Number((stats.eatGrams / 500).toFixed(1))} 斤`
        : "记录重量即可累加";
    const wasteSub =
      stats.discardCount > 0
        ? stats.weightSaveRate !== stats.saveRate
          ? `按重量 ${stats.weightSaveRate}% · 丢弃 ${stats.discardCount} 次`
          : `丢弃 ${stats.discardCount} 次`
        : "近期零丢弃！太棒啦";
    cardsEl.innerHTML = `
      <div class="stats-kpi-card">
        <div class="stats-kpi-label">🍽️ 吃掉次数</div>
        <div class="stats-kpi-value">${stats.eatCount} 次</div>
        <div class="stats-kpi-sub">含部分与整份消耗</div>
      </div>
      <div class="stats-kpi-card">
        <div class="stats-kpi-label">⚖️ 累计炫掉重量</div>
        <div class="stats-kpi-value">${escapeHtml(totalWeightMain)}</div>
        <div class="stats-kpi-sub">${escapeHtml(totalWeightSub)}</div>
      </div>
      <div class="stats-kpi-card">
        <div class="stats-kpi-label">🌈 吃过食材种类</div>
        <div class="stats-kpi-value">${stats.uniqueIngredients} 种</div>
        <div class="stats-kpi-sub">同名及近义词已归并</div>
      </div>
      <div class="stats-kpi-card">
        <div class="stats-kpi-label">💚 不浪费率</div>
        <div class="stats-kpi-value">${stats.saveRate}%</div>
        <div class="stats-kpi-sub">${escapeHtml(wasteSub)}</div>
      </div>
    `;
  }

  if (adviceEl) {
    adviceEl.textContent = `🦭 阿咩豹饮食观察：${stats.ameibaoAdvice}`;
    adviceEl.classList.remove("hidden");
  }

  if (groupsEl) {
    if (stats.byGroup.length === 0) {
      groupsEl.innerHTML = '<p class="muted-text">当前时间范围内还没有食用记录～</p>';
    } else {
      const maxCount = Math.max(1, ...stats.byGroup.map((g) => g.count));
      groupsEl.innerHTML = stats.byGroup
        .map((g) => {
          const widthPct = Math.max(6, Math.round((g.count / maxCount) * 100));
          const wStr = g.grams > 0 ? ` · ${formatWeightGrams(g.grams)}` : "";
          const pctStr =
            stats.eatGrams > 0 && g.grams > 0
              ? `${g.sharePct}% · 重占 ${g.weightSharePct}%`
              : `${g.sharePct}%`;
          return `
            <div class="stats-bar-row">
              <div class="stats-bar-head">
                <span>${foodIcon("", g.group) || g.emoji} ${escapeHtml(g.label)}</span>
                <span>${g.count} 次${escapeHtml(wStr)} (${pctStr})</span>
              </div>
              <div class="stats-bar-track">
                <div class="stats-bar-fill" style="width:${widthPct}%;"></div>
              </div>
            </div>
          `;
        })
        .join("");
    }
  }

  if (topEl) {
    if (stats.topIngredients.length === 0) {
      topEl.innerHTML = '<p class="muted-text">吃掉冰箱食材后这里会自动排出常吃 TOP 榜～</p>';
    } else {
      topEl.innerHTML = stats.topIngredients
        .map((entry, idx) => {
          const meta = FOOD_GROUPS[entry.foodGroup] || FOOD_GROUPS.other;
          const wStr = entry.grams > 0 ? ` · ${formatWeightGrams(entry.grams)}` : "";
          return `
            <div class="stats-top-row">
              <span>
                <span class="stats-rank-badge">${idx + 1}</span>
                ${foodIcon(entry.name, entry.foodGroup) || meta.emoji} <strong>${escapeHtml(entry.name)}</strong>
              </span>
              <span class="muted-text" style="font-weight:700;color:var(--text-sub);">${entry.count} 次${escapeHtml(wStr)}</span>
            </div>
          `;
        })
        .join("");
    }
  }

  if (logsCountEl) {
    logsCountEl.textContent = `时段内 ${logsPage.windowTotal} 条 · 历史累计 ${logsPage.allTimeTotal} 条`;
  }

  if (logsEl) {
    const visibleLogs = logsPage.items || [];
    if (visibleLogs.length === 0) {
      logsEl.innerHTML = state.fridgeLedgerSearch.trim() || state.fridgeLedgerAction !== "all"
        ? '<p class="muted-text">当前筛选条件下没有找到匹配的流水记录～</p>'
        : '<p class="muted-text">当前时间范围内还没有出库记录哦，平时吃完或清理食材都会按年保存在账本中。</p>';
      pagEl?.classList.add("hidden");
    } else {
      const zoneShort = { chiller: "冷藏", freezer: "冷冻", pantry: "常温" };
      const todayStr = toLocalDateStr(new Date());
      const yesterdayStr = toLocalDateStr(new Date(Date.now() - 86_400_000));
      const dateGroups = [];
      for (const log of visibleLogs) {
        const dStr = toLocalDateStr(log.actedAt) || (log.actedAt ? log.actedAt.slice(0, 10) : "");
        const lastGrp = dateGroups[dateGroups.length - 1];
        if (!lastGrp || lastGrp.dateStr !== dStr) {
          dateGroups.push({ dateStr: dStr, logs: [log] });
        } else {
          lastGrp.logs.push(log);
        }
      }

      logsEl.innerHTML = dateGroups
        .map(
          (dg) => `
            <div class="fridge-log-date-group">
              <div class="fridge-log-date-header">
                <span>📅 ${escapeHtml(formatLedgerDateLabel(dg.dateStr, todayStr, yesterdayStr))}</span>
                <span class="muted-text">${dg.logs.length} 条</span>
              </div>
              ${dg.logs
                .map((log) => {
                  const grp = FOOD_GROUPS[log.foodGroup] || FOOD_GROUPS.other;
                  const wText =
                    log.grams > 0 ? formatWeightGrams(log.grams) : log.quantityNote || "";
                  const isDiscard = log.action === "discard";
                  return `
                    <div class="fridge-log-row">
                      <div class="fridge-log-main">
                        <div class="fridge-log-title">
                          <span class="mini-tag ${isDiscard ? "color-coral" : "color-sage"}">${
                            isDiscard ? "🗑️ 丢弃" : "😋 吃掉"
                          }</span>
                          <span>${foodIcon(log.name, log.foodGroup, log.iconId) || grp.emoji} ${escapeHtml(log.name)}</span>
                          ${wText ? `<span class="fridge-weight-pill">${escapeHtml(wText)}</span>` : ""}
                          ${
                            log.recipeTitle
                              ? `<span class="mini-tag color-gold">🍳 ${escapeHtml(log.recipeTitle)}</span>`
                              : ""
                          }
                        </div>
                        <div class="muted-text">
                          原存${zoneShort[log.zone] || "冰箱"}
                        </div>
                      </div>
                      <div class="fridge-log-actions">
                        <button type="button" class="mini-pill-btn" data-frg-undo-log="${escapeHtml(
                          log.id
                        )}">↩️ 撤销回冰箱</button>
                        <button type="button" class="mini-pill-btn" data-frg-rebuy="${escapeHtml(
                          log.id
                        )}">🔄 再买一份</button>
                        <button type="button" class="mini-link-btn danger" data-frg-del-log="${escapeHtml(
                          log.id
                        )}" aria-label="删除流水">✕</button>
                      </div>
                    </div>
                  `;
                })
                .join("")}
            </div>
          `
        )
        .join("");

      if (pagEl) {
        if (logsPage.total <= LEDGER_PAGE_SIZE) {
          pagEl.classList.add("hidden");
          pagEl.innerHTML = "";
        } else {
          const totalPages = Math.max(1, Math.ceil(logsPage.total / LEDGER_PAGE_SIZE));
          const curPage = Math.min(state.fridgeLedgerPage, totalPages - 1);
          pagEl.classList.remove("hidden");
          pagEl.innerHTML = `
            <button type="button" class="mini-pill-btn" data-ledger-page="prev" ${
              curPage <= 0 ? "disabled" : ""
            }>← 上一页</button>
            <span class="muted-text" style="font-weight:700;">第 ${curPage + 1} / ${totalPages} 页（共 ${
              logsPage.total
            } 条）</span>
            <button type="button" class="mini-pill-btn" data-ledger-page="next" ${
              !logsPage.hasMore ? "disabled" : ""
            }>下一页 →</button>
          `;
        }
      }
    }
  }
}

function updateSummaryBadges() {
  cabinPreview?.update(state.role, state.wishlist.items, state.fridge.items);
  const srcCount = (state.sourcing?.items || []).length;
  const srcBadge = document.getElementById("sourcing-count-badge");
  if (srcBadge) srcBadge.textContent = String(srcCount);
  const mobileSrcBadge = document.getElementById("mobile-sourcing-badge");
  if (mobileSrcBadge) {
    mobileSrcBadge.textContent = String(srcCount);
    mobileSrcBadge.classList.toggle("hidden", srcCount === 0);
  }

  if (state.role === "family") {
    const wishItems = state.wishlist?.items || [];
    const feedBadgeText = document.getElementById("feed-badge-text");
    if (feedBadgeText) {
      feedBadgeText.textContent = `已投喂 ${state.wishlist.feedCount || 0} 次`;
    }
    const wishPill = document.getElementById("wishlist-count-pill");
    if (wishPill) wishPill.textContent = `${wishItems.length} 道`;
    const mobileWishBadge = document.getElementById("mobile-wishlist-badge");
    if (mobileWishBadge) {
      const count = wishItems.length + state.wishlist.customItems.filter((item) => !item.checked).length;
      mobileWishBadge.textContent = String(count);
      mobileWishBadge.classList.toggle("hidden", count === 0);
    }

    const frgCount = (state.fridge?.items || []).length;
    const frgBadge = document.getElementById("fridge-count-badge");
    if (frgBadge) frgBadge.textContent = String(frgCount);
    const mobileFrgBadge = document.getElementById("mobile-fridge-badge");
    if (mobileFrgBadge) {
      mobileFrgBadge.textContent = String(frgCount);
      mobileFrgBadge.classList.toggle("hidden", frgCount === 0);
    }
  }
}

function isViewVisible(view) {
  const isDesktop = window.matchMedia("(min-width: 1020px)").matches;
  if (isDesktop) {
    if (view === "recipes") return state.desktopTab === "recipes";
    if (view === "wishlist") return state.role === "family" && state.desktopTab === "recipes";
    if (view === "sourcing") return state.desktopTab === "sourcing";
    if (view === "fridge") return state.role === "family" && state.desktopTab === "fridge";
    return false;
  }
  if (view === "recipes") return state.mobileTab === "catalog";
  if (view === "wishlist") return state.role === "family" && state.mobileTab === "wishlist";
  if (view === "sourcing") return state.mobileTab === "sourcing";
  if (view === "fridge") return state.role === "family" && state.mobileTab === "fridge";
  return false;
}

function renderCatalog() {
  renderFilterChips();
  renderRecipeGrid();
  state.dirtyViews.delete("recipes");
}

function flushDirtyVisibleViews() {
  if (isViewVisible("recipes") && state.dirtyViews.has("recipes")) {
    renderCatalog();
  }
  if (isViewVisible("wishlist") && state.dirtyViews.has("wishlist")) {
    renderWishlistPane();
    state.dirtyViews.delete("wishlist");
  }
  if (isViewVisible("sourcing") && state.dirtyViews.has("sourcing")) {
    renderSourcingView();
    state.dirtyViews.delete("sourcing");
  }
  if (isViewVisible("fridge") && state.dirtyViews.has("fridge")) {
    renderFridgeView();
    state.dirtyViews.delete("fridge");
  }
}

function renderAll() {
  updateSummaryBadges();
  updateDefaultSpeech();
  state.dirtyViews.add("recipes");
  state.dirtyViews.add("wishlist");
  state.dirtyViews.add("sourcing");
  state.dirtyViews.add("fridge");
  flushDirtyVisibleViews();
}

async function openRecipeDetail(recipeId, { skipHistory = false } = {}) {
  const isSameRecipe = state.currentDetailId === recipeId;
  state.currentDetailId = recipeId;
  if (!isSameRecipe) {
    state.detailScale = 1;
  }
  const container = document.getElementById("recipe-detail-content");
  container.innerHTML = `<div style="text-align:center;padding:30px;">${getAmeibaoSvg({
    mood: "cooking",
    size: 96
  })}<p class="muted-text">阿咩豹正在翻开菜谱…</p></div>`;
  openModal("recipe-detail-modal", { skipHistory });

  try {
    const recipe = await loadRecipe(recipeId);
    if (state.currentDetailId !== recipeId || !recipe) return;
    renderRecipeDetailContent(recipe);
  } catch (err) {
    if (state.currentDetailId !== recipeId) return;
    const message = err.status || android ? err.message : "离线时只能查看已缓存的菜谱，请联网后再试";
    container.innerHTML = `<p class="form-error">${escapeHtml(message)}</p>`;
  }
}

function renderRecipeDetailContent(recipe) {
  if (!recipe) return;
  const container = document.getElementById("recipe-detail-content");
  const isFamily = state.role === "family";
  const inWish = (state.wishlist.items || []).some((i) => i.recipeId === recipe.id);
  const sourcingItems = state.sourcing?.items || [];
  const doneSet = getDoneSteps(recipe.id);
  const scale = state.detailScale || 1;

  const heroHtml = recipe.imagePath
    ? `<div class="detail-hero"><img src="${escapeHtml(
        buildImageUrl(recipe.imagePath)
      )}" alt="${escapeHtml(recipe.title)}" /></div>`
    : "";

  const tagsHtml = (recipe.tags || [])
    .map((t) => {
      const meta = getTagMeta(t);
      return `<span class="mini-tag color-${escapeHtml(meta.color || "sky")}">${tagIcon(meta)} ${escapeHtml(t)}</span>`;
    })
    .join("");

  const emptyIngMsg = isFamily
    ? "还没填哦，开启主厨模式随时补充～"
    : "暂未记录详细材料";

  const renderIngList = (items, preferredCategory) => {
    if (!items || items.length === 0) {
      return `<p class="muted-text">${emptyIngMsg}</p>`;
    }
    const fridgeItems = isFamily ? state.fridge?.items || [] : [];
    const zoneShort = { freezer: "冷冻", chiller: "冷藏", pantry: "常温" };
    return `<div class="ing-pill-list">${items
      .map((ing) => {
        const match = findSourcingForIngredient(ing.name, sourcingItems, {
          preferredCategory
        });
        const channelBadge =
          match && match.channel
            ? `<button type="button" class="ing-source-pill" data-jump-sourcing="${escapeHtml(
                match.id
              )}" title="查看买菜渠道心得">🛒 ${escapeHtml(match.channel)}</button>`
            : "";
        const frgList = isFamily ? findFridgeMatchesForIngredient(ing.name, fridgeItems) : [];
        const frgTop = frgList[0] || null;
        const fridgeBadge = frgTop
          ? `<span class="mini-tag color-sage">🧊 ${
              frgTop.grams ? formatWeightGrams(frgTop.grams) : zoneShort[frgTop.zone] || "有库存"
            }</span>`
          : "";
        const scaledAmt = scaleIngredientAmount(ing.amount, scale);
        return `
          <div class="ing-row-item">
            <button type="button" class="ing-search-link" data-search-ing="${escapeHtml(
              ing.name
            )}" title="搜搜还有哪些菜用到它">${foodIcon(ing.name, preferredCategory, frgTop?.iconId || match?.iconId)}${escapeHtml(ing.name)}</button>
            <div class="detail-ing-right">
              ${fridgeBadge}
              ${channelBadge}
              <span class="ing-amount-tag">${escapeHtml(scaledAmt)}</span>
            </div>
          </div>
        `;
      })
      .join("")}</div>`;
  };

  const stepsHtml =
    recipe.steps && recipe.steps.length > 0
      ? `<ol class="steps-list">${recipe.steps
          .map((step, idx) => {
            const timers = extractStepTimers(step);
            const timersHtml =
              timers.length > 0
                ? `<div class="step-timers-row">${timers
                    .map(
                      (t) =>
                        `<button type="button" class="step-timer-btn" data-start-timer="${t.seconds}" data-timer-label="${escapeHtml(
                          t.label
                        )}">⏱️ ${escapeHtml(t.label)}</button>`
                    )
                    .join("")}</div>`
                : "";
            return `
              <li class="step-item ${doneSet.has(idx) ? "done" : ""}" data-toggle-step="${idx}">
                <span class="step-num">${idx + 1}</span>
                <div class="step-body-wrap">
                  <span>${escapeHtml(step)}</span>
                  ${timersHtml}
                </div>
              </li>
            `;
          })
          .join("")}</ol>`
      : `<p class="muted-text">${
          isFamily ? "还没记录具体做法步骤。" : "暂未记录具体做法步骤。"
        }</p>`;

  const wakeLockSupported = android || "wakeLock" in navigator;
  const scaleFactors = [0.5, 1, 1.5, 2];

  container.innerHTML = `
    ${heroHtml}
    ${!recipe.imagePath ? `<div class="detail-cover">${recipeThumbnail(recipe)}</div>` : ""}
    <h2 id="detail-modal-title" class="detail-title">${escapeHtml(recipe.title)}</h2>
    <div class="recipe-card-tags" style="margin-bottom:8px;">
      ${tagsHtml}
      ${recipe.status === "draft" ? '<span class="mini-tag color-gold">📝 待补全</span>' : ""}
      ${
        recipe.cookCount > 0
          ? `<span class="mini-tag color-sage">🍳 做过 ${recipe.cookCount} 次</span>`
          : ""
      }
    </div>

    <div class="detail-actions-bar">
      ${
        isFamily
          ? `
            <button type="button" class="btn ${inWish ? "btn-danger-soft" : "btn-primary"}" data-detail-wish="${escapeHtml(
              recipe.id
            )}">
              ${inWish ? "♥ 已在想吃清单（点击移出）" : "💛 加入想吃清单"}
            </button>
          `
          : ""
      }
      ${
        wakeLockSupported
          ? `<button type="button" id="detail-wakelock-btn" class="btn btn-ghost btn-sm wakelock-btn ${
              wakeLockCtrl.state.active ? "active" : ""
            }">${wakeLockCtrl.state.active ? "🔆 屏幕常亮中" : "💡 做菜常亮"}</button>`
          : ""
      }
      <button type="button" class="btn btn-ghost btn-sm" data-detail-share="${escapeHtml(
        recipe.id
      )}">🔗 分享菜谱</button>
      ${
        isFamily && state.chefMode
          ? `
            <button type="button" class="btn btn-ice" data-detail-edit="${escapeHtml(
              recipe.id
            )}">✏️ 编辑菜谱</button>
            <button type="button" class="btn btn-danger-soft" data-detail-delete="${escapeHtml(
              recipe.id
            )}">🗑️ 删除</button>
          `
          : ""
      }
    </div>

    <div class="detail-scale-bar">
      <span class="muted-text" style="font-weight:700;">⚖️ 份量倍率换算</span>
      <div class="detail-scale-pills">
        ${scaleFactors
          .map(
            (f) =>
              `<button type="button" class="mini-pill-btn ${
                scale === f ? "active" : ""
              }" data-detail-scale="${f}">${f}x</button>`
          )
          .join("")}
      </div>
    </div>

    <div class="detail-ingredients-grid">
      <div class="detail-box">
        <h3>🥩 主料</h3>
        ${renderIngList(recipe.mainIngredients, "main")}
      </div>
      <div class="detail-box seasoning-box">
        <h3>🧂 调料与香料</h3>
        ${renderIngList(recipe.seasonings, "seasoning")}
      </div>
    </div>

    <div class="field-group">
      <div class="field-label-row">
        <span class="field-label">👩‍🍳 做法步骤</span>
        <div style="display:flex;align-items:center;gap:8px;">
          ${
            doneSet.size > 0
              ? `<button type="button" class="mini-link-btn" data-reset-steps="${escapeHtml(
                  recipe.id
                )}">重置步骤</button>`
              : ""
          }
          <span class="muted-text">点击每步可划掉标记，点时间可计时</span>
        </div>
      </div>
      ${stepsHtml}
    </div>

    ${
      recipe.tips
        ? `<div class="tips-callout"><strong>💡 主厨小贴士：</strong>${escapeHtml(
            recipe.tips
          )}</div>`
        : ""
    }
  `;
  cabinPreview?.recipe(container, getStockGuide().dishes.get(recipe.id), recipe.steps?.length || 0, scale);
}

function resetEditorState(recipe = null) {
  state.editor = {
    id: recipe?.id || null,
    expectedUpdatedAt: recipe?.updatedAt,
    dirty: false,
    tags: new Set(recipe?.tags || []),
    coverId: isCoverId(recipe?.coverId) ? recipe.coverId : null,
    imageBase64: null,
    imageExt: "jpg",
    existingImagePath: recipe?.imagePath || null,
    removeImage: false,
    mainIngredients:
      recipe?.mainIngredients?.length > 0
        ? recipe.mainIngredients.map((i) => ({ ...i }))
        : [{ name: "", amount: "" }],
    seasonings:
      recipe?.seasonings?.length > 0
        ? recipe.seasonings.map((i) => ({ ...i }))
        : [{ name: "", amount: "" }],
    steps: recipe?.steps?.length > 0 ? [...recipe.steps] : [""]
  };

  document.getElementById("editor-modal-title").textContent = recipe
    ? `✏️ 编辑：${recipe.title}`
    : "🍳 记一道拿手菜";
  document.getElementById("editor-title").value = recipe?.title || "";
  document.getElementById("editor-draft-checkbox").checked = recipe?.status === "draft";
  document.getElementById("editor-tips").value = recipe?.tips || "";
  document.getElementById("recipe-photo-input").value = "";
  document.getElementById("photo-size-info").textContent = "";
  document.getElementById("batch-main-box").classList.add("hidden");
  document.getElementById("batch-seasoning-box").classList.add("hidden");
  document.getElementById("batch-steps-box").classList.add("hidden");
  document.getElementById("smart-recipe-paste-box")?.classList.add("hidden");
  const smartPasteTextarea = document.getElementById("smart-recipe-paste-textarea");
  if (smartPasteTextarea) smartPasteTextarea.value = "";
  const smartToggleBtn = document.getElementById("toggle-smart-recipe-paste");
  if (smartToggleBtn) smartToggleBtn.textContent = "展开粘贴";

  renderEditorPhotoPreview();
  renderEditorTagsPicker();
  renderEditorIngredients("main");
  renderEditorIngredients("seasoning");
  renderEditorSteps();
}

async function openEditorForRecipe(recipeId = null) {
  if (state.role !== "family") return;
  if (!recipeId) {
    resetEditorState(null);
    openModal("recipe-editor-modal");
    return;
  }
  try {
    const recipe = await loadRecipe(recipeId);
    if (!recipe) return;
    resetEditorState(recipe);
    openModal("recipe-editor-modal");
  } catch (err) {
    showToast(err.message);
  }
}

function setCoverPickerOpen(open) {
  const toggle = document.getElementById("choose-cover-btn");
  const options = document.getElementById("cover-options");
  toggle.setAttribute("aria-expanded", String(open));
  toggle.textContent = open ? "收起插画" : "挑选插画";
  options.classList.toggle("hidden", !open);
  if (!open) return;
  if (!options.childElementCount) {
    options.innerHTML = Object.entries(COVER_LABELS).map(([id, label]) =>
      `<button type="button" data-cover-id="${id}">
         <img loading="lazy" alt="" src="/icons/cabin/dish-${id}.webp" />${label}
       </button>`
    ).join("");
  }
  updateCoverPreview();
  const selected = options.querySelector('[aria-pressed="true"]');
  options.scrollTop = selected && selected.dataset.coverId !== "kitchen"
    ? selected.offsetTop - (options.clientHeight - selected.offsetHeight) / 2
    : 0;
}

function updateCoverPreview() {
  const { coverId, mainIngredients, tags, imageBase64, existingImagePath, removeImage } = state.editor;
  if (imageBase64 || (existingImagePath && !removeImage)) return;
  const id = recipeCover({
    title: document.getElementById("editor-title").value,
    coverId, mainIngredients, tags: Array.from(tags)
  });
  const area = document.getElementById("photo-preview-area");
  const label = `${coverId ? "手选插画" : "自动配图"} · ${COVER_LABELS[id]}`;
  if (area.dataset.preview !== label) {
    area.dataset.preview = label;
    area.innerHTML = `<img src="/icons/cabin/dish-${id}.webp" alt="" />
      <span><strong>${label}</strong><small>点这里、拖入或粘贴成品照</small></span>`;
  }
  document.getElementById("auto-cover-btn").classList.toggle("hidden", !coverId);
  const options = document.getElementById("cover-options");
  if (!options.classList.contains("hidden")) {
    for (const button of options.children) {
      button.setAttribute("aria-pressed", String(button.dataset.coverId === id));
    }
  }
}

function renderEditorPhotoPreview(dataUrl = null) {
  const area = document.getElementById("photo-preview-area");
  const src =
    dataUrl || (state.editor.imageBase64 && `data:image/${state.editor.imageExt};base64,${state.editor.imageBase64}`) ||
    (!state.editor.removeImage && state.editor.existingImagePath
      ? buildImageUrl(state.editor.existingImagePath)
      : "");

  setCoverPickerOpen(false);
  document.getElementById("choose-cover-btn").classList.toggle("hidden", !!src);
  document.getElementById("remove-photo-btn").classList.toggle("hidden", !src);
  area.classList.toggle("illustrated", !src);
  if (src) {
    delete area.dataset.preview;
    document.getElementById("auto-cover-btn").classList.add("hidden");
    area.innerHTML = `<img src="${escapeHtml(src)}" alt="成品图预览" />`;
  } else {
    updateCoverPreview();
  }
}

function renderEditorTagsPicker() {
  updateCoverPreview();
  const container = document.getElementById("editor-tags-picker");
  const knownNames = new Set((state.index.tags || []).map((t) => t.name));
  const allTags = [...(state.index.tags || [])];
  for (const selected of state.editor.tags) {
    if (!knownNames.has(selected)) {
      allTags.push({ name: selected, emoji: "🏷️", color: "sky" });
    }
  }
  container.innerHTML = allTags
    .map((t) => {
      const active = state.editor.tags.has(t.name);
      return `<button type="button" class="tag-chip ${active ? "active" : ""}" data-editor-tag="${escapeHtml(
        t.name
      )}">${tagIcon(t)} ${escapeHtml(t.name)}</button>`;
    })
    .join("");
}

function renderEditorIngredients(kind) {
  if (kind === "main") updateCoverPreview();
  const list =
    kind === "main" ? state.editor.mainIngredients : state.editor.seasonings;
  const el = document.getElementById(
    kind === "main" ? "editor-main-list" : "editor-seasoning-list"
  );
  el.innerHTML = list
    .map(
      (item, idx) => `
        <div class="ing-input-row">
          <input
            type="text"
            value="${escapeHtml(item.name)}"
            placeholder="${kind === "main" ? "主料名称（如 牛腱子）" : "调料名称（如 生抽）"}"
            data-ing-kind="${kind}"
            data-ing-idx="${idx}"
            data-ing-field="name"
          />
          <input
            type="text"
            value="${escapeHtml(item.amount)}"
            placeholder="用量（如 500g）"
            data-ing-kind="${kind}"
            data-ing-idx="${idx}"
            data-ing-field="amount"
          />
          <div class="row-actions-group">
            <button type="button" class="row-move-btn" data-move-ing-up="${kind}" data-idx="${idx}" aria-label="上移" ${
              idx === 0 ? "disabled" : ""
            }>↑</button>
            <button type="button" class="row-move-btn" data-move-ing-down="${kind}" data-idx="${idx}" aria-label="下移" ${
              idx === list.length - 1 ? "disabled" : ""
            }>↓</button>
            <button type="button" class="row-remove-btn" data-remove-ing="${kind}" data-idx="${idx}" aria-label="删除行">✕</button>
          </div>
        </div>
      `
    )
    .join("");
}

function renderEditorSteps() {
  const el = document.getElementById("editor-steps-list");
  el.innerHTML = state.editor.steps
    .map(
      (step, idx) => `
        <div class="step-input-row">
          <span class="step-num">${idx + 1}</span>
          <textarea
            rows="2"
            placeholder="写下第 ${idx + 1} 步做法…"
            data-step-idx="${idx}"
          >${escapeHtml(step)}</textarea>
          <div class="row-actions-group">
            <button type="button" class="row-move-btn" data-move-step-up="${idx}" aria-label="上移步骤" ${
              idx === 0 ? "disabled" : ""
            }>↑</button>
            <button type="button" class="row-move-btn" data-move-step-down="${idx}" aria-label="下移步骤" ${
              idx === state.editor.steps.length - 1 ? "disabled" : ""
            }>↓</button>
            <button type="button" class="row-remove-btn" data-remove-step="${idx}" aria-label="删除步骤">✕</button>
          </div>
        </div>
      `
    )
    .join("");
}

async function saveEditorRecipe(continueNext = false) {
  const title = document.getElementById("editor-title").value.trim();
  if (!title) {
    showToast("请先填上菜名哦～");
    document.getElementById("editor-title").focus();
    return;
  }
  const isDraft = document.getElementById("editor-draft-checkbox").checked;
  const tips = document.getElementById("editor-tips").value.trim();
  const mainIngredients = state.editor.mainIngredients.filter((i) => i.name.trim());
  const seasonings = state.editor.seasonings.filter((i) => i.name.trim());
  const steps = state.editor.steps.map((s) => s.trim()).filter(Boolean);
  const hasContent =
    mainIngredients.length > 0 || seasonings.length > 0 || steps.length > 0;

  const payload = {
    title,
    tags: Array.from(state.editor.tags),
    coverId: state.editor.coverId,
    mainIngredients,
    seasonings,
    steps,
    tips,
    status: isDraft ? "draft" : hasContent ? "complete" : "draft",
    expectedUpdatedAt: state.editor.expectedUpdatedAt,
    imageBase64: state.editor.imageBase64,
    imageExt: state.editor.imageExt,
    removeImage: state.editor.removeImage
  };

  const saveBtn = document.getElementById("save-recipe-btn");
  const nextBtn = document.getElementById("save-and-next-btn");
  saveBtn.disabled = true;
  nextBtn.disabled = true;
  saveBtn.textContent = "阿咩豹保存中…";

  try {
    const res = state.editor.id
      ? await api.updateRecipe(state.editor.id, payload)
      : await api.createRecipe(payload);
    if (res.recipe) state.recipeCache.set(res.recipe.id, res.recipe);
    if (res.index) state.index = res.index;
    if (res.wishlist) state.wishlist = res.wishlist;
    state.editor.dirty = false;
    persistLocalSnapshot();
    renderAll();

    if (continueNext) {
      resetEditorState(null);
      showToast(`已保存「${title}」，继续记下一道吧！`);
      document.getElementById("editor-title").focus();
    } else {
      closeModal("recipe-editor-modal");
      if (state.currentDetailId === res.recipe?.id) renderRecipeDetailContent(res.recipe);
      showToast(`已保存到私有小库：${title}`);
    }
  } catch (err) {
    if (err.status === 409) {
      state.recipeCache.delete(state.editor.id);
      if (window.confirm(`${err.message}\n要将当前内容另存为新菜吗？取消可继续编辑。`)) {
        state.editor.id = null;
        document.getElementById("editor-title").value = `${title}（副本）`;
        document.getElementById("editor-modal-title").textContent = "另存为新菜";
        state.editor.existingImagePath = null;
        renderEditorPhotoPreview();
        showToast("请确认菜名和照片后保存，新菜不会覆盖原菜谱");
      }
      return;
    }
    showToast(err.message);
  } finally {
    saveBtn.disabled = false;
    nextBtn.disabled = false;
    saveBtn.textContent = "保存菜谱";
  }
}

function foodPickerState(kind) {
  return kind === "fridge" ? state.fridgeEditor : state.sourcingEditor;
}

function renderFoodPicker(kind, open, selectedGroup) {
  const editor = foodPickerState(kind);
  const name = document.getElementById(`${kind}-name`).value;
  const group = kind === "fridge" ? editor.foodGroup : editor.category;
  const key = foodIconKey(name, group, editor.iconId);
  const toggle = document.getElementById(`${kind}-icon-toggle`);
  const picker = document.getElementById(`${kind}-icons`);
  const expanded = open ?? !picker.classList.contains("hidden");
  toggle.setAttribute("aria-expanded", String(expanded));
  const icon = foodIcon(name, group, editor.iconId);
  toggle.innerHTML = `${icon}${expanded ? "收起图标" : editor.iconId ? "更换图标" : "挑选图标"}`;
  picker.classList.toggle("hidden", !expanded);
  if (!expanded) return;

  const active = selectedGroup || foodIconGroup(key) || "garden";
  picker.innerHTML = `
    <div class="food-picker-tabs">
      ${Object.entries(FOOD_ICON_GROUPS).map(([id, group]) =>
        `<button type="button" data-icon-group="${id}" aria-pressed="${id === active}">${group.title}</button>`
      ).join("")}
    </div>
    <div class="food-picker-grid">
      ${FOOD_ICON_GROUPS[active].keys.map(id =>
        `<button type="button" data-icon-id="${id}" aria-pressed="${id === key}">${foodIcon("", "", id)}${foodIconLabel(id)}</button>`
      ).join("")}
    </div>
    <div class="food-picker-foot">
      <span>${editor.iconId ? "已手选" : "自动匹配"}${key ? " · " + foodIconLabel(key) : ""}</span>
      <button type="button" class="mini-link-btn" data-icon-id="" ${editor.iconId ? "" : "disabled"}>恢复自动</button>
    </div>`;
}

function bindFoodPicker(kind) {
  const toggle = document.getElementById(`${kind}-icon-toggle`);
  const picker = document.getElementById(`${kind}-icons`);
  toggle.addEventListener("click", () => renderFoodPicker(kind, picker.classList.contains("hidden")));
  picker.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    const { iconGroup, iconId } = button.dataset;
    if (Object.prototype.hasOwnProperty.call(FOOD_ICON_GROUPS, iconGroup)) {
      renderFoodPicker(kind, true, iconGroup);
      picker.querySelector('[data-icon-group][aria-pressed="true"]').focus({ preventScroll: true });
    } else if (iconId === "" || isFoodIconId(iconId)) {
      const editor = foodPickerState(kind);
      editor.iconId = iconId || null;
      editor.dirty = true;
      renderFoodPicker(kind, false);
      toggle.focus({ preventScroll: true });
    }
  });
}

function renderSourcingPickerStates(iconPickerOpen) {
  renderFoodPicker("sourcing", iconPickerOpen);
  document.querySelectorAll("[data-src-cat]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.srcCat === state.sourcingEditor.category);
  });
  document.querySelectorAll("[data-src-rating]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.srcRating === state.sourcingEditor.rating);
  });
}

function renderSourcingTagsPicker() {
  const container = document.getElementById("sourcing-tags-picker");
  if (!container) return;
  const tagSet = new Set(PRESET_SOURCING_TAGS);
  for (const item of state.sourcing?.items || []) {
    for (const t of item.tags || []) {
      if (t) tagSet.add(t);
    }
  }
  for (const t of state.sourcingEditor.tags || []) {
    if (t) tagSet.add(t);
  }
  container.innerHTML = Array.from(tagSet)
    .map((t) => {
      const active = state.sourcingEditor.tags.has(t);
      return `<button type="button" class="tag-chip ${active ? "active" : ""}" data-sourcing-tag="${escapeHtml(
        t
      )}">🏷️ ${escapeHtml(t)}</button>`;
    })
    .join("");
}

function openSourcingEditor(item = null) {
  if (state.role !== "family") return;
  state.sourcingEditor = {
    id: item?.id || null,
    dirty: false,
    iconId: item?.iconId || null,
    category: item?.category || "main",
    rating: item?.rating || "must",
    tags: new Set(item?.tags || [])
  };

  document.getElementById("sourcing-editor-title").textContent = item
    ? `✏️ 编辑好物：${item.name}`
    : "🛒 记录买菜好物渠道";
  document.getElementById("sourcing-name").value = item?.name || "";
  document.getElementById("sourcing-channel").value = item?.channel || "";
  document.getElementById("sourcing-shop").value = item?.shopOrBrand || "";
  document.getElementById("sourcing-price").value = item?.priceNote || "";
  document.getElementById("sourcing-link").value = item?.linkOrCode || "";
  document.getElementById("sourcing-note").value = item?.note || "";
  const newTagInput = document.getElementById("sourcing-new-tag-input");
  if (newTagInput) newTagInput.value = "";
  renderSourcingPickerStates(false);
  renderSourcingTagsPicker();
  openModal("sourcing-editor-modal");
  setTimeout(() => {
    document.getElementById("sourcing-name")?.focus();
  }, 50);
}

async function saveSourcingForm() {
  const name = document.getElementById("sourcing-name").value.trim();
  if (!name) {
    showToast("请填上食材或调料名称哦～");
    document.getElementById("sourcing-name").focus();
    return;
  }

  const payload = {
    name,
    iconId: state.sourcingEditor.iconId,
    category: state.sourcingEditor.category,
    channel: document.getElementById("sourcing-channel").value.trim(),
    shopOrBrand: document.getElementById("sourcing-shop").value.trim(),
    priceNote: document.getElementById("sourcing-price").value.trim(),
    linkOrCode: document.getElementById("sourcing-link").value.trim(),
    rating: state.sourcingEditor.rating,
    tags: Array.from(state.sourcingEditor.tags),
    note: document.getElementById("sourcing-note").value.trim()
  };

  const btn = document.getElementById("save-sourcing-btn");
  btn.disabled = true;
  btn.textContent = "保存中…";

  try {
    const res = state.sourcingEditor.id
      ? await api.updateSourcing(state.sourcingEditor.id, payload)
      : await api.createSourcing(payload);
    if (res.sourcing) state.sourcing = res.sourcing;
    state.sourcingEditor.dirty = false;
    persistLocalSnapshot();
    renderAll();
    closeModal("sourcing-editor-modal");
    showToast(`已记录好物渠道：${name}`);
  } catch (err) {
    showToast(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = "保存好物渠道";
  }
}

function renderFridgeEditorPickers(iconPickerOpen) {
  renderFoodPicker("fridge", iconPickerOpen);
  document.querySelectorAll("[data-frg-zone]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.frgZone === state.fridgeEditor.zone);
  });
  document.querySelectorAll("[data-frg-prep]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.frgPrep === state.fridgeEditor.prepType);
  });
  const groupPicker = document.getElementById("fridge-group-picker");
  if (groupPicker) {
    groupPicker.innerHTML = Object.entries(FOOD_GROUPS)
      .map(([key, meta]) => {
        const active = state.fridgeEditor.foodGroup === key;
        return `<button type="button" class="tag-chip ${
          active ? "active" : ""
        }" data-frg-group="${escapeHtml(key)}">${foodIcon("", key) || meta.emoji} ${escapeHtml(meta.label)}</button>`;
      })
      .join("");
  }
}

function updateFridgeWeightPreview() {
  const input = document.getElementById("fridge-weight-input");
  const preview = document.getElementById("fridge-weight-preview");
  if (!input || !preview) return;
  const val = input.value.trim();
  if (!val) {
    preview.textContent = "";
    return;
  }
  const grams = parseWeightToGrams(val);
  preview.textContent = grams
    ? `= ${formatWeightGrams(grams, { withJin: true })}`
    : "（未识别重量，将仅作备注）";
}

function updateFridgeMergeHint() {
  const hintEl = document.getElementById("fridge-merge-hint");
  if (!hintEl) return;
  if (state.fridgeEditor.id) {
    state.fridgeEditor.mergeIntoId = null;
    hintEl.classList.add("hidden");
    hintEl.innerHTML = "";
    return;
  }
  const name = document.getElementById("fridge-name")?.value.trim() || "";
  const nameCanon = canonicalizeIngredientName(name);
  const match = nameCanon
    ? (state.fridge?.items || []).find(
        (x) =>
          !x.packBatch &&
          x.zone === state.fridgeEditor.zone &&
          x.prepType === state.fridgeEditor.prepType &&
          canonicalizeIngredientName(x.name) === nameCanon
      )
    : null;

  if (!match) {
    state.fridgeEditor.mergeIntoId = null;
    hintEl.classList.add("hidden");
    hintEl.innerHTML = "";
    return;
  }

  if (state.fridgeEditor.mergeIntoId && state.fridgeEditor.mergeIntoId !== match.id) {
    state.fridgeEditor.mergeIntoId = null;
  }

  const isMerging = state.fridgeEditor.mergeIntoId === match.id;
  const weightInfo = match.grams
    ? `（现有 ${formatWeightGrams(match.grams)}）`
    : match.quantityNote
      ? `（${match.quantityNote}）`
      : "";
  hintEl.classList.remove("hidden");
  hintEl.innerHTML = isMerging
    ? `<span>✅ 保存时将把重量/数量合并累加到已有「${escapeHtml(match.name)}」${escapeHtml(
        weightInfo
      )}</span><button type="button" class="mini-link-btn" data-frg-toggle-merge="${escapeHtml(
        match.id
      )}">改回单独新增</button>`
    : `<span>🧊 同温区已有「${escapeHtml(match.name)}」${escapeHtml(
        weightInfo
      )}</span><button type="button" class="mini-pill-btn" data-frg-toggle-merge="${escapeHtml(
        match.id
      )}">➕ 合并累加重量</button>`;
}

function openFridgeEditor(item = null, prefill = null) {
  if (state.role !== "family") return;
  const isEdit = Boolean(item?.id);
  const src = item || prefill || {};
  const initPrep = src.prepType || "raw";
  const initZone = src.zone || inferDefaultFridgeZone(src.name || "", src);
  const initGroup =
    src.foodGroup && FOOD_GROUPS[src.foodGroup]
      ? src.foodGroup
      : inferFoodGroup(src.name || "", initPrep);
  const defaultFresh =
    src.freshDays || getDefaultFreshDays(initZone, initGroup, initPrep, src.name || "");

  state.fridgeEditor = {
    id: isEdit ? item.id : null,
    dirty: false,
    iconId: src.iconId || null,
    zone: initZone,
    prepType: initPrep,
    foodGroup: initGroup,
    groupManual: Boolean(isEdit || src.foodGroup),
    freshManual: Boolean(isEdit && item.freshDays),
    fromCustomId: !isEdit && prefill?.fromCustomId ? prefill.fromCustomId : null,
    mergeIntoId: null
  };

  document.getElementById("fridge-editor-title").textContent = isEdit
    ? `✏️ 编辑食材：${item.name}`
    : "🧊 放入冰箱食材";
  document.getElementById("fridge-name").value = src.name || "";
  document.getElementById("fridge-weight-input").value =
    Number.isFinite(src.grams) && src.grams > 0 ? `${Math.round(src.grams)}g` : src.weightText || "";
  document.getElementById("fridge-qty-input").value = src.quantityNote || "";
  document.getElementById("fridge-stored-date").value = toLocalDateStr(
    src.storedAt || new Date()
  );
  document.getElementById("fridge-fresh-days").value = String(defaultFresh);
  document.getElementById("fridge-note").value = src.note || "";
  document
    .getElementById("delete-fridge-item-btn")
    .classList.toggle("hidden", !isEdit);

  renderFridgeEditorPickers(false);
  updateFridgeWeightPreview();
  updateFridgeMergeHint();
  openModal("fridge-editor-modal");
  setTimeout(() => {
    document.getElementById("fridge-name")?.focus();
  }, 50);
}

async function saveFridgeForm() {
  const name = document.getElementById("fridge-name").value.trim();
  if (!name) {
    showToast("请先填写食材名称哦～");
    document.getElementById("fridge-name").focus();
    return;
  }

  const weightText = document.getElementById("fridge-weight-input").value.trim();
  const grams = parseWeightToGrams(weightText);
  const dateStr = document.getElementById("fridge-stored-date").value;
  let storedAt = new Date().toISOString();
  if (dateStr) {
    storedAt =
      dateStr === toLocalDateStr()
        ? new Date().toISOString()
        : new Date(`${dateStr}T00:00:00`).toISOString();
  }
  const freshDaysVal = Number(document.getElementById("fridge-fresh-days").value);
  const payload = {
    name,
    iconId: state.fridgeEditor.iconId,
    zone: state.fridgeEditor.zone,
    prepType: state.fridgeEditor.prepType,
    foodGroup: state.fridgeEditor.foodGroup,
    grams,
    weightText,
    quantityNote: document.getElementById("fridge-qty-input").value.trim(),
    storedAt,
    freshDays:
      Number.isFinite(freshDaysVal) && freshDaysVal >= 1 && freshDaysVal <= 365
        ? Math.round(freshDaysVal)
        : undefined,
    note: document.getElementById("fridge-note").value.trim(),
    mergeIntoId:
      !state.fridgeEditor.id && state.fridgeEditor.mergeIntoId
        ? state.fridgeEditor.mergeIntoId
        : undefined
  };

  const btn = document.getElementById("save-fridge-btn");
  btn.disabled = true;
  btn.textContent = "保存中…";
  try {
    const res = state.fridgeEditor.id
      ? await api.updateFridgeItem(state.fridgeEditor.id, payload)
      : await api.createFridgeItem(payload);
    if (res.fridge) state.fridge = res.fridge;
    let clearedCustom = false;
    if (!state.fridgeEditor.id && state.fridgeEditor.fromCustomId) {
      try {
        const wRes = await api.mutateCustomItem({
          action: "remove",
          id: state.fridgeEditor.fromCustomId
        });
        if (wRes?.wishlist) {
          state.wishlist = wRes.wishlist;
          clearedCustom = true;
        }
      } catch {
        // ignore cleanup error if already removed
      }
    }
    state.fridgeEditor.dirty = false;
    persistLocalSnapshot();
    renderAll();
    closeModal("fridge-editor-modal");
    showToast(
      clearedCustom
        ? `🧊 已存入冰箱，并从顺便买清单移出：${name}`
        : res.merged
          ? `🧊 已合并累加到冰箱现有「${name}」！`
          : `已存入冰箱记录：${name}`
    );
  } catch (err) {
    showToast(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = "存入冰箱";
  }
}

function updateFridgeConsumePreview() {
  const input = document.getElementById("fridge-consume-weight");
  const preview = document.getElementById("fridge-consume-preview");
  if (!input || !preview) return;
  const val = input.value.trim();
  if (!val) {
    preview.textContent = "（将全部清出冰箱）";
    return;
  }
  const g = parseWeightToGrams(val);
  preview.textContent = g ? `= ${formatWeightGrams(g, { withJin: true })}` : "（未识别为克数）";
}

function openFridgeConsumeModal(itemId, defaultAction = "eat") {
  const item = (state.fridge?.items || []).find((x) => x.id === itemId);
  if (!item) return;

  state.fridgeConsume = { itemId, action: defaultAction };
  const grp = FOOD_GROUPS[item.foodGroup] || FOOD_GROUPS.other;
  const weightDesc = item.grams ? formatWeightGrams(item.grams, { withJin: true }) : "未记克数";

  document.getElementById("fridge-consume-title").textContent = `✂️ 记录出库：${item.name}`;
  document.getElementById(
    "fridge-consume-item-summary"
  ).innerHTML = `<strong>${foodIcon(item.name, item.foodGroup, item.iconId) || grp.emoji} ${escapeHtml(item.name)}</strong> · 当前剩余：<strong>${escapeHtml(
    weightDesc
  )}</strong>${item.quantityNote ? `（${escapeHtml(item.quantityNote)}）` : ""}`;

  document.querySelectorAll("[data-consume-action]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.consumeAction === state.fridgeConsume.action);
  });

  const ratiosEl = document.getElementById("fridge-consume-ratios");
  if (item.grams && item.grams > 0) {
    const r1 = Math.round(item.grams / 3);
    const r2 = Math.round(item.grams / 2);
    const r3 = Math.round((item.grams * 2) / 3);
    ratiosEl.innerHTML = `
      <button type="button" class="mini-pill-btn" data-consume-grams="${r1}">吃 1/3 (${r1}g)</button>
      <button type="button" class="mini-pill-btn" data-consume-grams="${r2}">吃一半 (${r2}g)</button>
      <button type="button" class="mini-pill-btn" data-consume-grams="${r3}">吃 2/3 (${r3}g)</button>
      <button type="button" class="mini-pill-btn" data-consume-grams="">全部吃完 (${Math.round(item.grams)}g)</button>
    `;
    document.getElementById("fridge-consume-weight").value = `${r2}g`;
  } else {
    ratiosEl.innerHTML = `<button type="button" class="mini-pill-btn" data-consume-grams="">全部清出</button>`;
    document.getElementById("fridge-consume-weight").value = "";
  }
  document.getElementById("fridge-consume-recipe").value = "";
  updateFridgeConsumePreview();
  openModal("fridge-consume-modal");
}

async function saveFridgeConsumeForm() {
  const item = (state.fridge?.items || []).find((x) => x.id === state.fridgeConsume.itemId);
  if (!item) return;

  const weightStr = document.getElementById("fridge-consume-weight").value.trim();
  const reqGrams = parseWeightToGrams(weightStr);
  const clearAll = !weightStr;
  const recipeTitle = document.getElementById("fridge-consume-recipe").value.trim();

  const btn = document.getElementById("save-fridge-consume-btn");
  btn.disabled = true;
  btn.textContent = "记账中…";
  try {
    const res = await api.consumeFridgeItem({
      id: item.id,
      action: state.fridgeConsume.action,
      grams: reqGrams,
      clearAll,
      recipeTitle
    });
    if (res.fridge) state.fridge = res.fridge;
    state.fridgeLedgerDirty = true;
    persistLocalSnapshot();
    renderAll();
    closeModal("fridge-consume-modal");
    const msg =
      state.fridgeConsume.action === "discard"
        ? `已清理「${item.name}」并记录`
        : reqGrams && item.grams && reqGrams < item.grams && !clearAll
          ? `😋 已记账吃掉 ${formatWeightGrams(reqGrams)}「${item.name}」`
          : `😋 已吃完「${item.name}」并记入饮食账本！`;
    showToast(msg);
  } catch (err) {
    showToast(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = "确认出库记账";
  }
}

function openCookDeductModal(recipe) {
  const fridgeItems = state.fridge?.items || [];
  if (!recipe || fridgeItems.length === 0) return;

  const matches = findFridgeMatchesForRecipe(recipe, fridgeItems);
  if (matches.length === 0) return;

  const mainIngs = recipe.mainIngredients || [];
  const seaIngs = recipe.seasonings || [];
  const entries = groupPackages(matches).map((frgItem) => {
    let recipeGrams = null;
    const findGramsInList = (ings) => {
      for (const ing of ings) {
        const ingName = typeof ing === "string" ? ing : ing?.name;
        const amt = typeof ing === "string" ? "" : ing?.amount;
        if (ingName && findFridgeMatchesForIngredient(ingName, [frgItem]).length > 0) {
          const g = parseWeightToGrams(amt);
          if (g) return g;
        }
      }
      return null;
    };
    recipeGrams = findGramsInList(mainIngs);
    if (
      recipeGrams === null &&
      (frgItem.prepType === "ready" || frgItem.foodGroup === "other")
    ) {
      recipeGrams = findGramsInList(seaIngs);
    }
    return { item: frgItem, recipeGrams };
  });

  state.cookDeduct = {
    recipeTitle: recipe.title || "",
    matches: entries
  };

  document.getElementById(
    "cook-deduct-title"
  ).textContent = `🧊 做完「${recipe.title}」，顺手扣减冰箱吗？`;
  const listEl = document.getElementById("cook-deduct-list");
  listEl.innerHTML = entries
    .map(({ item, recipeGrams }) => {
      const grp = FOOD_GROUPS[item.foodGroup] || FOOD_GROUPS.other;
      const canUseRecipeAmt =
        recipeGrams && item.grams && recipeGrams > 0 && recipeGrams < item.grams;
      const canHalf = item.grams && item.grams > 0;
      const halfAmt = canHalf ? Math.round(item.grams / 2) : 0;

      const options = [];
      if (canUseRecipeAmt) {
        options.push(
          `<option value="${recipeGrams}" selected>按菜谱扣减 ${formatWeightGrams(recipeGrams)}</option>`
        );
      }
      if (canHalf) {
        options.push(`<option value="${halfAmt}">扣减一半 (${halfAmt}g)</option>`);
      }
      options.push(
        `<option value="ALL" ${!canUseRecipeAmt ? "selected" : ""}>${item.packCount > 1 ? "吃完一包" : "全部吃完清出"}</option>`
      );

      return `
        <div class="cook-deduct-row" data-deduct-id="${escapeHtml(item.id)}">
          <label class="cook-deduct-check">
            <input type="checkbox" ${item.packBatch ? "" : "checked"} data-deduct-check="${escapeHtml(item.id)}" />
            <span>${foodIcon(item.name, item.foodGroup, item.iconId) || grp.emoji} ${escapeHtml(item.name)}${item.packCount > 1 ? ` × ${item.packCount} 包` : ""}</span>
            <span class="muted-text">${
              item.grams ? `剩 ${formatWeightGrams(item.grams)}` : escapeHtml(item.quantityNote)
            }</span>
          </label>
          <select class="cook-deduct-mode" data-deduct-select="${escapeHtml(item.id)}">
            ${options.join("")}
          </select>
        </div>
      `;
    })
    .join("");

  openModal("cook-deduct-modal");
}

function renderSettingsModal() {
  const toggleBtn = document.getElementById("settings-chef-toggle");
  toggleBtn.textContent = state.chefMode ? "关闭主厨" : "开启主厨";
  toggleBtn.className = state.chefMode ? "btn btn-warm btn-sm" : "btn btn-ice btn-sm";

  document.getElementById("sync-mode-label").textContent = android
    ? "数据只保存在这台手机上。锁定后数据仍会保留，卸载或清除应用数据前请先导出备份。"
    : "两台设备打开小厨房时会自动同步。退出后会清除本机离线记录。";

  if (android) {
    document.getElementById("local-passwords-btn").classList.toggle("hidden", state.role !== "family");
  }

  const guestLabel = document.getElementById("guest-status-label");
  if (guestLabel) {
    guestLabel.textContent = state.guestEnabled
      ? "👀 访客只读密码：已开启（朋友可用访客密码浏览菜谱与好物）"
      : android ? "👀 访客只读密码：未开启" : "👀 访客只读密码：未开启（可在环境变量配置 GUEST_PASSWORD）";
  }

  state.tagManagerDraft = (state.index.tags || []).map((t) => ({
    ...t,
    origName: t.name
  }));
  renderTagManagerList();

  const history = state.wishlist.history || [];
  const historyCard = document.getElementById("recent-cooked-card");
  const historyList = document.getElementById("recent-cooked-list");
  if (history.length > 0) {
    historyCard.classList.remove("hidden");
    historyList.innerHTML = history
      .slice(0, 8)
      .map((h) => {
        const dateStr = h.cookedAt ? h.cookedAt.slice(0, 10) : "";
        return `<li>${escapeHtml(h.title)} <span class="muted-text">(${escapeHtml(
          dateStr
        )})</span></li>`;
      })
      .join("");
  } else {
    historyCard.classList.add("hidden");
  }
}

function renderTagManagerList() {
  const el = document.getElementById("tag-manager-list");
  el.innerHTML = state.tagManagerDraft
    .map(
      (t, idx) => `
        <div class="tag-manager-row">
          <input type="text" class="emoji-input" maxlength="4" value="${escapeHtml(
            t.emoji || "🏷️"
          )}" data-tag-edit-idx="${idx}" data-tag-field="emoji" />
          <input type="text" maxlength="20" value="${escapeHtml(
            t.name
          )}" data-tag-edit-idx="${idx}" data-tag-field="name" style="padding:7px 10px;border-radius:10px;border:1.5px solid var(--border-warm);background:var(--card-surface);" />
          <div style="display:flex;gap:4px;">
            <button type="button" class="mini-pill-btn active" data-save-tag-row="${idx}">保存</button>
            <button type="button" class="row-remove-btn" data-delete-tag-row="${idx}" aria-label="删除标签">✕</button>
          </div>
        </div>
      `
    )
    .join("");
}

async function commitTagManagerChanges(renameMap = {}) {
  try {
    const clean = state.tagManagerDraft.map(({ name, emoji, color }) => ({
      name: name.trim(),
      emoji: (emoji || "🏷️").trim(),
      color: color || "sky"
    }));
    const res = await api.updateTags(clean, renameMap);
    if (res.index) state.index = res.index;
    state.recipeCache.clear();
    persistLocalSnapshot();
    renderTagManagerList();
    renderAll();
    await ensureWishlistRecipesLoaded();
    showToast("分类标签已更新");
  } catch (err) {
    showToast(err.message);
  }
}

function persistLocalSnapshot() {
  if (android) return;
  const wishlistRecipes = state.wishlist.items
    .map((item) => state.recipeCache.get(item.recipeId))
    .filter(Boolean);
  saveOfflineSnapshot({
    role: state.role,
    guestEnabled: state.guestEnabled,
    mode: state.mode,
    index: state.index,
    wishlist: state.wishlist,
    wishlistRecipes,
    sourcing: state.sourcing,
    fridge: {
      version: 2,
      updatedAt: state.fridge?.updatedAt || "",
      items: state.fridge?.items || []
    },
    savedAt: Date.now()
  });
}

async function toggleWishlistItem(recipeId) {
  if (state.role !== "family") return;
  const inWish = (state.wishlist.items || []).some((i) => i.recipeId === recipeId);
  try {
    const res = inWish
      ? await api.removeWishlist(recipeId)
      : await api.addWishlist(recipeId);
    if (res.wishlist) state.wishlist = res.wishlist;
    persistLocalSnapshot();
    refreshWishlistUi();
    if (state.currentDetailId === recipeId) {
      const rec = state.recipeCache.get(recipeId);
      if (rec) renderRecipeDetailContent(rec);
    }
    if (!inWish) {
      await ensureWishlistRecipesLoaded();
      showCelebration(
        "bellyRoll",
        "点菜成功！",
        "阿咩豹开心得翻肚皮比心打滚啦～"
      );
    } else {
      showToast("已从想吃清单移出");
    }
  } catch (err) {
    showToast(err.message);
  }
}

function inferDefaultFridgeZone(name, meta = {}) {
  const s = String(name || "").trim();
  const tags = Array.isArray(meta?.tags) ? meta.tags.join(" ") : "";
  if (/冻|肥牛|雪糕|水饺|饺子|丸子|虾仁/.test(s) || /冷冻|速冻/.test(tags)) {
    return "freezer";
  }
  if (
    (meta?.category === "seasoning" && !/冷藏|鲜奶|奶油|黄油|芝士|奶酪|鲜酵母/.test(s)) ||
    /土豆|马铃薯|红薯|紫薯|洋葱|南瓜|玉米|胡萝卜|干|面|米|粉|酱油|生抽|老抽|醋|油|盐|糖|料酒/.test(
      s
    )
  ) {
    return "pantry";
  }
  return "chiller";
}

function openPantryToFridgeModal() {
  if (state.role !== "family") return;
  const merged = mergePantryIngredients(state.wishlist.items || [], state.recipeCache);
  const checkedMap = state.wishlist.checkedIngredients || {};
  const sourcingItems = state.sourcing?.items || [];
  const mainCandidates = merged.mainGroups
    .filter((g) => Boolean(checkedMap[g.key]))
    .map((g) => {
      const grams = parseWeightToGrams(g.totalText.replace(/^共\s*/, ""));
      const foodGroup = inferFoodGroup(g.name, "raw");
      const zone = inferDefaultFridgeZone(g.name);
      return {
        sourceType: "pantry",
        key: g.key,
        name: g.name,
        grams,
        quantityNote: grams ? "" : g.totalText === "适量" ? "" : g.totalText,
        zone,
        foodGroup,
        note: "",
        totalText: g.totalText
      };
    });

  const customCandidates = (state.wishlist.customItems || [])
    .filter((c) => c.checked)
    .map((c) => {
      const parsed = parseCustomItemForFridge(c.text, sourcingItems);
      const name = parsed.name || c.text;
      const foodGroup = inferFoodGroup(name, "raw");
      const zone = inferDefaultFridgeZone(name, parsed);
      return {
        sourceType: "custom",
        customId: c.id,
        name,
        grams: parsed.grams,
        quantityNote: parsed.quantityNote,
        zone,
        foodGroup,
        note: parsed.note || ""
      };
    });

  const candidates = [...mainCandidates, ...customCandidates];

  if (candidates.length === 0) {
    showToast("请先勾选至少一项已买好的食材或顺便买好物哦～");
    return;
  }

  state.pantryToFridgeCandidates = candidates;
  const listEl = document.getElementById("pantry-to-fridge-list");
  listEl.innerHTML = candidates
    .map((c, idx) => {
      const grp = FOOD_GROUPS[c.foodGroup] || FOOD_GROUPS.other;
      const defaultSpec = c.grams ? formatWeightGrams(c.grams) : c.quantityNote || "";
      const badge =
        c.sourceType === "custom" ? '<span class="ptf-source-pill">顺便买</span>' : "";
      return `
        <div class="cook-deduct-row">
          <label class="cook-deduct-check">
            <input type="checkbox" checked data-ptf-check="${idx}" />
            <span>${foodIcon(c.name, c.foodGroup) || grp.emoji} ${escapeHtml(c.name)}</span>
            ${badge}
          </label>
          <div class="ptf-row-controls">
            <input type="text" class="ptf-spec-input" data-ptf-spec="${idx}" aria-label="${escapeHtml(
              c.name
            )} 规格或克数" value="${escapeHtml(defaultSpec)}" placeholder="克数/数量(选填)" />
            <select class="cook-deduct-mode" data-ptf-zone="${idx}">
              <option value="chiller" ${c.zone === "chiller" ? "selected" : ""}>🧊 冷藏室</option>
              <option value="freezer" ${c.zone === "freezer" ? "selected" : ""}>❄️ 冷冻室</option>
              <option value="pantry" ${c.zone === "pantry" ? "selected" : ""}>🧺 常温储物</option>
            </select>
          </div>
        </div>
      `;
    })
    .join("");

  openModal("pantry-to-fridge-modal");
}

async function copyPantryListText() {
  const items = state.wishlist.items || [];
  const merged = mergePantryIngredients(items, state.recipeCache);
  if (merged.missingRecipeIds.length) {
    showToast("部分菜谱尚未载入，请重试后再复制");
    return;
  }
  const checkedMap = state.wishlist.checkedIngredients || {};
  const customItems = (state.wishlist.customItems || []).filter((c) => !c.checked);
  const sourcingItems = state.sourcing?.items || [];

  const pendingMains = merged.mainGroups
    .filter((g) => !checkedMap[g.key])
    .map((g) => ({
      ...g,
      _src: findSourcingForIngredient(g.name, sourcingItems, { preferredCategory: "main" })
    }));
  const pendingSeas = merged.seasoningGroups
    .filter((g) => !checkedMap[g.key])
    .map((g) => ({
      ...g,
      _src: findSourcingForIngredient(g.name, sourcingItems, { preferredCategory: "seasoning" })
    }));

  const allPending = [...pendingMains, ...pendingSeas];
  if (allPending.length === 0 && customItems.length === 0) {
    showToast("待买清单里的食材都备齐啦！");
    return;
  }

  const byChannel = new Map();
  const FALLBACK_CH = "菜场 / 自备 / 未指定渠道";
  for (const g of allPending) {
    const ch = g._src?.channel?.trim() || FALLBACK_CH;
    if (!byChannel.has(ch)) byChannel.set(ch, []);
    byChannel.get(ch).push(g);
  }
  const sorted = Array.from(byChannel.entries()).sort((a, b) => {
    if (a[0] === FALLBACK_CH) return 1;
    if (b[0] === FALLBACK_CH) return -1;
    return b[1].length - a[1].length;
  });

  const lines = [`🛒 阿咩豹买菜清单（${allPending.length + customItems.length} 样待买）`];
  for (const [ch, list] of sorted) {
    lines.push("", `【${ch}】`);
    for (const g of list) {
      const shopTag = g._src?.shopOrBrand ? ` · ${g._src.shopOrBrand}` : "";
      lines.push(`- ${g.name} ${g.totalText}（${g.detailText}${shopTag}）`);
    }
  }
  if (customItems.length > 0) {
    lines.push("", "【临时顺便买】");
    for (const c of customItems) {
      lines.push(`- ${c.text}`);
    }
  }

  await copyText(lines.join("\n"), "📋 已复制买菜清单，直接发微信吧！", "复制失败，请检查剪贴板权限");
}

async function handleCookDish(recipeId) {
  if (state.role !== "family" || cookingIds.has(recipeId)) return;
  const order = state.wishlist.items.find((item) => item.recipeId === recipeId);
  if (!order) return;
  cookingIds.add(recipeId);
  await Promise.all([flushPendingPantryUpdates(), flushPendingFridgeConsumes()]);
  const cachedRecipe =
    state.recipeCache.get(recipeId) ||
    state.index.recipes.find((r) => r.id === recipeId) ||
    null;
  try {
    const res = await api.markCooked(recipeId, order.addedAt);
    if (res.wishlist) state.wishlist = res.wishlist;
    if (res.index) state.index = res.index;
    state.recipeCache.delete(recipeId);
    clearDoneSteps(recipeId);
    persistLocalSnapshot();
    renderAll();

    const matchedFridge = cachedRecipe
      ? findFridgeMatchesForRecipe(cachedRecipe, state.fridge?.items || [])
      : [];
    if (matchedFridge.length > 0) {
      openCookDeductModal(cachedRecipe);
    } else {
      showCelebration(
        "happyFed",
        "投喂阿咩豹成功 +1！",
        "热腾腾的一餐做好啦，今天也辛苦大厨～"
      );
    }
  } catch (err) {
    showToast(err.message);
  } finally {
    cookingIds.delete(recipeId);
  }
}

function handleDeepLinkFromHash() {
  if (!state.authenticated) return;
  const m = window.location.hash.match(/^#recipe\/([a-zA-Z0-9_-]{3,80})$/);
  if (!m) return;
  const targetId = m[1];
  const exists = (state.index?.recipes || []).some((r) => r.id === targetId);
  if (exists && state.currentDetailId !== targetId) {
    openRecipeDetail(targetId, { skipHistory: true });
  }
}

function refreshWishlistUi() {
  updateSummaryBadges();
  updateDefaultSpeech();
  const ordered = new Set(state.wishlist.items.map((item) => item.recipeId));
  for (const button of document.querySelectorAll("[data-toggle-wish]")) {
    const selected = ordered.has(button.dataset.toggleWish);
    if (selected === button.classList.contains("in-wishlist")) continue;
    button.classList.toggle("in-wishlist", selected);
    button.setAttribute("aria-label", selected ? "已在想吃清单" : "加入想吃清单");
    button.setAttribute("aria-pressed", String(selected));
  }
  state.dirtyViews.add("wishlist");
  flushDirtyVisibleViews();
}

function setSyncStatus(online) {
  const status = document.getElementById("sync-status");
  const text = android ? "本机存储" : online ? "已同步" : "离线浏览";
  if (status.textContent !== text) status.textContent = text;
  status.classList.toggle("offline", !online);
}

function applyWorkspace(data) {
  const role = data.role === "guest" ? "guest" : "family";
  if (state.role !== role) {
    state.recipeCache.clear();
    recipeRequests.clear();
    state.fridgeLedgerData = null;
    state.editingNoteRecipeId = null;
    state.specialFilter = "all";
    for (const id of MODAL_STACK_ORDER) closeModal(id);
  }
  state.authenticated = true;
  state.role = role;
  state.mode = data.mode || state.mode;
  state.guestEnabled = Boolean(data.guestEnabled);
  state.syncCursor = data.cursor || "";
  if (data.index) {
    const summaries = new Map(data.index.recipes.map((recipe) => [recipe.id, recipe]));
    for (const [id, recipe] of state.recipeCache) {
      const summary = summaries.get(id);
      if (!summary || summary.updatedAt !== recipe.updatedAt) state.recipeCache.delete(id);
    }
    recipeRequests.clear();
    state.index = data.index;
  }
  if (data.wishlist) state.wishlist = data.wishlist;
  if (data.sourcing) state.sourcing = data.sourcing;
  if (data.fridge) {
    state.fridge = data.fridge;
    state.fridgeLedgerDirty = true;
    state.fridgeLedgerReqSeq += 1;
    state.fridgeLedgerLoading = false;
  }
  for (const recipe of data.wishlistRecipes || []) state.recipeCache.set(recipe.id, recipe);
}

async function loadInitialWorkspace() {
  const generation = ++syncGeneration;
  try {
    if (!state.authenticated && !getStoredToken()) {
      const status = await api.checkAuth();
      state.configured = Boolean(status.configured);
      state.guestEnabled = Boolean(status.guestEnabled);
      state.missingEnv = status.missing || [];
      if (!status.authenticated) {
        renderLockScreen();
        return false;
      }
    }
    const data = await api.bootstrap();
    if (generation !== syncGeneration) return false;
    applyWorkspace(data);
    state.lastSyncAt = Date.now();
    persistLocalSnapshot();
    renderAppShell();
    setSyncStatus(true);
    handleDeepLinkFromHash();
    await ensureWishlistRecipesLoaded();
    return true;
  } catch (err) {
    if (generation !== syncGeneration) return false;
    const cached = !android && !err.status && loadOfflineSnapshot();
    if (cached?.index && (!state.authenticated || cached.role === state.role)) {
      applyWorkspace(cached);
      renderAppShell();
      setSyncStatus(false);
      handleDeepLinkFromHash();
      return false;
    }
    if (err.status === 401 || !state.authenticated || !state.lastSyncAt) {
      if (err.status === 401) clearOfflineData();
      state.authenticated = false;
      state.guestEnabled = Boolean(err.data?.guestEnabled);
      state.configured = err.data?.configured ?? true;
      state.missingEnv = err.data?.missing || [];
      renderLockScreen();
    }
    if (err.status !== 401) showToast(err.message);
    return false;
  }
}

function canRefresh() {
  return state.authenticated && !document.hidden && !document.activeElement?.matches("[data-note-input]") &&
    !recipeRequests.size &&
    !pantryFlushPromise && !Object.keys(pendingPantryUpdates).length &&
    !activeFridgeFlushPromise && !pendingFridgeConsumes.length &&
    !MODAL_STACK_ORDER.some((id) => id !== "recipe-detail-modal" &&
      !document.getElementById(id).classList.contains("hidden"));
}

async function maybeSilentRefresh() {
  const writes = getWriteVersion();
  if (syncPending || writes === null || !canRefresh()) return;
  const generation = syncGeneration;
  syncPending = true;
  try {
    const data = await api.bootstrap(state.syncCursor);
    if (generation !== syncGeneration || writes !== getWriteVersion() || !canRefresh()) return;
    state.lastSyncAt = Date.now();
    setSyncStatus(true);
    if (!data) return;
    const previousRole = state.role;
    applyWorkspace(data);
    if (previousRole !== state.role) {
      renderAppShell();
    } else {
      if (data.index || data.fridge) state.dirtyViews.add("recipes");
      if (data.fridge) state.dirtyViews.add("fridge");
      if (data.sourcing) state.dirtyViews.add("sourcing");
      refreshWishlistUi();
    }
    const detailId = state.currentDetailId;
    if (detailId) {
      if (!state.index.recipes.some((recipe) => recipe.id === detailId)) {
        closeModal("recipe-detail-modal");
        showToast("这道菜已在另一台设备删除");
      } else {
        const recipe = await loadRecipe(detailId);
        if (state.currentDetailId === detailId) renderRecipeDetailContent(recipe);
      }
    }
    persistLocalSnapshot();
    await ensureWishlistRecipesLoaded();
  } catch (err) {
    if (generation !== syncGeneration) return;
    if (err.status === 401) {
      clearOfflineData();
      state.authenticated = false;
      renderLockScreen();
    } else setSyncStatus(false);
  } finally {
    syncPending = false;
  }
}

// 木屋沿用现有的权限、筛选和页面切换，不另存库存。
function pickCabinDish(previousId) {
  if (!state.authenticated) return;
  const recipe = pickRecipe(getFilteredRecipes(), previousId);
  if (!recipe) return { message: state.index.recipes.length
    ? "这次没挑到菜，去菜谱里换个筛选吧。"
    : "锅还空着，先往菜谱里添道菜吧！" };
  const fallback = `/icons/cabin/dish-${recipeCover(recipe)}.webp`;
  return {
    id: recipe.id, title: recipe.title, fallback,
    image: recipe.imagePath ? buildImageUrl(recipe.imagePath) : fallback
  };
}

function openCabinDestination(target, recipeId) {
  if (!state.authenticated) return;
  if (target === "pantry" || target === "fridge") {
    if (state.role !== "family") return;
    clearTimeout(fridgeSearchDebounceTimer);
    state.fridgeSearch = "";
    state.fridgeSubtab = "stock";
    state.fridgeFilter = target === "pantry" ? "zone:pantry" : "all";
    document.getElementById("fridge-search-input").value = "";
    document.getElementById("fridge-clear-search-btn").classList.add("hidden");
    state.dirtyViews.add("fridge");
    switchMobileTab("fridge");
  } else if (target === "stove") {
    switchMobileTab("catalog");
    if (recipeId && state.index.recipes.some(item => item.id === recipeId)) {
      openRecipeDetail(recipeId);
    } else {
      showToast("这道菜已经不在菜谱里了，再挑一道吧。");
    }
  } else {
    switchMobileTab(target);
    if (target === "wishlist" && window.matchMedia("(min-width: 1020px)").matches) {
      document.getElementById("wishlist-pane").scrollIntoView({ block: "start" });
    }
  }
}

async function initApp() {
  if (!android) {
    sharedOrder = await takeSharedOrder();
    registerServiceWorker();
  }
  if (android || new URLSearchParams(location.search).get("room") !== "0") {
    try {
      const { createCabin } = await import("../room/room.js");
      cabinPreview = await createCabin(openCabinDestination, { useHistory: !android, pickDish: pickCabinDish });
    } catch (error) {
      console.warn("小木屋加载失败，使用原来的菜单", error);
    }
  }
  await loadInitialWorkspace();
  if (android) {
    window.receiveAndroidShares = receiveAndroidShares;
    await receiveAndroidShares();
  } else {
    window.setInterval(maybeSilentRefresh, SILENT_SYNC_INTERVAL_MS);
  }
}

function switchDesktopTab(tab) {
  if (tab === "fridge" && state.role !== "family") {
    tab = "recipes";
  }
  state.desktopTab = tab === "sourcing" ? "sourcing" : tab === "fridge" ? "fridge" : "recipes";
  state.mobileTab =
    state.desktopTab === "sourcing"
      ? "sourcing"
      : state.desktopTab === "fridge"
        ? "fridge"
        : "catalog";
  applyRoleUi();
  applyChefModeUi();
  flushDirtyVisibleViews();
}

function switchMobileTab(tab, restoreScroll = false) {
  if (tab === "settings") {
    if (state.role !== "family") return;
    renderSettingsModal();
    openModal("settings-modal");
    return;
  }
  if (tab === "guest-logout") {
    handleLogout();
    return;
  }
  if ((tab === "wishlist" || tab === "fridge") && state.role !== "family") {
    return;
  }
  const currentTab = state.mobileTab;
  tabScroll.set(currentTab, window.scrollY);
  state.mobileTab = tab;
  state.desktopTab =
    tab === "sourcing" ? "sourcing" : tab === "fridge" ? "fridge" : "recipes";
  applyRoleUi();
  if (tab === "wishlist") {
    ensureWishlistRecipesLoaded();
  }
  applyChefModeUi();
  flushDirtyVisibleViews();
  window.scrollTo(0, restoreScroll && currentTab !== tab ? tabScroll.get(tab) || 0 : 0);
}

async function handleLogout() {
  await Promise.all([flushPendingPantryUpdates(), flushPendingFridgeConsumes()]);
  cookingTimers.clearAll();
  await api.logout().catch(() => showToast(android ? "已清除登录记录" : "已清除本机缓存，未能连接服务器"));
  state.authenticated = false;
  state.lastSyncAt = 0;
  state.role = "family";
  state.fridge = { items: [] };
  state.fridgeLedgerData = null;
  state.fridgeLedgerDirty = true;
  state.wishlist = {
    items: [],
    checkedIngredients: {},
    customItems: [],
    feedCount: 0,
    history: []
  };
  state.recipeCache.clear();
  renderLockScreen();
}

function enableHorizontalDragScroll(el) {
  if (!el || el.dataset.dragScrollReady === "1") return;
  el.dataset.dragScrollReady = "1";

  let isDown = false;
  let moved = false;
  let startX = 0;
  let startScrollLeft = 0;
  let suppressClickUntil = 0;

  el.addEventListener("mousedown", (e) => {
    if (e.button !== 0 || el.classList.contains("wrapped")) return;
    isDown = true;
    moved = false;
    startX = e.clientX;
    startScrollLeft = el.scrollLeft;
  });

  window.addEventListener("mousemove", (e) => {
    if (!isDown) return;
    const dx = e.clientX - startX;
    if (!moved && Math.abs(dx) > 5) {
      moved = true;
      el.classList.add("is-dragging");
    }
    if (moved) {
      e.preventDefault();
      el.scrollLeft = startScrollLeft - dx;
    }
  });

  const endDrag = () => {
    if (!isDown) return;
    isDown = false;
    el.classList.remove("is-dragging");
    if (moved) {
      suppressClickUntil = Date.now() + 80;
    }
    moved = false;
  };

  window.addEventListener("mouseup", endDrag);
  window.addEventListener("blur", endDrag);

  el.addEventListener(
    "click",
    (e) => {
      if (Date.now() < suppressClickUntil) {
        e.preventDefault();
        e.stopPropagation();
        suppressClickUntil = 0;
      }
    },
    true
  );

  el.addEventListener(
    "wheel",
    (e) => {
      if (el.classList.contains("wrapped")) return;
      if (el.scrollWidth <= el.clientWidth) return;
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const canScrollRight =
        e.deltaY > 0 && el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      const canScrollLeft = e.deltaY < 0 && el.scrollLeft > 0;
      if (canScrollRight || canScrollLeft) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    },
    { passive: false }
  );
}

function bindEvents() {
  if (android) {
    window.androidBack = androidBack;
    document.addEventListener("close", openPendingShare, true);
    const settings = document.getElementById("settings-btn");
    settings.title = "标签管理与本机设置";
    settings.setAttribute("aria-label", settings.title);
    document.getElementById("storage-heading").textContent = "📱 本机数据、备份与访客";
    document.getElementById("force-refresh-btn").textContent = "重新读取本机数据";
    document.getElementById("local-passwords-btn").addEventListener("click", () => {
      if (state.authenticated && state.role === "family") window.changeLocalPasswords();
    });
  }
  fridgeScanner = bindFridgeScanner({
    openModal, closeModal, showToast, escapeHtml, defaultZone: inferDefaultFridgeZone,
    flush: flushPendingFridgeConsumes,
    applyFridge(fridge) {
      state.fridge = fridge;
      state.fridgeLedgerDirty = true;
      state.fridgeLedgerReqSeq += 1;
      state.fridgeLedgerLoading = false;
      persistLocalSnapshot();
      renderAll();
    }
  });
  document.getElementById("cancel-share").addEventListener("click", () => {
    sharedOrder = null;
    document.getElementById("lock-share").classList.add("hidden");
  });
  document.getElementById("toggle-passcode-vis").addEventListener("click", () => {
    const input = document.getElementById("passcode-input");
    input.type = input.type === "password" ? "text" : "password";
  });

  document.getElementById("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = document.getElementById("login-error");
    const btn = document.getElementById("login-submit-btn");
    const passcode = document.getElementById("passcode-input").value;
    errEl.classList.add("hidden");
    btn.disabled = true;
    btn.textContent = "阿咩豹核对暗号中…";
    try {
      const loginRes = await api.login(passcode);
      state.authenticated = true;
      state.role = loginRes.role === "guest" ? "guest" : "family";
      state.guestEnabled = Boolean(loginRes.guestEnabled);
      state.desktopTab = "recipes";
      state.mobileTab = "catalog";
      state.recipeCache.clear();
      document.getElementById("passcode-input").value = "";
      await loadInitialWorkspace();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove("hidden");
    } finally {
      btn.disabled = false;
      btn.textContent = "解锁小厨房";
    }
  });

  document.getElementById("guest-logout-btn").addEventListener("click", handleLogout);

  document.getElementById("island-ameibao-btn").addEventListener("click", () => {
    setSpeechBubble(nextAmeibaoQuote());
  });

  const toggleChef = () => {
    if (state.role !== "family") return;
    state.chefMode = !state.chefMode;
    saveChefMode(state.chefMode);
    applyChefModeUi();
    renderAll();
    if (state.chefMode) {
      setSpeechBubble("戴好厨师帽！现在可以新增或修改菜谱、编辑好物啦～");
      showToast("已开启主厨模式");
    } else {
      updateDefaultSpeech();
      showToast("已切回逛菜单模式（防误触）");
    }
  };
  document.getElementById("chef-mode-btn").addEventListener("click", toggleChef);
  document.getElementById("settings-chef-toggle").addEventListener("click", () => {
    toggleChef();
    renderSettingsModal();
  });

  document.getElementById("settings-btn").addEventListener("click", () => {
    if (state.role !== "family") return;
    renderSettingsModal();
    openModal("settings-modal");
  });

  document.querySelectorAll(".section-tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchDesktopTab(btn.dataset.desktopTab));
  });

  document.querySelectorAll(".bottom-nav-item").forEach((btn) => {
    btn.addEventListener("click", () => switchMobileTab(btn.dataset.tab, true));
  });

  const searchInput = document.getElementById("search-input");
  const clearSearchBtn = document.getElementById("clear-search-btn");
  searchInput.addEventListener("input", () => {
    state.search = searchInput.value;
    clearSearchBtn.classList.toggle("hidden", !state.search);
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(renderCatalog, 120);
  });
  clearSearchBtn.addEventListener("click", () => {
    clearTimeout(searchDebounceTimer);
    state.search = "";
    searchInput.value = "";
    clearSearchBtn.classList.add("hidden");
    renderCatalog();
  });

  document.getElementById("random-pick-btn").addEventListener("click", () => {
    const pick = pickRecipe(getFilteredRecipes());
    if (!pick) {
      showToast("当前筛选下没有菜可以抽哦，先重置筛选看看～");
      return;
    }
    setSpeechBubble(`阿咩豹今天推荐吃「${pick.title}」！`);
    openRecipeDetail(pick.id);
  });
  document.getElementById("more-recipes-btn").addEventListener("click", () => renderRecipeGrid(true));

  document.querySelectorAll(".filter-chips-scroll").forEach((el) => {
    enableHorizontalDragScroll(el);
  });

  document.querySelectorAll(".expand-filters").forEach((button) => {
    const list = document.getElementById(button.getAttribute("aria-controls"));
    const strip = list.parentElement;
    function measure() {
      if (!strip.clientWidth || list.classList.contains("wrapped")) return;
      button.classList.toggle("hidden", list.scrollWidth <= strip.clientWidth);
    }
    new ResizeObserver(measure).observe(strip);
    new MutationObserver(measure).observe(list, { childList: true });
    button.addEventListener("click", () => {
      const expanded = list.classList.toggle("wrapped");
      button.setAttribute("aria-expanded", String(expanded));
      button.querySelector("span").textContent = expanded ? "收起" : "展开";
      if (!expanded) {
        measure();
        const active = list.querySelector(".active");
        if (active) list.scrollLeft = active.offsetLeft - 2;
      }
    });
  });

  document.getElementById("tag-filter-list").addEventListener("click", (e) => {
    const allBtn = e.target.closest("[data-filter-all]");
    if (allBtn) {
      state.selectedTags.clear();
      state.specialFilter = "all";
      renderCatalog();
      return;
    }
    const specialBtn = e.target.closest("[data-special-filter]");
    if (specialBtn) {
      const val = specialBtn.dataset.specialFilter;
      state.specialFilter = state.specialFilter === val ? "all" : val;
      renderCatalog();
      return;
    }
    const tagBtn = e.target.closest("[data-tag-filter]");
    if (tagBtn) {
      const tagName = tagBtn.dataset.tagFilter;
      if (state.selectedTags.has(tagName)) state.selectedTags.delete(tagName);
      else state.selectedTags.add(tagName);
      if (state.specialFilter === "draft") state.specialFilter = "all";
      renderCatalog();
    }
  });

  document.getElementById("tag-logic-btn").addEventListener("click", () => {
    state.tagLogic = state.tagLogic === "and" ? "or" : "and";
    renderCatalog();
  });

  document.getElementById("clear-filters-btn").addEventListener("click", () => {
    state.search = "";
    searchInput.value = "";
    clearSearchBtn.classList.add("hidden");
    state.selectedTags.clear();
    state.specialFilter = "all";
    renderCatalog();
  });

  document.getElementById("view-toggle-btn").addEventListener("click", (e) => {
    state.viewMode = state.viewMode === "grid" ? "list" : "grid";
    e.currentTarget.setAttribute("aria-pressed", String(state.viewMode === "list"));
    e.currentTarget.querySelector("span").textContent = state.viewMode === "grid" ? "列表" : "卡片";
    renderRecipeGrid();
  });

  document.getElementById("add-recipe-inline-btn").addEventListener("click", () => {
    openEditorForRecipe(null);
  });
  document.getElementById("chef-fab-btn").addEventListener("click", () => {
    openEditorForRecipe(null);
  });

  document.getElementById("recipe-list-container").addEventListener("click", async (e) => {
    if (e.target.closest("#empty-seed-btn")) {
      try {
        const res = await api.seedStarters();
        if (res.index) state.index = res.index;
        if (res.sourcing) state.sourcing = res.sourcing;
        if (res.fridge) {
          state.fridge = res.fridge;
          state.fridgeLedgerDirty = true;
        }
        persistLocalSnapshot();
        renderAll();
        showToast("阿咩豹摆上了示例菜、好物与冰箱食材！");
      } catch (err) {
        showToast(err.message);
      }
      return;
    }
    if (e.target.closest("#empty-add-btn")) {
      if (!state.chefMode) {
        state.chefMode = true;
        saveChefMode(true);
        applyChefModeUi();
      }
      openEditorForRecipe(null);
      return;
    }
    if (e.target.closest("#empty-reset-btn")) {
      state.search = "";
      searchInput.value = "";
      clearSearchBtn.classList.add("hidden");
      state.selectedTags.clear();
      state.specialFilter = "all";
      renderAll();
      return;
    }

    const wishBtn = e.target.closest("[data-toggle-wish]");
    if (wishBtn) {
      e.stopPropagation();
      await toggleWishlistItem(wishBtn.dataset.toggleWish);
      return;
    }
    const editBtn = e.target.closest("[data-edit-recipe]");
    if (editBtn) {
      e.stopPropagation();
      openEditorForRecipe(editBtn.dataset.editRecipe);
      return;
    }
    const card = e.target.closest("[data-open-recipe]");
    if (card) {
      openRecipeDetail(card.dataset.openRecipe);
    }
  });

  document.getElementById("wishlist-pane").addEventListener("click", async (e) => {
    if (state.role !== "family") return;
    const jumpShopBtn = e.target.closest("[data-jump-sourcing-shop]");
    if (jumpShopBtn) {
      e.stopPropagation();
      const shopKey = jumpShopBtn.dataset.jumpSourcingShop;
      state.sourcingSearch = "";
      srcSearchInput.value = "";
      srcClearSearchBtn.classList.add("hidden");
      state.sourcingViewMode = "shop";
      state.sourcingFilter = `shop:${shopKey}`;
      switchDesktopTab("sourcing");
      renderAll();
      showToast(`🏪 已为你打开「${shopKey}」凑单好物列表`);
      return;
    }
    const toFridgeBtn = e.target.closest("[data-pantry-to-fridge]");
    if (toFridgeBtn) {
      e.stopPropagation();
      const name = toFridgeBtn.dataset.pantryToFridge || "";
      const rawAmt = toFridgeBtn.dataset.pantryAmount || "";
      const grams = parseWeightToGrams(rawAmt.replace(/^共\s*/, ""));
      openFridgeEditor(null, {
        name,
        grams,
        quantityNote: grams ? "" : rawAmt === "适量" ? "" : rawAmt
      });
      return;
    }
    const customToFridgeBtn = e.target.closest("[data-custom-to-fridge]");
    if (customToFridgeBtn) {
      e.stopPropagation();
      const cid = customToFridgeBtn.dataset.customToFridge;
      const customItem = (state.wishlist.customItems || []).find((x) => x.id === cid);
      if (!customItem) return;
      const parsed = parseCustomItemForFridge(customItem.text, state.sourcing?.items || []);
      openFridgeEditor(null, {
        ...parsed,
        name: parsed.name || customItem.text,
        fromCustomId: customItem.id
      });
      return;
    }
    const openTarget = e.target.closest("[data-open-recipe]");
    if (openTarget) {
      openRecipeDetail(openTarget.dataset.openRecipe);
      return;
    }
    if (e.target.closest("[data-cancel-note]")) {
      state.editingNoteRecipeId = null;
      renderWishlistPane();
      if (!android) maybeSilentRefresh();
      return;
    }
    const editNoteBtn = e.target.closest("[data-edit-note]");
    if (editNoteBtn) {
      state.editingNoteRecipeId = editNoteBtn.dataset.editNote;
      renderWishlistPane();
      const input = document.querySelector(`[data-note-input="${state.editingNoteRecipeId}"]`);
      if (input) input.focus();
      return;
    }
    const quickNoteBtn = e.target.closest("[data-quick-wish-note]");
    if (quickNoteBtn) {
      const id = quickNoteBtn.dataset.quickWishNote;
      const note = quickNoteBtn.dataset.noteVal || "";
      try {
        const res = await api.addWishlist(id, note);
        if (res.wishlist) state.wishlist = res.wishlist;
        state.editingNoteRecipeId = null;
        persistLocalSnapshot();
        renderWishlistPane();
      } catch (err) {
        showToast(err.message);
      }
      return;
    }
    const saveNoteBtn = e.target.closest("[data-save-note]");
    if (saveNoteBtn) {
      const id = saveNoteBtn.dataset.saveNote;
      const input = document.querySelector(`[data-note-input="${id}"]`);
      const note = input ? input.value.trim() : "";
      try {
        const res = await api.addWishlist(id, note);
        if (res.wishlist) state.wishlist = res.wishlist;
        state.editingNoteRecipeId = null;
        persistLocalSnapshot();
        renderWishlistPane();
      } catch (err) {
        showToast(err.message);
      }
      return;
    }
    const cookBtn = e.target.closest("[data-cook-dish]");
    if (cookBtn) {
      await handleCookDish(cookBtn.dataset.cookDish);
      return;
    }
    const removeWishBtn = e.target.closest("[data-remove-wish]");
    if (removeWishBtn) {
      await toggleWishlistItem(removeWishBtn.dataset.removeWish);
      return;
    }
    const removeCustomBtn = e.target.closest("[data-remove-custom]");
    if (removeCustomBtn) {
      e.stopPropagation();
      try {
        const res = await api.mutateCustomItem({
          action: "remove",
          id: removeCustomBtn.dataset.removeCustom
        });
        if (res.wishlist) state.wishlist = res.wishlist;
        persistLocalSnapshot();
        renderWishlistPane();
      } catch (err) {
        showToast(err.message);
      }
      return;
    }
    const customRow = e.target.closest("[data-toggle-custom]");
    if (customRow) {
      try {
        const res = await api.mutateCustomItem({
          action: "toggle",
          checked: !customRow.classList.contains("checked"),
          id: customRow.dataset.toggleCustom
        });
        if (res.wishlist) state.wishlist = res.wishlist;
        persistLocalSnapshot();
        renderWishlistPane();
      } catch (err) {
        showToast(err.message);
      }
      return;
    }
    const pantryRow = e.target.closest("[data-toggle-pantry]");
    if (pantryRow) {
      const key = pantryRow.dataset.togglePantry;
      const nextVal = !Boolean(state.wishlist.checkedIngredients?.[key]);
      queuePantryUpdate(key, nextVal);
    }
  });

  document.getElementById("pending-only-btn").addEventListener("click", () => {
    state.pendingOnly = !state.pendingOnly;
    renderWishlistPane();
  });
  document.getElementById("retry-ingredients-btn").addEventListener("click", ensureWishlistRecipesLoaded);
  document.getElementById("pantry-group-mode-btn").addEventListener("click", () => {
    state.pantryGroupMode = state.pantryGroupMode === "type" ? "channel" : "type";
    renderWishlistPane();
  });

  document.getElementById("copy-pantry-list-btn").addEventListener("click", () => {
    copyPantryListText();
  });

  document.getElementById("pantry-batch-fridge-btn").addEventListener("click", async () => {
    await flushPendingPantryUpdates();
    openPantryToFridgeModal();
  });

  document
    .getElementById("pantry-to-fridge-form")
    .addEventListener("submit", async (e) => {
      e.preventDefault();
      const candidates = state.pantryToFridgeCandidates || [];
      const selected = [];
      const keysToClear = [];
      const customIdsToRemove = [];
      candidates.forEach((c, idx) => {
        const cb = document.querySelector(`[data-ptf-check="${idx}"]`);
        const sel = document.querySelector(`[data-ptf-zone="${idx}"]`);
        const specInput = document.querySelector(`[data-ptf-spec="${idx}"]`);
        if (!cb?.checked) return;
        const specVal = specInput ? specInput.value.trim() : "";
        const parsedGrams = specVal ? parseWeightToGrams(specVal) : null;
        selected.push({
          name: c.name,
          zone: sel?.value || c.zone || "chiller",
          prepType: "raw",
          foodGroup: c.foodGroup,
          grams: parsedGrams,
          quantityNote: parsedGrams ? "" : specVal,
          note: c.note || ""
        });
        if (c.sourceType === "custom" && c.customId) {
          customIdsToRemove.push(c.customId);
        } else if (c.key) {
          keysToClear.push(c.key);
        }
      });

      if (selected.length === 0) {
        showToast("请至少勾选一项要入冰箱的食材");
        return;
      }

      const btn = document.getElementById("pantry-to-fridge-confirm-btn");
      btn.disabled = true;
      btn.textContent = "存入中…";
      try {
        const mergeSameZone = Boolean(
          document.getElementById("pantry-to-fridge-merge-same")?.checked
        );
        const res = await api.createFridgeItemsBatch(selected, { mergeSameZone });
        if (res.fridge) state.fridge = res.fridge;
        const shouldClear = document.getElementById("pantry-to-fridge-clear-checked")?.checked;
        if (shouldClear && (keysToClear.length > 0 || customIdsToRemove.length > 0)) {
          const updates = {};
          for (const k of keysToClear) updates[k] = false;
          const wRes = await api.checkPantry({
            updates: keysToClear.length > 0 ? updates : undefined,
            removeCustomIds: customIdsToRemove.length > 0 ? customIdsToRemove : undefined
          });
          if (wRes.wishlist) state.wishlist = wRes.wishlist;
        }
        persistLocalSnapshot();
        closeModal("pantry-to-fridge-modal");
        renderAll();
        const createdCnt = res.createdCount ?? res.addedCount ?? selected.length;
        const mergedCnt = res.mergedCount || 0;
        const toastMsg =
          mergedCnt > 0 && createdCnt > 0
            ? `🧊 已新增 ${createdCnt} 样，合并累加 ${mergedCnt} 样同温区食材！`
            : mergedCnt > 0
              ? `🧊 已合并累加 ${mergedCnt} 样食材到冰箱现有库存！`
              : `🧊 已将 ${createdCnt} 样食材存入冰箱！`;
        showToast(toastMsg);
      } catch (err) {
        showToast(err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "确认一键存入冰箱";
      }
    });

  document
    .getElementById("clear-checked-pantry-btn")
    .addEventListener("click", async () => {
      if (state.role !== "family") return;
      await flushPendingPantryUpdates();
      try {
        const res = await api.clearAllCheckedPantry();
        if (res.wishlist) state.wishlist = res.wishlist;
        persistLocalSnapshot();
        renderWishlistPane();
      } catch (err) {
        showToast(err.message);
      }
    });

  document.getElementById("custom-item-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (state.role !== "family") return;
    const input = document.getElementById("custom-item-input");
    const text = input.value.trim();
    if (!text) return;
    input.value = "";
    try {
      const res = await api.mutateCustomItem({ action: "add", text });
      if (res.wishlist) state.wishlist = res.wishlist;
      persistLocalSnapshot();
      renderWishlistPane();
    } catch (err) {
      if (!input.value) input.value = text;
      showToast(err.message);
    }
  });

  // Sourcing pane events
  const srcSearchInput = document.getElementById("sourcing-search-input");
  const srcClearSearchBtn = document.getElementById("sourcing-clear-search-btn");
  srcSearchInput.addEventListener("input", () => {
    state.sourcingSearch = srcSearchInput.value;
    srcClearSearchBtn.classList.toggle("hidden", !state.sourcingSearch);
    clearTimeout(sourcingSearchDebounceTimer);
    sourcingSearchDebounceTimer = setTimeout(() => {
      renderSourcingView();
    }, 120);
  });
  srcClearSearchBtn.addEventListener("click", () => {
    clearTimeout(sourcingSearchDebounceTimer);
    state.sourcingSearch = "";
    srcSearchInput.value = "";
    srcClearSearchBtn.classList.add("hidden");
    renderSourcingView();
  });

  document.querySelectorAll("[data-src-view]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const view = btn.dataset.srcView;
      state.sourcingViewMode =
        view === "shop" ? "shop" : view === "channel" ? "channel" : "card";
      renderSourcingView();
    });
  });

  document.getElementById("sourcing-filter-list").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-src-filter]");
    if (!btn) return;
    const val = btn.dataset.srcFilter;
    state.sourcingFilter = state.sourcingFilter === val && val !== "all" ? "all" : val;
    renderSourcingView();
  });

  document.getElementById("sourcing-clear-filters-btn").addEventListener("click", () => {
    state.sourcingSearch = "";
    srcSearchInput.value = "";
    srcClearSearchBtn.classList.add("hidden");
    state.sourcingFilter = "all";
    renderSourcingView();
  });

  document.getElementById("add-sourcing-btn").addEventListener("click", () => {
    openSourcingEditor(null);
  });

  document.getElementById("sourcing-list-container").addEventListener("click", async (e) => {
    if (e.target.closest("#empty-add-sourcing-btn")) {
      openSourcingEditor(null);
      return;
    }
    if (e.target.closest("#empty-reset-sourcing-btn")) {
      state.sourcingSearch = "";
      srcSearchInput.value = "";
      srcClearSearchBtn.classList.add("hidden");
      state.sourcingFilter = "all";
      renderSourcingView();
      return;
    }

    const filterInCardBtn = e.target.closest("[data-src-filter]");
    if (filterInCardBtn) {
      const val = filterInCardBtn.dataset.srcFilter;
      state.sourcingFilter = state.sourcingFilter === val ? "all" : val;
      renderSourcingView();
      return;
    }

    const bundleBtn = e.target.closest("[data-open-shop-bundle]");
    if (bundleBtn) {
      const shopKey = bundleBtn.dataset.openShopBundle;
      state.sourcingViewMode = "shop";
      state.sourcingFilter = `shop:${shopKey}`;
      renderSourcingView();
      return;
    }

    const copyBundleBtn = e.target.closest("[data-copy-shop-bundle]");
    if (copyBundleBtn) {
      const groupKey = copyBundleBtn.dataset.copyShopBundle;
      const mode = state.sourcingViewMode === "channel" ? "channel" : "shop";
      const groups = groupSourcingByShop(getFilteredSourcingItems(), mode);
      const grp = groups.find((g) => g.key === groupKey);
      if (!grp) return;
      const lines = [
        `🏪 ${grp.title} 凑单好物清单（${grp.items.length} 件）`,
        ...grp.items.map((item) => {
          const parts = [
            `- ${item.name}`,
            item.priceNote ? `(${item.priceNote})` : "",
            item.note ? `· ${item.note}` : "",
            item.linkOrCode ? `[${item.linkOrCode}]` : ""
          ].filter(Boolean);
          return parts.join(" ");
        })
      ];
      await copyText(lines.join("\n"), `📋 已复制「${grp.title}」凑单清单`);
      return;
    }

    const toPantryBtn = e.target.closest("[data-src-to-pantry]");
    if (toPantryBtn) {
      if (state.role !== "family") return;
      const id = toPantryBtn.dataset.srcToPantry;
      const item = (state.sourcing?.items || []).find((x) => x.id === id);
      if (!item) return;
      const suffix = [item.channel, item.shopOrBrand].filter(Boolean).join("·");
      const text = (suffix ? `${item.name}（${suffix}）` : item.name).slice(0, 60);
      try {
        const res = await api.mutateCustomItem({ action: "add", text });
        if (res.wishlist) state.wishlist = res.wishlist;
        persistLocalSnapshot();
        renderAll();
        showToast(`🧺 已把「${item.name}」加入顺便买清单`);
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    const copyBtn = e.target.closest("[data-copy-sourcing]");
    if (copyBtn) {
      const id = copyBtn.dataset.copySourcing;
      const item = (state.sourcing?.items || []).find((x) => x.id === id);
      if (!item) return;
      const summaryText = [
        item.name,
        item.channel ? `渠道：${item.channel}` : "",
        item.shopOrBrand ? `店铺/品牌：${item.shopOrBrand}` : "",
        item.priceNote ? `参考价：${item.priceNote}` : "",
        item.linkOrCode ? `链接/口令：${item.linkOrCode}` : ""
      ]
        .filter(Boolean)
        .join(" | ");
      await copyText(summaryText, "已复制好物渠道信息");
      return;
    }

    const searchRecipeBtn = e.target.closest("[data-search-recipe-from-src]");
    if (searchRecipeBtn) {
      const kw = searchRecipeBtn.dataset.searchRecipeFromSrc;
      state.search = kw;
      searchInput.value = kw;
      clearSearchBtn.classList.remove("hidden");
      switchDesktopTab("recipes");
      renderAll();
      showToast(`已帮你筛选用到「${kw}」的菜谱`);
      return;
    }

    const editBtn = e.target.closest("[data-edit-sourcing]");
    if (editBtn) {
      const id = editBtn.dataset.editSourcing;
      const item = (state.sourcing?.items || []).find((x) => x.id === id);
      if (item) openSourcingEditor(item);
      return;
    }

    const delBtn = e.target.closest("[data-delete-sourcing]");
    if (delBtn) {
      const id = delBtn.dataset.deleteSourcing;
      if (!window.confirm("确定要删除这条买菜好物渠道记录吗？")) return;
      try {
        const res = await api.deleteSourcing(id);
        if (res.sourcing) state.sourcing = res.sourcing;
        persistLocalSnapshot();
        renderAll();
        showToast("已移除该好物渠道记录");
      } catch (err) {
        showToast(err.message);
      }
    }
  });

  // Sourcing editor modal events
  bindFoodPicker("fridge");
  bindFoodPicker("sourcing");
  const sourcingForm = document.getElementById("sourcing-editor-form");
  sourcingForm.addEventListener("input", (e) => {
    if (e.target.id === "sourcing-name") renderFoodPicker("sourcing");
    state.sourcingEditor.dirty = true;
  });
  document.getElementById("sourcing-tags-picker").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-sourcing-tag]");
    if (!btn) return;
    const tag = btn.dataset.sourcingTag;
    if (state.sourcingEditor.tags.has(tag)) state.sourcingEditor.tags.delete(tag);
    else state.sourcingEditor.tags.add(tag);
    state.sourcingEditor.dirty = true;
    renderSourcingTagsPicker();
  });
  document.getElementById("sourcing-add-tag-btn").addEventListener("click", () => {
    const input = document.getElementById("sourcing-new-tag-input");
    const tag = input.value.trim().slice(0, 20);
    if (!tag) return;
    state.sourcingEditor.tags.add(tag);
    state.sourcingEditor.dirty = true;
    input.value = "";
    renderSourcingTagsPicker();
  });
  sourcingForm.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.id === "sourcing-new-tag-input") {
      e.preventDefault();
      document.getElementById("sourcing-add-tag-btn").click();
    }
  });
  document.getElementById("sourcing-category-picker").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-src-cat]");
    if (!btn) return;
    state.sourcingEditor.category = btn.dataset.srcCat;
    state.sourcingEditor.dirty = true;
    renderSourcingPickerStates();
  });
  document.getElementById("sourcing-rating-picker").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-src-rating]");
    if (!btn) return;
    state.sourcingEditor.rating = btn.dataset.srcRating;
    state.sourcingEditor.dirty = true;
    renderSourcingPickerStates();
  });
  document.getElementById("quick-channel-chips").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-pick-channel]");
    if (!btn) return;
    document.getElementById("sourcing-channel").value = btn.dataset.pickChannel;
    state.sourcingEditor.dirty = true;
  });
  sourcingForm.addEventListener("submit", (e) => {
    e.preventDefault();
    saveSourcingForm();
  });

  // Fridge pane & modal events
  const frgSearchInput = document.getElementById("fridge-search-input");
  const frgClearSearchBtn = document.getElementById("fridge-clear-search-btn");
  frgSearchInput.addEventListener("input", () => {
    state.fridgeSearch = frgSearchInput.value;
    frgClearSearchBtn.classList.toggle("hidden", !state.fridgeSearch);
    clearTimeout(fridgeSearchDebounceTimer);
    fridgeSearchDebounceTimer = setTimeout(() => {
      renderFridgeView();
    }, 120);
  });
  frgClearSearchBtn.addEventListener("click", () => {
    clearTimeout(fridgeSearchDebounceTimer);
    state.fridgeSearch = "";
    frgSearchInput.value = "";
    frgClearSearchBtn.classList.add("hidden");
    renderFridgeView();
  });

  document.getElementById("add-fridge-btn").addEventListener("click", () => {
    openFridgeEditor(null);
  });

  document.getElementById("fridge-clear-filters-btn").addEventListener("click", () => {
    state.fridgeSearch = "";
    frgSearchInput.value = "";
    frgClearSearchBtn.classList.add("hidden");
    state.fridgeFilter = "all";
    renderFridgeView();
  });

  document.getElementById("fridge-group-zone-btn")?.addEventListener("click", () => {
    state.fridgeGroupByZone = !state.fridgeGroupByZone;
    saveFridgePrefs();
    renderFridgeView();
  });

  document.getElementById("fridge-view-mode-btn")?.addEventListener("click", () => {
    state.fridgeViewMode = state.fridgeViewMode === "compact" ? "card" : "compact";
    saveFridgePrefs();
    renderFridgeView();
  });

  const ledgerSearchInput = document.getElementById("fridge-ledger-search");
  if (ledgerSearchInput) {
    ledgerSearchInput.addEventListener("input", () => {
      state.fridgeLedgerSearch = ledgerSearchInput.value;
      state.fridgeLedgerPage = 0;
      clearTimeout(fridgeLedgerSearchDebounceTimer);
      fridgeLedgerSearchDebounceTimer = setTimeout(() => {
        loadFridgeLedger();
      }, 220);
    });
  }

  document.getElementById("fridge-pane").addEventListener("click", async (e) => {
    if (state.role !== "family") return;

    const subtabBtn = e.target.closest("[data-fridge-subtab]");
    if (subtabBtn) {
      state.fridgeSubtab = subtabBtn.dataset.fridgeSubtab === "stats" ? "stats" : "stock";
      renderFridgeView();
      return;
    }

    const collapseZoneBtn = e.target.closest("[data-toggle-zone-collapse]");
    if (collapseZoneBtn) {
      const zKey = collapseZoneBtn.dataset.toggleZoneCollapse;
      if (state.collapsedFridgeZones.has(zKey)) {
        state.collapsedFridgeZones.delete(zKey);
      } else {
        state.collapsedFridgeZones.add(zKey);
      }
      saveFridgePrefs();
      renderFridgeView();
      return;
    }

    const filterBtn = e.target.closest("[data-frg-filter]");
    if (filterBtn) {
      const val = filterBtn.dataset.frgFilter;
      state.fridgeFilter = state.fridgeFilter === val && val !== "all" ? "all" : val;
      renderFridgeView();
      return;
    }

    if (e.target.closest("#empty-add-fridge-btn")) {
      openFridgeEditor(null);
      return;
    }
    if (e.target.closest("#empty-reset-fridge-btn")) {
      state.fridgeSearch = "";
      frgSearchInput.value = "";
      frgClearSearchBtn.classList.add("hidden");
      state.fridgeFilter = "all";
      renderFridgeView();
      return;
    }

    const eatAllBtn = e.target.closest("[data-frg-eat-all]");
    if (eatAllBtn) {
      const id = eatAllBtn.dataset.frgEatAll;
      const item = (state.fridge?.items || []).find((x) => x.id === id);
      if (!item) return;
      queueOptimisticFridgeEatAll(item);
      return;
    }

    const discardAllBtn = e.target.closest("[data-frg-discard-all]");
    if (discardAllBtn) {
      const id = discardAllBtn.dataset.frgDiscardAll;
      const item = (state.fridge?.items || []).find((x) => x.id === id);
      if (!item) return;
      if (!window.confirm(`确定要把「${item.name}」标记为坏掉丢弃吗？\n它会保留在历史记录里并计入浪费率统计。`)) {
        return;
      }
      const snapshot = structuredClone(item);
      state.fridge.items = (state.fridge?.items || []).filter((x) => x.id !== id);
      state.fridgeLedgerDirty = true;
      persistLocalSnapshot();
      renderAll();
      showToast(`已记录丢弃「${item.name}」`);
      try {
        const res = await api.consumeFridgeItem({ id, action: "discard", clearAll: true });
        if (res.fridge) {
          const pendingIds = new Set(pendingFridgeConsumes.map((p) => p.id));
          state.fridge = {
            ...res.fridge,
            items: (res.fridge.items || []).filter((x) => !pendingIds.has(x.id))
          };
          persistLocalSnapshot();
          renderAll();
        }
      } catch (err) {
        const currentIds = new Set((state.fridge?.items || []).map((x) => x.id));
        if (!currentIds.has(id)) {
          state.fridge.items = [snapshot, ...(state.fridge?.items || [])];
          persistLocalSnapshot();
          renderAll();
        }
        showToast(err.message);
      }
      return;
    }

    const consumeBtn = e.target.closest("[data-frg-consume]");
    if (consumeBtn) {
      openFridgeConsumeModal(consumeBtn.dataset.frgConsume, "eat");
      return;
    }

    const findRecipeBtn = e.target.closest("[data-frg-find-recipe]");
    if (findRecipeBtn) {
      const kw = findRecipeBtn.dataset.frgFindRecipe;
      state.search = kw;
      searchInput.value = kw;
      clearSearchBtn.classList.remove("hidden");
      switchDesktopTab("recipes");
      renderAll();
      showToast(`已帮你筛选可用到「${kw}」的菜谱`);
      return;
    }

    const editBtn = e.target.closest("[data-frg-edit]");
    if (editBtn) {
      const item = (state.fridge?.items || []).find((x) => x.id === editBtn.dataset.frgEdit);
      if (item) openFridgeEditor(item);
      return;
    }

    const statsDaysBtn = e.target.closest("[data-stats-days]");
    if (statsDaysBtn) {
      state.fridgeStatsDays = Number(statsDaysBtn.dataset.statsDays);
      state.fridgeLedgerPage = 0;
      state.fridgeLedgerDirty = true;
      renderFridgeView();
      return;
    }

    if (e.target.closest("#fridge-logs-collapse-btn")) {
      state.fridgeLedgerCollapsed = !state.fridgeLedgerCollapsed;
      renderFridgeStatsView();
      return;
    }

    const ledgerActionBtn = e.target.closest("[data-ledger-action]");
    if (ledgerActionBtn) {
      const nextAct = ledgerActionBtn.dataset.ledgerAction;
      if (nextAct !== state.fridgeLedgerAction) {
        state.fridgeLedgerAction = nextAct;
        state.fridgeLedgerPage = 0;
        loadFridgeLedger();
      }
      return;
    }

    const pageBtn = e.target.closest("[data-ledger-page]");
    if (pageBtn && !pageBtn.disabled) {
      const dir = pageBtn.dataset.ledgerPage;
      if (dir === "prev" && state.fridgeLedgerPage > 0) {
        state.fridgeLedgerPage -= 1;
        loadFridgeLedger();
      } else if (dir === "next" && state.fridgeLedgerData?.logsPage?.hasMore) {
        state.fridgeLedgerPage += 1;
        loadFridgeLedger();
      }
      return;
    }

    const undoLogBtn = e.target.closest("[data-frg-undo-log]");
    if (undoLogBtn) {
      try {
        const res = await api.undoFridgeLog(undoLogBtn.dataset.frgUndoLog);
        if (res.fridge) {
          const pendingIds = new Set(pendingFridgeConsumes.map((p) => p.id));
          state.fridge = {
            ...res.fridge,
            items: (res.fridge.items || []).filter((x) => !pendingIds.has(x.id))
          };
        }
        state.fridgeLedgerDirty = true;
        persistLocalSnapshot();
        renderAll();
        await loadFridgeLedger();
        showToast("↩️ 已撤销记录并恢复回冰箱库存");
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    const rebuyBtn = e.target.closest("[data-frg-rebuy]");
    if (rebuyBtn) {
      const log = (state.fridgeLedgerData?.logsPage?.items || []).find(
        (l) => l.id === rebuyBtn.dataset.frgRebuy
      );
      if (log) {
        openFridgeEditor(null, {
          name: log.name,
          iconId: log.iconId,
          zone: log.zone,
          prepType: log.prepType,
          foodGroup: log.foodGroup,
          grams: log.grams,
          quantityNote: log.quantityNote
        });
      }
      return;
    }

    const delLogBtn = e.target.closest("[data-frg-del-log]");
    if (delLogBtn) {
      if (!window.confirm("确定彻底删除这条历史流水吗？删除后将不再计入 7天/30天/1年 统计。")) {
        return;
      }
      try {
        await api.deleteFridgeLog(delLogBtn.dataset.frgDelLog);
        state.fridgeLedgerDirty = true;
        await loadFridgeLedger();
        showToast("已删除该条历史流水");
      } catch (err) {
        showToast(err.message);
      }
    }
  });

  // Fridge editor modal events
  const fridgeForm = document.getElementById("fridge-editor-form");
  const syncFridgeDefaultFreshDays = () => {
    if (state.fridgeEditor.freshManual) return;
    const name = document.getElementById("fridge-name").value.trim();
    const d = getDefaultFreshDays(
      state.fridgeEditor.zone,
      state.fridgeEditor.foodGroup,
      state.fridgeEditor.prepType,
      name
    );
    document.getElementById("fridge-fresh-days").value = String(d);
  };

  fridgeForm.addEventListener("input", (e) => {
    state.fridgeEditor.dirty = true;
    if (e.target.id === "fridge-name") {
      if (!state.fridgeEditor.groupManual) {
        state.fridgeEditor.foodGroup = inferFoodGroup(
          e.target.value,
          state.fridgeEditor.prepType
        );
        renderFridgeEditorPickers();
      } else {
        renderFoodPicker("fridge");
      }
      syncFridgeDefaultFreshDays();
      updateFridgeMergeHint();
    } else if (e.target.id === "fridge-weight-input") {
      updateFridgeWeightPreview();
    } else if (e.target.id === "fridge-fresh-days") {
      state.fridgeEditor.freshManual = Boolean(e.target.value.trim());
    }
  });

  document.getElementById("fridge-merge-hint")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-frg-toggle-merge]");
    if (!btn) return;
    const targetId = btn.dataset.frgToggleMerge;
    state.fridgeEditor.mergeIntoId =
      state.fridgeEditor.mergeIntoId === targetId ? null : targetId;
    updateFridgeMergeHint();
  });

  document.getElementById("fridge-zone-picker").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-frg-zone]");
    if (!btn) return;
    state.fridgeEditor.zone = btn.dataset.frgZone;
    state.fridgeEditor.dirty = true;
    renderFridgeEditorPickers();
    syncFridgeDefaultFreshDays();
    updateFridgeMergeHint();
  });

  document.getElementById("fridge-prep-picker").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-frg-prep]");
    if (!btn) return;
    state.fridgeEditor.prepType = btn.dataset.frgPrep;
    if (!state.fridgeEditor.groupManual) {
      state.fridgeEditor.foodGroup = inferFoodGroup(
        document.getElementById("fridge-name").value,
        state.fridgeEditor.prepType
      );
    }
    state.fridgeEditor.dirty = true;
    renderFridgeEditorPickers();
    syncFridgeDefaultFreshDays();
    updateFridgeMergeHint();
  });

  document.getElementById("fridge-group-picker").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-frg-group]");
    if (!btn) return;
    state.fridgeEditor.foodGroup = btn.dataset.frgGroup;
    state.fridgeEditor.groupManual = true;
    state.fridgeEditor.dirty = true;
    renderFridgeEditorPickers();
    syncFridgeDefaultFreshDays();
  });

  document.getElementById("fridge-quick-dates").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-quick-days]");
    if (!btn) return;
    const daysAgo = Number(btn.dataset.quickDays || 0);
    document.getElementById("fridge-stored-date").value = toLocalDateStr(
      new Date(Date.now() - daysAgo * 86_400_000)
    );
    state.fridgeEditor.dirty = true;
  });

  document.getElementById("delete-fridge-item-btn").addEventListener("click", async () => {
    const id = state.fridgeEditor.id;
    if (!id) return;
    if (!window.confirm("确定彻底删除这条误录食材吗？（不计入食用或丢弃统计）")) return;
    try {
      const res = await api.deleteFridgeItem(id);
      if (res.fridge) state.fridge = res.fridge;
      state.fridgeEditor.dirty = false;
      persistLocalSnapshot();
      closeModal("fridge-editor-modal");
      renderAll();
      showToast("已删除该条误录食材");
    } catch (err) {
      showToast(err.message);
    }
  });

  fridgeForm.addEventListener("submit", (e) => {
    e.preventDefault();
    saveFridgeForm();
  });

  // Fridge consume modal events
  document.getElementById("fridge-consume-action-picker").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-consume-action]");
    if (!btn) return;
    state.fridgeConsume.action = btn.dataset.consumeAction === "discard" ? "discard" : "eat";
    document.querySelectorAll("[data-consume-action]").forEach((el) => {
      el.classList.toggle("active", el.dataset.consumeAction === state.fridgeConsume.action);
    });
  });

  document.getElementById("fridge-consume-ratios").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-consume-grams]");
    if (!btn) return;
    const g = btn.dataset.consumeGrams;
    document.getElementById("fridge-consume-weight").value = g ? `${g}g` : "";
    updateFridgeConsumePreview();
  });

  document
    .getElementById("fridge-consume-weight")
    .addEventListener("input", updateFridgeConsumePreview);

  document.getElementById("fridge-consume-form").addEventListener("submit", (e) => {
    e.preventDefault();
    saveFridgeConsumeForm();
  });

  // Cook deduct modal events
  document.getElementById("cook-deduct-skip-btn").addEventListener("click", () => {
    closeModal("cook-deduct-modal");
    showCelebration(
      "happyFed",
      "投喂阿咩豹成功 +1！",
      "热腾腾的一餐做好啦，今天也辛苦大厨～"
    );
  });

  document.getElementById("cook-deduct-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const entries = [];
    for (const { item } of state.cookDeduct.matches || []) {
      const cb = document.querySelector(`[data-deduct-check="${item.id}"]`);
      const sel = document.querySelector(`[data-deduct-select="${item.id}"]`);
      if (!cb?.checked) continue;
      const val = sel?.value || "ALL";
      if (val === "ALL") {
        entries.push({ id: item.id, action: "eat", clearAll: true });
      } else {
        const g = Number(val);
        entries.push({
          id: item.id,
          action: "eat",
          grams: Number.isFinite(g) && g > 0 ? g : null,
          clearAll: !(Number.isFinite(g) && g > 0)
        });
      }
    }

    const btn = document.getElementById("cook-deduct-confirm-btn");
    btn.disabled = true;
    try {
      if (entries.length > 0) {
        const res = await api.consumeFridgeBatch(entries, state.cookDeduct.recipeTitle);
        if (res.fridge) state.fridge = res.fridge;
        state.fridgeLedgerDirty = true;
        persistLocalSnapshot();
        renderAll();
      }
      closeModal("cook-deduct-modal");
      showCelebration(
        "happyFed",
        "投喂阿咩豹成功 +1！",
        entries.length > 0
          ? `做菜打卡 + 扣减 ${entries.length} 样冰箱库存并记账完成～`
          : "热腾腾的一餐做好啦，今天也辛苦大厨～"
      );
    } catch (err) {
      showToast(err.message);
    } finally {
      btn.disabled = false;
    }
  });

  // Recipe detail modal events
  document.getElementById("recipe-detail-content").addEventListener("click", async (e) => {
    if (e.target.closest("#detail-wakelock-btn")) {
      if (wakeLockCtrl.state.active) {
        await wakeLockCtrl.release();
        showToast("已关闭做菜常亮");
      } else {
        wakeLockCtrl.setWanted(true);
        const ok = await wakeLockCtrl.acquire();
        showToast(ok ? "已开启做菜屏幕常亮 💡" : "当前环境暂时无法锁定屏幕常亮");
      }
      return;
    }

    const scaleBtn = e.target.closest("[data-detail-scale]");
    if (scaleBtn) {
      const nextScale = Number(scaleBtn.dataset.detailScale);
      if (Number.isFinite(nextScale) && nextScale > 0) {
        state.detailScale = nextScale;
        const rec = state.recipeCache.get(state.currentDetailId);
        if (rec) renderRecipeDetailContent(rec);
      }
      return;
    }

    const shareBtn = e.target.closest("[data-detail-share]");
    if (shareBtn) {
      const id = shareBtn.dataset.detailShare;
      const rec = state.recipeCache.get(id);
      if (!rec) return;
      const ingredients = (items) => (items || [])
        .map((m) => `${m.name}${m.amount ? ` ${m.amount}` : ""}`)
        .join("、");
      const mains = ingredients(rec.mainIngredients);
      const summary = `🦭 阿咩豹推荐菜谱：${rec.title}${
        mains ? `\n主料：${mains}` : ""
      }`;
      if (android) {
        const text = [
          summary,
          rec.seasonings?.length && `调料：${ingredients(rec.seasonings)}`,
          ...(rec.steps || []).map((step, i) => `${i + 1}. ${step}`),
          rec.tips && `小贴士：${rec.tips}`
        ].filter(Boolean).join("\n");
        try {
          android.shareText(text);
        } catch {
          await copyText(text, "已复制菜谱");
        }
      } else {
        const shareUrl = `${location.origin}${location.pathname}#recipe/${encodeURIComponent(id)}`;
        await copyText(`${summary}\n直达链接：${shareUrl}`, "🔗 已复制菜谱分享链接与用料摘要", shareUrl);
      }
      return;
    }

    const timerBtn = e.target.closest("[data-start-timer]");
    if (timerBtn) {
      e.stopPropagation();
      const seconds = Number(timerBtn.dataset.startTimer);
      const label = timerBtn.dataset.timerLabel || "倒计时";
      const rec = state.recipeCache.get(state.currentDetailId);
      cookingTimers.addTimer({
        recipeId: state.currentDetailId || "",
        recipeTitle: rec?.title || "做菜中",
        label,
        seconds
      });
      showToast(`⏱️ 已开启倒计时：${label}`);
      return;
    }

    const resetStepsBtn = e.target.closest("[data-reset-steps]");
    if (resetStepsBtn) {
      const id = resetStepsBtn.dataset.resetSteps;
      clearDoneSteps(id);
      const rec = state.recipeCache.get(id);
      if (rec) renderRecipeDetailContent(rec);
      return;
    }

    const srcJumpBtn = e.target.closest("[data-jump-sourcing]");
    if (srcJumpBtn) {
      const id = srcJumpBtn.dataset.jumpSourcing;
      const item = (state.sourcing?.items || []).find((x) => x.id === id);
      closeModal("recipe-detail-modal");
      if (item) {
        state.sourcingSearch = item.name;
        srcSearchInput.value = item.name;
        srcClearSearchBtn.classList.remove("hidden");
        state.sourcingFilter = "all";
        state.sourcingViewMode = "card";
        switchDesktopTab("sourcing");
        renderAll();
        showToast(
          `📍 ${item.name}：${[item.channel, item.shopOrBrand].filter(Boolean).join(" · ")}`
        );
      }
      return;
    }

    const wishBtn = e.target.closest("[data-detail-wish]");
    if (wishBtn) {
      await toggleWishlistItem(wishBtn.dataset.detailWish);
      return;
    }
    const editBtn = e.target.closest("[data-detail-edit]");
    if (editBtn) {
      closeModal("recipe-detail-modal");
      openEditorForRecipe(editBtn.dataset.detailEdit);
      return;
    }
    const delBtn = e.target.closest("[data-detail-delete]");
    if (delBtn) {
      const id = delBtn.dataset.detailDelete;
      if (!window.confirm("确定要删除这道菜谱吗？删除后照片和做法都会一起移除。")) {
        return;
      }
      try {
        const res = await api.deleteRecipe(id);
        state.recipeCache.delete(id);
        clearDoneSteps(id);
        if (res.index) state.index = res.index;
        if (res.wishlist) state.wishlist = res.wishlist;
        persistLocalSnapshot();
        closeModal("recipe-detail-modal");
        renderAll();
        showToast("已删除菜谱");
      } catch (err) {
        showToast(err.message);
      }
      return;
    }
    const ingBtn = e.target.closest("[data-search-ing]");
    if (ingBtn) {
      const ing = ingBtn.dataset.searchIng;
      closeModal("recipe-detail-modal");
      state.search = ing;
      searchInput.value = ing;
      clearSearchBtn.classList.remove("hidden");
      switchMobileTab("catalog");
      renderAll();
      showToast(`已帮你筛选包含「${ing}」的菜谱`);
      return;
    }
    const stepItem = e.target.closest("[data-toggle-step]");
    if (stepItem && state.currentDetailId) {
      const idx = Number(stepItem.dataset.toggleStep);
      const nextSet = toggleDoneStep(state.currentDetailId, idx);
      stepItem.classList.toggle("done", nextSet.has(idx));
      const rec = state.recipeCache.get(state.currentDetailId);
      if (rec) {
        renderRecipeDetailContent(rec);
      }
    }
  });

  async function handleRecipePhotoFile(file) {
    if (!file || !file.type.startsWith("image/")) {
      showToast("请选择有效的图片文件哦～");
      return;
    }
    const sizeInfo = document.getElementById("photo-size-info");
    sizeInfo.textContent = "正在压缩图片…";
    try {
      const compressed = await compressImageFile(file);
      state.editor.imageBase64 = compressed.base64;
      state.editor.imageExt = compressed.ext;
      state.editor.removeImage = false;
      state.editor.dirty = true;
      renderEditorPhotoPreview(compressed.dataUrl);
      sizeInfo.textContent = `已优化 (${compressed.ext.toUpperCase()})：${formatBytes(
        compressed.originalBytes
      )} → ${formatBytes(compressed.compressedBytes)}`;
    } catch (err) {
      sizeInfo.textContent = err.message;
    }
  }

  const coverToggle = document.getElementById("choose-cover-btn");
  coverToggle.addEventListener("click", () => {
    setCoverPickerOpen(coverToggle.getAttribute("aria-expanded") !== "true");
  });
  function selectCover(coverId) {
    state.editor.dirty = true;
    state.editor.coverId = coverId;
    setCoverPickerOpen(false);
    updateCoverPreview();
    coverToggle.focus({ preventScroll: true });
  }
  document.getElementById("cover-options").addEventListener("click", (e) => {
    const id = e.target.closest("[data-cover-id]")?.dataset.coverId;
    if (isCoverId(id)) selectCover(id);
  });
  document.getElementById("auto-cover-btn").addEventListener("click", () => selectCover(null));
  const photoArea = document.getElementById("photo-preview-area");
  photoArea.addEventListener("click", () => {
    document.getElementById("recipe-photo-input").click();
  });
  photoArea.addEventListener("dragover", (e) => {
    e.preventDefault();
    photoArea.classList.add("drag-over");
  });
  photoArea.addEventListener("dragleave", () => {
    photoArea.classList.remove("drag-over");
  });
  photoArea.addEventListener("drop", (e) => {
    e.preventDefault();
    photoArea.classList.remove("drag-over");
    const file = e.dataTransfer?.files?.[0];
    if (file) handleRecipePhotoFile(file);
  });

  document.addEventListener("paste", (e) => {
    const editorModal = document.getElementById("recipe-editor-modal");
    if (!editorModal || editorModal.classList.contains("hidden")) return;
    const items = Array.from(e.clipboardData?.items || []);
    const imgItem = items.find((it) => it.kind === "file" && it.type.startsWith("image/"));
    if (imgItem) {
      const file = imgItem.getAsFile();
      if (file) {
        e.preventDefault();
        handleRecipePhotoFile(file);
        showToast("📷 已粘贴剪贴板图片并自动压缩");
      }
    }
  });

  document.getElementById("recipe-photo-input").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (file) await handleRecipePhotoFile(file);
  });

  document.getElementById("toggle-smart-recipe-paste").addEventListener("click", (e) => {
    const box = document.getElementById("smart-recipe-paste-box");
    const willShow = box.classList.contains("hidden");
    box.classList.toggle("hidden", !willShow);
    e.currentTarget.textContent = willShow ? "收起" : "展开粘贴";
  });

  document.getElementById("apply-smart-recipe-paste").addEventListener("click", () => {
    const textarea = document.getElementById("smart-recipe-paste-textarea");
    const raw = textarea.value.trim();
    if (!raw) {
      showToast("先贴一段菜谱文字再拆解哦～");
      return;
    }
    const parsed = parseFullRecipeText(raw);
    const titleInput = document.getElementById("editor-title");
    if (parsed.title && !titleInput.value.trim()) {
      titleInput.value = parsed.title;
      updateCoverPreview();
    }
    if (parsed.mainIngredients.length > 0) {
      const existingMains = state.editor.mainIngredients.filter(
        (i) => i.name.trim() || i.amount.trim()
      );
      state.editor.mainIngredients = [...existingMains, ...parsed.mainIngredients];
      renderEditorIngredients("main");
    }
    if (parsed.seasonings.length > 0) {
      const existingSeas = state.editor.seasonings.filter(
        (i) => i.name.trim() || i.amount.trim()
      );
      state.editor.seasonings = [...existingSeas, ...parsed.seasonings];
      renderEditorIngredients("seasoning");
    }
    if (parsed.steps.length > 0) {
      const existingSteps = state.editor.steps.filter((s) => s.trim());
      state.editor.steps = [...existingSteps, ...parsed.steps];
      renderEditorSteps();
    }
    if (parsed.tips) {
      const tipsInput = document.getElementById("editor-tips");
      tipsInput.value = tipsInput.value.trim()
        ? `${tipsInput.value.trim()}\n${parsed.tips}`
        : parsed.tips;
    }
    state.editor.dirty = true;
    textarea.value = "";
    document.getElementById("smart-recipe-paste-box").classList.add("hidden");
    document.getElementById("toggle-smart-recipe-paste").textContent = "展开粘贴";
    showToast(
      `✨ 已识别 ${parsed.mainIngredients.length} 项主料、${parsed.seasonings.length} 项调料、${parsed.steps.length} 步做法`
    );
  });

  document.getElementById("remove-photo-btn").addEventListener("click", () => {
    state.editor.imageBase64 = null;
    state.editor.removeImage = true;
    state.editor.dirty = true;
    document.getElementById("recipe-photo-input").value = "";
    document.getElementById("photo-size-info").textContent = "保存后将移除原照片";
    renderEditorPhotoPreview(null);
  });

  document.getElementById("editor-tags-picker").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-editor-tag]");
    if (!btn) return;
    const name = btn.dataset.editorTag;
    if (state.editor.tags.has(name)) state.editor.tags.delete(name);
    else state.editor.tags.add(name);
    state.editor.dirty = true;
    renderEditorTagsPicker();
  });

  document.getElementById("editor-add-tag-btn").addEventListener("click", () => {
    const input = document.getElementById("editor-new-tag-input");
    const name = input.value.trim();
    if (!name) return;
    state.editor.tags.add(name);
    state.editor.dirty = true;
    input.value = "";
    renderEditorTagsPicker();
  });

  const editorForm = document.getElementById("recipe-editor-form");
  editorForm.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    if (e.target.id === "editor-new-tag-input") {
      e.preventDefault();
      document.getElementById("editor-add-tag-btn").click();
      return;
    }
    if (e.target.dataset.ingKind) {
      e.preventDefault();
      const kind = e.target.dataset.ingKind;
      const idx = Number(e.target.dataset.ingIdx);
      const list = kind === "main" ? state.editor.mainIngredients : state.editor.seasonings;
      if (e.target.dataset.ingField === "name") {
        const amtInput = editorForm.querySelector(
          `[data-ing-kind="${kind}"][data-ing-idx="${idx}"][data-ing-field="amount"]`
        );
        if (amtInput) amtInput.focus();
      } else if (idx === list.length - 1) {
        list.push({ name: "", amount: "" });
        state.editor.dirty = true;
        renderEditorIngredients(kind);
        const nextName = editorForm.querySelector(
          `[data-ing-kind="${kind}"][data-ing-idx="${idx + 1}"][data-ing-field="name"]`
        );
        if (nextName) nextName.focus();
      }
    }
  });
  editorForm.addEventListener("input", (e) => {
    state.editor.dirty = true;
    if (e.target.id === "editor-title") updateCoverPreview();
    const ingKind = e.target.dataset.ingKind;
    if (ingKind) {
      const idx = Number(e.target.dataset.ingIdx);
      const field = e.target.dataset.ingField;
      const targetList =
        ingKind === "main" ? state.editor.mainIngredients : state.editor.seasonings;
      if (targetList[idx]) targetList[idx][field] = e.target.value;
      if (ingKind === "main" && field === "name") updateCoverPreview();
      return;
    }
    if (e.target.dataset.stepIdx !== undefined) {
      const idx = Number(e.target.dataset.stepIdx);
      state.editor.steps[idx] = e.target.value;
    }
  });
  editorForm.addEventListener("change", () => {
    state.editor.dirty = true;
  });

  editorForm.addEventListener("click", (e) => {
    const addIng = e.target.closest("[data-add-ing]");
    if (addIng) {
      const kind = addIng.dataset.addIng;
      const list = kind === "main" ? state.editor.mainIngredients : state.editor.seasonings;
      list.push({ name: "", amount: "" });
      state.editor.dirty = true;
      renderEditorIngredients(kind);
      return;
    }
    const moveIngUp = e.target.closest("[data-move-ing-up]");
    if (moveIngUp) {
      const kind = moveIngUp.dataset.moveIngUp;
      const idx = Number(moveIngUp.dataset.idx);
      const list = kind === "main" ? state.editor.mainIngredients : state.editor.seasonings;
      if (idx > 0) {
        [list[idx - 1], list[idx]] = [list[idx], list[idx - 1]];
        state.editor.dirty = true;
        renderEditorIngredients(kind);
      }
      return;
    }
    const moveIngDown = e.target.closest("[data-move-ing-down]");
    if (moveIngDown) {
      const kind = moveIngDown.dataset.moveIngDown;
      const idx = Number(moveIngDown.dataset.idx);
      const list = kind === "main" ? state.editor.mainIngredients : state.editor.seasonings;
      if (idx < list.length - 1) {
        [list[idx], list[idx + 1]] = [list[idx + 1], list[idx]];
        state.editor.dirty = true;
        renderEditorIngredients(kind);
      }
      return;
    }
    const remIng = e.target.closest("[data-remove-ing]");
    if (remIng) {
      const kind = remIng.dataset.removeIng;
      const idx = Number(remIng.dataset.idx);
      const list = kind === "main" ? state.editor.mainIngredients : state.editor.seasonings;
      list.splice(idx, 1);
      if (list.length === 0) list.push({ name: "", amount: "" });
      state.editor.dirty = true;
      renderEditorIngredients(kind);
      return;
    }
    const moveStepUp = e.target.closest("[data-move-step-up]");
    if (moveStepUp) {
      const idx = Number(moveStepUp.dataset.moveStepUp);
      if (idx > 0) {
        const s = state.editor.steps;
        [s[idx - 1], s[idx]] = [s[idx], s[idx - 1]];
        state.editor.dirty = true;
        renderEditorSteps();
      }
      return;
    }
    const moveStepDown = e.target.closest("[data-move-step-down]");
    if (moveStepDown) {
      const idx = Number(moveStepDown.dataset.moveStepDown);
      const s = state.editor.steps;
      if (idx < s.length - 1) {
        [s[idx], s[idx + 1]] = [s[idx + 1], s[idx]];
        state.editor.dirty = true;
        renderEditorSteps();
      }
      return;
    }
    const remStep = e.target.closest("[data-remove-step]");
    if (remStep) {
      const idx = Number(remStep.dataset.removeStep);
      state.editor.steps.splice(idx, 1);
      if (state.editor.steps.length === 0) state.editor.steps.push("");
      state.editor.dirty = true;
      renderEditorSteps();
      return;
    }
    const toggleBatch = e.target.closest("[data-toggle-batch]");
    if (toggleBatch) {
      const kind = toggleBatch.dataset.toggleBatch;
      document.getElementById(`batch-${kind}-box`).classList.toggle("hidden");
      return;
    }
    const applyBatch = e.target.closest("[data-apply-batch]");
    if (applyBatch) {
      const kind = applyBatch.dataset.applyBatch;
      if (kind === "steps") {
        const textarea = document.getElementById("batch-steps-textarea");
        const parsed = parseBatchSteps(textarea.value);
        if (parsed.length === 0) return;
        const existingNonEmpty = state.editor.steps.filter((s) => s.trim());
        state.editor.steps = [...existingNonEmpty, ...parsed];
        state.editor.dirty = true;
        textarea.value = "";
        document.getElementById("batch-steps-box").classList.add("hidden");
        renderEditorSteps();
      } else {
        const textarea = document.getElementById(`batch-${kind}-textarea`);
        const parsed = parseBatchIngredients(textarea.value);
        if (parsed.length === 0) return;
        const list =
          kind === "main" ? state.editor.mainIngredients : state.editor.seasonings;
        const nonEmpty = list.filter((i) => i.name.trim() || i.amount.trim());
        const merged = [...nonEmpty, ...parsed];
        if (kind === "main") state.editor.mainIngredients = merged;
        else state.editor.seasonings = merged;
        state.editor.dirty = true;
        textarea.value = "";
        document.getElementById(`batch-${kind}-box`).classList.add("hidden");
        renderEditorIngredients(kind);
      }
    }
  });

  document.getElementById("add-step-row-btn").addEventListener("click", () => {
    state.editor.steps.push("");
    state.editor.dirty = true;
    renderEditorSteps();
  });

  editorForm.addEventListener("submit", (e) => {
    e.preventDefault();
    saveEditorRecipe(false);
  });
  document.getElementById("save-and-next-btn").addEventListener("click", () => {
    saveEditorRecipe(true);
  });

  document.getElementById("tag-manager-list").addEventListener("input", (e) => {
    const idx = e.target.dataset.tagEditIdx;
    const field = e.target.dataset.tagField;
    if (idx !== undefined && field && state.tagManagerDraft[idx]) {
      state.tagManagerDraft[idx][field] = e.target.value;
    }
  });

  document.getElementById("tag-manager-list").addEventListener("click", async (e) => {
    const saveBtn = e.target.closest("[data-save-tag-row]");
    if (saveBtn) {
      const idx = Number(saveBtn.dataset.saveTagRow);
      const item = state.tagManagerDraft[idx];
      if (!item || !item.name.trim()) {
        showToast("标签名不能为空");
        return;
      }
      const renameMap = {};
      if (item.origName && item.origName !== item.name.trim()) {
        renameMap[item.origName] = item.name.trim();
      }
      await commitTagManagerChanges(renameMap);
      renderSettingsModal();
      openPendingShare();
      return;
    }
    const delBtn = e.target.closest("[data-delete-tag-row]");
    if (delBtn) {
      const idx = Number(delBtn.dataset.deleteTagRow);
      const item = state.tagManagerDraft[idx];
      if (!window.confirm(`确定删除标签「${item.name}」吗？菜谱上的该标签也会一起移除。`)) {
        return;
      }
      state.tagManagerDraft.splice(idx, 1);
      await commitTagManagerChanges({});
      renderSettingsModal();
    }
  });

  document.getElementById("tag-manager-add-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const emoji = document.getElementById("tag-emoji-input").value.trim() || "🏷️";
    const nameInput = document.getElementById("tag-name-input");
    const name = nameInput.value.trim();
    if (!name) return;
    const palette = ["sky", "gold", "coral", "sage", "wheat"];
    state.tagManagerDraft.push({
      name,
      emoji,
      color: palette[state.tagManagerDraft.length % palette.length],
      origName: name
    });
    nameInput.value = "";
    await commitTagManagerChanges({});
    renderSettingsModal();
    openPendingShare();
  });

  document.getElementById("force-refresh-btn").addEventListener("click", async () => {
    await Promise.all([flushPendingPantryUpdates(), flushPendingFridgeConsumes()]);
    state.fridgeLedgerData = null;
    state.fridgeLedgerDirty = true;
    if (!(await loadInitialWorkspace())) {
      if (state.authenticated) showToast("刷新未完成，仍显示本机记录");
      return;
    }
    renderSettingsModal();
    showToast(android ? "已重新读取本机数据" : "已从服务器刷新最新菜谱和清单");
  });

  document.getElementById("export-backup-btn").addEventListener("click", async () => {
    const btn = document.getElementById("export-backup-btn");
    btn.disabled = true;
    btn.textContent = "打包备份中…";
    try {
      await Promise.all([flushPendingPantryUpdates(), flushPendingFridgeConsumes()]);
      const data = await api.exportFullBackupSmart(true, ({ loaded, total }) => {
        if (total > 0) {
          btn.textContent = `打包中 (${loaded}/${total})…`;
        }
      });
      const filename = `ameibao-recipes-backup-${new Date().toISOString().slice(0, 10)}.json`;
      if (android) {
        android.exportBackup(filename, JSON.stringify(data));
        return;
      }
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: "application/json"
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      showToast("完整图文备份文件已下载");
    } catch (err) {
      showToast(err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = "导出完整图文备份";
    }
  });

  document.getElementById("import-backup-btn").addEventListener("click", () => {
    document.getElementById("import-backup-input").click();
  });

  document.getElementById("import-backup-input").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    const button = document.getElementById("import-backup-btn");
    if (button.disabled) return;
    const label = button.textContent;
    button.disabled = true;
    button.textContent = "正在读取备份…";
    let parsed;
    try {
      const text = await file.text();
      parsed = JSON.parse(text);
    } catch {
      showToast("备份文件无法解析，请确认是有效的 JSON 文件");
      return;
    } finally {
      button.disabled = false;
      button.textContent = label;
      if (sharedOrder) queueMicrotask(openPendingShare);
    }

    if (document.getElementById("settings-modal").classList.contains("hidden")) return;
    if (!parsed || !Array.isArray(parsed.recipes)) {
      showToast("备份文件格式不正确，缺少菜谱列表");
      return;
    }

    state.pendingBackupImport = parsed;
    const srcCount = Array.isArray(parsed.sourcing?.items) ? parsed.sourcing.items.length : 0;
    const frgCount = Array.isArray(parsed.fridge?.items) ? parsed.fridge.items.length : 0;
    const imgCount =
      parsed.images && typeof parsed.images === "object" ? Object.keys(parsed.images).length : 0;

    document.getElementById("import-backup-summary").innerHTML = `
      检测到备份文件包含：<strong>${parsed.recipes.length}</strong> 道菜谱、<strong>${imgCount}</strong> 张照片、<strong>${srcCount}</strong> 条买菜好物、<strong>${frgCount}</strong> 样冰箱食材。
    `;
    const mergeRadio = document.querySelector('input[name="import-strategy"][value="merge"]');
    if (mergeRadio) mergeRadio.checked = true;
    const progressEl = document.getElementById("import-backup-progress");
    if (progressEl) {
      progressEl.textContent = "";
      progressEl.classList.add("hidden");
    }
    // Replace settings in the same back-navigation step, never stack two bottom sheets.
    closeModal("settings-modal");
    openModal("import-backup-modal", { skipHistory: true });
  });

  document.getElementById("import-backup-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const parsed = state.pendingBackupImport;
    if (!parsed || document.getElementById("confirm-import-backup-btn").disabled) return;
    const strategyEl = document.querySelector('input[name="import-strategy"]:checked');
    const strategy = strategyEl?.value === "replace" ? "replace" : "merge";

    if (strategy === "replace") {
      if (
        !window.confirm(
          "⚠️ 全量覆盖将先清空当前的所有菜谱、好物渠道与冰箱记录，完全还原为备份文件内容，确定继续吗？"
        )
      ) {
        return;
      }
    }

    const btn = document.getElementById("confirm-import-backup-btn");
    const progressEl = document.getElementById("import-backup-progress");
    const controls = document.querySelectorAll("#import-backup-modal :is(input, button)");
    controls.forEach(control => { control.disabled = true; });
    btn.textContent = "恢复中…";
    progressEl.classList.remove("hidden");
    progressEl.textContent = "正在准备导入数据…";

    try {
      await Promise.all([flushPendingPantryUpdates(), flushPendingFridgeConsumes()]);
      const res = await api.importFullBackupSmart(
        parsed,
        strategy,
        ({ imported, total, batch, totalBatches }) => {
          progressEl.textContent = `正在导入第 ${batch}/${totalBatches} 批（已完成 ${imported}/${total} 道菜谱）…`;
        }
      );
      if (res.index) state.index = res.index;
      if (res.wishlist) state.wishlist = res.wishlist;
      if (res.sourcing) state.sourcing = res.sourcing;
      if (res.fridge) state.fridge = res.fridge;
      state.fridgeLedgerData = null;
      state.fridgeLedgerDirty = true;
      state.recipeCache.clear();
      persistLocalSnapshot();
      closeModal("import-backup-modal");
      renderAll();
      await ensureWishlistRecipesLoaded();
      showToast(
        `恢复成功！导入 ${res.importedRecipes || 0} 道菜谱、${res.importedImages || 0} 张照片`
      );
    } catch (err) {
      progressEl.textContent = `导入失败：${err.message}`;
      showToast(err.message);
    } finally {
      controls.forEach(control => { control.disabled = false; });
      btn.textContent = "确认开始导入";
    }
  });

  document.getElementById("seed-starters-btn").addEventListener("click", async () => {
    try {
      const res = await api.seedStarters();
      if (res.index) state.index = res.index;
      if (res.sourcing) state.sourcing = res.sourcing;
      if (res.fridge) {
        state.fridge = res.fridge;
        state.fridgeLedgerDirty = true;
      }
      persistLocalSnapshot();
      renderAll();
      showToast(
        res.addedCount > 0 ? `已放入 ${res.addedCount} 道示例菜、好物与冰箱食材！` : "示例数据已经在库里啦"
      );
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById("logout-btn").addEventListener("click", handleLogout);

  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => attemptCloseModal(btn.dataset.closeModal));
  });
  document.querySelectorAll("[data-dismiss-on-backdrop]").forEach((backdrop) => {
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) attemptCloseModal(backdrop.id);
    });
  });
  document.getElementById("ameibao-celebration").addEventListener("click", (e) => {
    e.currentTarget.classList.add("hidden");
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    for (const id of MODAL_STACK_ORDER) {
      const el = document.getElementById(id);
      if (el && !el.classList.contains("hidden")) {
        attemptCloseModal(id);
        break;
      }
    }
  });

  window.addEventListener("popstate", () => {
    for (const id of MODAL_STACK_ORDER) {
      const el = document.getElementById(id);
      if (el && !el.classList.contains("hidden")) {
        handlingPopState = true;
        const closed = attemptCloseModal(id);
        handlingPopState = false;
        if (!closed) {
          try {
            history.pushState({ ameibaoModal: id }, "", window.location.href);
          } catch {
            // ignore
          }
        }
        return;
      }
    }
    handleDeepLinkFromHash();
  });

  window.addEventListener("resize", () => {
    flushDirtyVisibleViews();
  });

  document.addEventListener("visibilitychange", async () => {
    if (document.visibilityState === "hidden") {
      flushPendingPantryUpdates();
      flushPendingFridgeConsumes();
      return;
    }
    if (document.visibilityState === "visible") {
      updateCabinLight();
      const detailOpen = !document
        .getElementById("recipe-detail-modal")
        ?.classList.contains("hidden");
      await wakeLockCtrl.restoreIfNeeded(detailOpen);
      if (!android) await maybeSilentRefresh();
    }
  });

  if (!android) {
    window.addEventListener("focus", maybeSilentRefresh);
    window.addEventListener("online", maybeSilentRefresh);
    window.addEventListener("offline", () => setSyncStatus(false));
  }
  window.addEventListener("pagehide", flushPendingPantryUpdates);
  window.addEventListener("pagehide", flushPendingFridgeConsumes);
}

bindEvents();
initApp();
