import { startScene } from "./scene.js";
import { dayPart, newOrder, orderMessage, reminderFor } from "./life.js";
import { addRecipePal, createCompanion, createStorage } from "./companion.js";

// [中心 X, 标签 Y, 可点宽度, 点击区顶部] 均相对场景，和画稿一一对应。
const furniture = {
  catalog: { label: "菜谱", wide: [17.5, 86, 25, 64], tall: [25, 85, 38, 71] },
  fridge: { label: "冰箱", wide: [29.5, 52, 12, 19], tall: [16, 40, 21, 22] },
  pantry: { label: "储物柜", wide: [90, 52, 17, 12], tall: [84, 40, 23, 19] },
  stove: { label: "今天吃啥", wide: [73.5, 52, 16, 30], tall: [85, 57, 25, 45] },
  sourcing: { label: "去购物", wide: [88, 86, 22, 60], tall: [81, 86, 34, 69] },
  window: { label: "看雪", wide: [50, 37, 21, 10], tall: [50, 26, 34, 12], action: true },
  hearth: { label: "烤火", wide: [12, 49, 18, 27], tall: [49, 45, 32, 32], action: true },
  wood: { label: "取柴添火", wide: [5, 60, 9, 47], tall: [30.5, 49, 14, 40], action: true },
  logs: { label: "给壁炉添柴", wide: [15, 59, 11, 51], tall: [49.5, 50, 21, 45], action: true }
};

const paths = {
  home: "M3 11 12 3l9 8M5 10v10h5v-6h4v6h5V10",
  labels: "M2 12q10-16 20 0-10 16-20 0ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  hide: "m3 3 18 18M5 8l-3 4q6 9 14 7m4-3 2-4Q16 3 8 5",
  pause: "M8 5v14M16 5v14",
  play: "M6 4v16l13-8Z",
  sun: "M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1",
  moon: "M20 15a9 9 0 0 1-11-11 9 9 0 1 0 11 11Z"
};
function icon(name) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[name]}"/></svg>`;
}

function loadStyles() {
  return new Promise((resolve, reject) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./room.css", import.meta.url).href;
    link.onload = resolve;
    link.onerror = reject;
    document.head.append(link);
  });
}

