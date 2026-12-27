import { foodIcon } from "../js/food-icons.js";
import { sealStrip } from "../js/ameibao.js";
import { dayPart, fridgeShelves, pageTips, pantryTray, recipeTips } from "./life.js";

function ingredient(item) {
  const el = document.createElement("span");
  el.title = item.name;
  // foodIcon 只输出已知的图集坐标；自定义名称一律用 textContent。
  const icon = foodIcon(item.name, item.foodGroup, item.iconId);
  if (icon) el.innerHTML = icon;
  else el.textContent = Array.from(item.name)[0] || "•";
  return el;
}

function palButton() {
  const bar = document.createElement("button");
  bar.type = "button";
  bar.className = "lodge-pal";
  bar.title = "点一下听阿咩豹说下一句";
  bar.innerHTML = `
    <span class="pal-portrait" aria-hidden="true">${sealStrip("peek")}</span>
    <span class="pal-speech"><span></span><svg aria-hidden="true" viewBox="0 0 20 20"><path d="m7 5 5 5-5 5"/></svg></span>
    <span class="pal-props" aria-hidden="true"></span>`;
  return bar;
}

function greet(bar) {
  if (bar.classList.contains("still") || document.body.classList.contains("in-lodge")) return;
  // 换句时从头播放探头动作，避免快速连点叠加多个位移。
  for (const animation of bar.querySelector(".bao-strip").getAnimations()) animation.currentTime = 0;
}

export function addRecipePal(host, match, steps, scale, paused) {
  const bar = palButton();
  bar.classList.add("detail-pal");
  bar.classList.toggle("still", paused);
  const tips = recipeTips(match, steps, scale);
  const bubble = bar.querySelector(".pal-speech span");
  let current = 0;
  bubble.textContent = tips[current];
  bar.addEventListener("click", () => {
    current = (current + 1) % tips.length;
    bubble.textContent = tips[current];
    greet(bar);
  });
  host.querySelector(".detail-actions-bar").before(bar);
}

export function createCompanion(host) {
  const bar = palButton();
  host.append(bar);
  const bubble = bar.querySelector(".pal-speech span");
  const props = bar.querySelector(".pal-props");
  const pages = new Map();
  let active = "catalog", tips = [], index = 0, last = "", message = "";
  let timer;

  function say(text) {
    if (bubble.textContent === text) return;
    bubble.textContent = text;
    bar.setAttribute("aria-label", "阿咩豹说，" + text + " 点一下换句提示");
    greet(bar);
  }
  function render(kitchen) {
    const { family, hour } = kitchen;
    const { rows, filter } = pages.get(active) || { rows: [] };
    if (!family && (active === "fridge" || active === "wishlist")) return;
    const kind = active === "fridge" && filter === "zone:pantry" ? "pantry" : active;
    bar.dataset.placeType = kind;
    bar.classList.toggle("night", !dayPart(hour).light);
    tips = pageTips(active, rows, filter, kitchen);
    const key = [active, filter, hour, ...tips].join("|");
    if (key !== last) {
      last = key;
      index = 0;
    }
    say(message || tips[index]);
    const items = active === "fridge" || active === "sourcing" ? rows.slice(0, 4) : [];
    props.replaceChildren(...items.map(ingredient));
  }
  function clearNotice() {
    clearTimeout(timer);
    message = "";
  }
  bar.addEventListener("click", () => {
    if (message) clearNotice();
    else index = (index + 1) % tips.length;
    say(tips[index]);
  });
  return {
    pane(view, kitchen) {
      if (view !== active) clearNotice();
      active = view;
      render(kitchen);
    },
    suggest(view, rows, filter, kitchen) {
      pages.set(view, { rows, filter });
      if (view === active) render(kitchen);
    },
    notice(text) {
      clearNotice();
      if (!text) return say(tips[index]);
      message = text;
      say(text);
      timer = setTimeout(() => {
        message = "";
        say(tips[index]);
      }, 4800);
    },
    reset() {
      clearNotice();
      pages.clear();
      tips = [];
      last = "";
      index = 0;
      bubble.textContent = "";
      bar.removeAttribute("aria-label");
      props.replaceChildren();
    },
    pause(value) { bar.classList.toggle("still", value); },
    render
  };
}

export function createStorage(stage) {
  const cabinet = document.createElement("div");
  cabinet.className = "lodge-cupboard";
  cabinet.setAttribute("aria-hidden", "true");
  cabinet.innerHTML = `
    <div class="cupboard-tray"></div>
    <div class="cupboard-door"></div>
    <div class="cupboard-door right"></div>`;
  const tray = cabinet.querySelector(".cupboard-tray");
  const box = document.createElement("div");
  box.className = "icebox";
  box.setAttribute("aria-hidden", "true");
  box.innerHTML = `
    <div class="icebox-lining"></div>
    <div class="icebox-door"></div>
    <div class="icebox-air"><i></i><i></i><i></i></div>`;
  stage.prepend(box, cabinet);
  const lining = box.querySelector(".icebox-lining");
  const held = document.createElement("span");
  held.className = "lodge-held";
  held.setAttribute("aria-hidden", "true");
  stage.querySelector(".lodge-seal").append(held);
  let key;
  return {
    fill(stock, reminder) {
      const id = JSON.stringify([stock.map(i => [i.name, i.zone, i.foodGroup, i.iconId]), reminder?.item]);
      if (id === key) return;
      key = id;
      tray.replaceChildren(...pantryTray(stock).map(ingredient));
      lining.replaceChildren(...fridgeShelves(stock).map(items => {
        const shelf = document.createElement("div");
        shelf.replaceChildren(...items.map(ingredient));
        return shelf;
      }));
      held.replaceChildren(...(reminder ? [ingredient(reminder.item)] : []));
    }
  };
}