export async function createCabin(navigate, { useHistory = true, pickDish } = {}) {
  await loadStyles();
  const root = document.createElement("section");
  root.id = "little-lodge";
  root.hidden = true;
  root.setAttribute("aria-label", "阿咩豹的小木屋");
  root.innerHTML = `
    <div class="lodge-stage">
      <canvas aria-hidden="true"></canvas>
      ${Object.entries(furniture).map(([key, item]) =>
        `<button type="button" class="lodge-object ${item.action ? "lodge-action" : ""}" data-place="${key}" aria-label="${item.label}">
          <span class="lodge-tag">${item.label}</span>
        </button>`
      ).join("")}
      <button type="button" class="lodge-seal" aria-label="和阿咩豹打招呼"></button>
      <button type="button" class="lodge-dish" hidden>
        <img alt="" draggable="false" />
        <span></span>
      </button>
      <div class="lodge-talk" role="status" hidden></div>
    </div>
    <div class="lodge-hud">
      <button type="button" class="lodge-title" data-tool="light"></button>
      <div class="lodge-tools">
        <button type="button" data-tool="wishlist" title="想吃清单" aria-label="想吃清单" hidden>
          <svg aria-hidden="true" viewBox="0 0 24 24"><use href="#nav-heart"/></svg>
          <b aria-hidden="true" hidden></b>
        </button>
        <button type="button" data-tool="tags"></button>
        <button type="button" data-tool="motion"></button>
      </div>
    </div>`;
  const back = document.createElement("button");
  back.type = "button";
  back.className = "lodge-home-btn";
  back.innerHTML = icon("home") + "回小屋";
  document.querySelector(".brand-cluster").prepend(back);
  document.body.append(root);
  document.body.classList.add("lodge-preview");
  const shell = document.getElementById("app-shell");
  const stage = root.querySelector(".lodge-stage");
  const tools = (id) => root.querySelector(`[data-tool="${id}"]`);
  const wishlist = tools("wishlist");
  const badge = wishlist.querySelector("b");
  const spot = (id) => root.querySelector(`[data-place="${id}"]`);
  const portrait = matchMedia("(max-aspect-ratio: 9/10)");
  const pal = createCompanion(document.querySelector(".cabin-inner"));
  const storage = createStorage(stage);
  const animation = startScene(stage);
  const dish = stage.querySelector(".lodge-dish");
  const photo = dish.querySelector("img");
  spot("stove").setAttribute("aria-expanded", "false");
  let served = null;
  let unlocked = false;
  let family = false;
  let previousOrders = null;
  const kitchen = { family, hour: new Date().getHours(), wishes: [], stock: [] };
  let lastOrder = null;
  let mode = "auto", opening;
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let paused = reduceMotion.matches;
  let labels = true;

  function refreshLife() {
    kitchen.hour = mode === "auto" ? new Date().getHours() : mode === "day" ? 12 : 23;
    const period = dayPart(kitchen.hour);
    const reminder = reminderFor(kitchen.stock);
    root.classList.toggle("daylight", period.light);
    const light = tools("light");
    const next = mode === "auto" ? "体验白天" : mode === "day" ? "体验深夜" : "跟随本地时间";
    light.title = light.ariaLabel = "阿咩豹的小木屋 · " + next;
    light.innerHTML = icon(period.light ? "sun" : "moon") +
      (mode === "auto" ? "阿咩豹的小木屋" : mode === "day" ? "午间小木屋" : "深夜小木屋");
    storage.fill(kitchen.stock, reminder);
    animation.life(period, reminder, family);
    pal.render(kitchen);
  }

  function update(role, orders = [], stock = []) {
    const nextFamily = role === "family";
    if (nextFamily !== family) {
      previousOrders = null;
      lastOrder = null;
      document.querySelector(".detail-pal")?.remove();
      pal.reset();
      animation.reset();
      cancelOpening();
    }
    family = nextFamily;
    kitchen.wishes = family ? orders : [];
    kitchen.stock = family ? stock : [];
    kitchen.family = family;
    const order = newOrder(kitchen.wishes, previousOrders);
    previousOrders = family ? kitchen.wishes : null;
    const count = kitchen.wishes.length;
    badge.hidden = !count;
    badge.textContent = count ? (count > 99 ? "99+" : String(count)) : "";
    wishlist.title = wishlist.ariaLabel = count ? `想吃清单（${count} 道菜）` : "想吃清单";
    refreshLife();
    if (unlocked && order) {
      lastOrder = order.recipeId;
      const message = orderMessage(order);
      animation.order(message);
      if (root.hidden) pal.notice(message);
    } else if (lastOrder && !kitchen.wishes.some(item => item.recipeId === lastOrder)) {
      lastOrder = null;
      animation.order("");
      pal.notice("");
    }
  }

  function layout() {
    const tall = portrait.matches;
    root.classList.toggle("tall", tall);
    for (const [id, item] of Object.entries(furniture)) {
      const [x, y, w, top] = tall ? item.tall : item.wide;
      const button = spot(id);
      Object.assign(button.style, {
        left: x - w / 2 + "%", width: w + "%", top: top + "%", height: y - top + "%"
      });
    }
    animation.layout(tall);
  }

  function setTool(id, symbol, label, pressed) {
    const button = tools(id);
    button.title = label;
    button.setAttribute("aria-label", label);
    button.setAttribute("aria-pressed", String(pressed));
    button.innerHTML = icon(symbol);
  }

  function syncTools() {
    setTool("tags", labels ? "labels" : "hide", labels ? "隐藏路标" : "显示路标", labels);
    setTool("motion", paused ? "play" : "pause", paused ? "继续动画" : "暂停动画", paused);
    root.classList.toggle("no-tags", !labels);
    root.classList.toggle("still", paused);
    document.body.classList.toggle("bao-paused", paused);
    pal.pause(paused);
    animation.pause(paused);
  }

  function cancelOpening() {
    clearTimeout(opening?.timer);
    opening = null;
    stage.classList.remove("opening", "opening-pantry");
    animation.reveal(null);
    if (!served) return;
    served = null;
    dish.hidden = true;
    dish.removeAttribute("aria-label");
    dish.querySelector("span").textContent = "";
    photo.onerror = null;
    photo.removeAttribute("src");
    stage.classList.remove("serving");
    spot("stove").setAttribute("aria-expanded", "false");
  }

  function serve(previousId) {
    const choice = pickDish(previousId);
    if (!choice?.id) {
      if (choice?.message) animation.say(choice.message);
      return;
    }
    served = choice;
    photo.onerror = () => {
      photo.onerror = null;
      photo.src = choice.fallback;
    };
    photo.src = choice.image;
    dish.querySelector("span").textContent = choice.title;
    dish.setAttribute("aria-label", "查看菜谱，" + choice.title);
    spot("stove").setAttribute("aria-expanded", "true");
    stage.classList.add("serving");
    animation.reveal("stove");
    // 连点锅可以换一道。重新开始出锅动作，不把上次的菜带到详情里。
    dish.hidden = false;
    for (const effect of dish.getAnimations()) {
      effect.currentTime = 0;
    }
    dish.focus({ preventScroll: true });
  }

  function showHome(show) {
    cancelOpening();
    root.hidden = !show;
    shell.inert = show;
    document.body.classList.toggle("in-lodge", show);
    if (show) {
      refreshLife();
      window.scrollTo(0, 0);
      layout();
    }
    animation.display(show);
  }

  function go(target, skipReveal = false, recipeId) {
    if (!unlocked) return;
    const previousId = served?.id;
    const repeat = opening && target === opening.target;
    cancelOpening();
    if (target === "stove" && !recipeId) return serve(previousId);
    if (target === "seal" || furniture[target]?.action) {
      animation.interact(target);
      return;
    }
    if (!family && (target === "fridge" || target === "pantry" || target === "wishlist")) return;
    const delay = { fridge: 1050, pantry: 1150, catalog: 610, sourcing: 520 }[target];
    if (delay && !paused && !skipReveal && !repeat &&
        !(target === "fridge" && stage.classList.contains("checking"))) {
      if (target === "fridge") stage.classList.add("opening");
      else if (target === "pantry") stage.classList.add("opening-pantry");
      else animation.reveal(target);
      opening = { target, timer: setTimeout(() => go(target, true), delay) };
      return;
    }
    showHome(false);
    if (useHistory) history.pushState({ cabinPanel: target === "stove" ? "catalog" : target }, "", location.href);
    navigate(target, recipeId);
    if (!document.body.classList.contains("modal-open")) back.focus({ preventScroll: true });
  }

  root.addEventListener("click", (event) => {
    const btn = event.target.closest("button");
    if (!btn) return cancelOpening();
    if (btn === dish) {
      if (served) go("stove", true, served.id);
      return;
    }
    if (btn.dataset.place) return go(btn.dataset.place);
    if (btn.classList.contains("lodge-seal")) return go("seal");
    cancelOpening();
    switch (btn.dataset.tool) {
      case "light":
        mode = mode === "auto" ? "day" : mode === "day" ? "night" : "auto";
        refreshLife();
        animation.startRoutine();
        return;
      case "motion": paused = !paused; break;
      case "tags": labels = !labels; break;
      case "wishlist": return go("wishlist");
    }
    syncTools();
  });
  root.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && (served || opening)) goBack();
  });

  function goBack() {
    if (!unlocked) return false;
    if (opening || served) {
      const target = served ? "stove" : opening.target;
      cancelOpening();
      spot(target).focus({ preventScroll: true });
      return true;
    }
    if (!root.hidden) return false;
    if (useHistory && history.state?.cabinPanel) {
      history.back();
      return true;
    }
    if (useHistory) history.replaceState({ cabinHome: true }, "", location.href);
    showHome(true);
    spot("catalog").focus({ preventScroll: true });
    return true;
  }
  back.addEventListener("click", goBack);
  if (useHistory) window.addEventListener("popstate", (e) => {
    cancelOpening();
    if (!unlocked || document.body.classList.contains("modal-open")) return;
    if (e.state?.cabinHome) {
      showHome(true);
      spot("catalog").focus({ preventScroll: true });
    }
    const panel = e.state?.cabinPanel;
    if (panel && !root.hidden) {
      if (!family && !["catalog", "sourcing", "stove"].includes(panel)) return;
      showHome(false);
      navigate(panel);
    }
  });
  portrait.addEventListener("change", layout);
  reduceMotion.addEventListener("change", (e) => {
    paused = e.matches;
    syncTools();
  });
  syncTools();
  function checkTime() {
    if (unlocked && !document.hidden) refreshLife();
  }
  window.setInterval(checkTime, 60000);
  document.addEventListener("visibilitychange", checkTime);

  return {
    enter(role, startAtHome) {
      family = role === "family";
      stage.classList.toggle("family", family);
      spot("fridge").hidden = spot("pantry").hidden = !family;
      wishlist.hidden = !family;
      if (!unlocked && startAtHome) {
        if (useHistory) history.replaceState({ cabinHome: true }, "", location.href);
        showHome(true);
      }
      unlocked = true;
    },
    lock() {
      unlocked = false;
      showHome(false);
      stage.classList.remove("family");
      update("guest", [], []);
      previousOrders = null;
      pal.reset();
      animation.reset();
    },
    back: goBack,
    leave() { if (unlocked && !root.hidden) showHome(false); },
    pane(view) { pal.pane(view, kitchen); },
    recipe(host, match, steps, scale) {
      addRecipePal(host, family ? match : null, steps, scale, paused);
    },
    suggest(view, rows, filter) { pal.suggest(view, rows, filter, kitchen); },
    update
  };
}
