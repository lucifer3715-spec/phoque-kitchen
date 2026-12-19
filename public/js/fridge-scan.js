import { api, compressImageFile } from "./api.js";
import { parseWeightToGrams } from "./domain-shared.js";
import { matchLabels, packKey, toConsumptionRow, toStockRow } from "./scan-matching.js";

const byId = (id) => document.getElementById(id);
const zones = { chiller: "冷藏", freezer: "冷冻", pantry: "常温" };
const prep = { raw: "生鲜", cooked: "熟食", ready: "即食" };
const sizeText = (row) => row.grams ? `${row.grams}g` : row.quantityNote || "";
const visible = (id, show) => byId(id).classList.toggle("hidden", !show);

function message(id, text = "", success = false) {
  const element = byId(id);
  element.textContent = text;
  element.classList.toggle("success", success);
  visible(id, Boolean(text));
}

function errorText(error) {
  if (error.status === 401) return "登录已过期，请重新解锁小厨房";
  if (error.status === 413) return "图片太大，请分段截图或降低分辨率";
  if (error instanceof TypeError) return "网络连接失败，请联网后重试";
  return error.message;
}

function testLabel() {
  const expectedGrams = Math.floor(Math.random() * 900) + 100;
  const canvas = document.createElement("canvas");
  canvas.width = 440;
  canvas.height = 150;
  const context = canvas.getContext("2d");
  context.fillStyle = "white";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "black";
  context.font = "bold 48px sans-serif";
  context.textAlign = "center";
  context.fillText(`净含量 ${expectedGrams}g`, 220, 92);
  return { expectedGrams, imageBase64: canvas.toDataURL("image/png").split(",")[1] };
}

function bindModelPicker(model) {
  const panel = byId("vision-models");
  const title = byId("vision-list-title");
  const filter = byId("vision-filter");
  const options = byId("vision-options");
  const fetchButton = byId("vision-fetch");
  let models = [];

  function searchText(value) {
    return value.toLowerCase().replace(/[\s._/-]+/g, "").replace(/v(?=\d)/g, "");
  }

  function render() {
    const selected = models.find((entry) => entry.id === model.value.trim());
    title.textContent = selected ? `${selected.name} · 共 ${models.length} 个模型` : `从 ${models.length} 个模型中选择`;
    const terms = filter.value.trim().split(/\s+/).map(searchText);
    const matches = models.filter((entry) => {
      const text = `${searchText(entry.name)} ${searchText(entry.id)}`;
      return terms.every((term) => text.includes(term));
    });
    const rows = matches.slice(0, 100).map((entry) => {
      const button = document.createElement("button");
      button.type = "button";
      button.disabled = model.disabled;
      button.setAttribute("aria-pressed", String(entry === selected));
      const name = document.createElement("span");
      name.textContent = entry.name;
      if (entry.name !== entry.id) {
        const id = document.createElement("small");
        id.textContent = entry.id;
        name.append(id);
      }
      const badge = document.createElement("span");
      badge.textContent = entry.image === true ? "支持图片" : entry.image === false ? "不支持图片" : "待测试";
      badge.className = entry.image === true ? "vision-image" : "";
      button.append(name, badge);
      button.addEventListener("click", () => {
        model.value = entry.id;
        panel.open = false;
        filter.value = "";
        model.dispatchEvent(new Event("input", { bubbles: true }));
        title.focus();
      });
      return button;
    });
    options.replaceChildren(...rows);
    options.scrollTop = 0;
    byId("vision-count").textContent = !matches.length ? "没有匹配的模型，可以直接填写模型 ID" :
      matches.length > rows.length ? `匹配 ${matches.length} 个，显示前 ${rows.length} 个，请输入关键词筛选` :
        `匹配 ${matches.length} 个。图片能力由接口标注，可用「测试连接」验证。`;
  }

  function setModels(entries = []) {
    models = entries;
    filter.value = "";
    fetchButton.textContent = models.length ? "刷新模型" : "拉取模型";
    visible("vision-models", Boolean(models.length));
    panel.open = Boolean(models.length);
    if (!models.length) {
      options.replaceChildren();
      title.textContent = "";
      return;
    }
    render();
    panel.scrollIntoView({ block: "nearest" });
  }

  filter.addEventListener("input", render);
  filter.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      options.querySelector("button:only-child")?.click();
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      panel.open = false;
      title.focus();
    }
  });
  model.addEventListener("input", () => {
    if (models.length) render();
  });
  return setModels;
}

function bindVisionSettings({ openModal, closeModal, showToast, onChange }) {
  const form = byId("vision-form");
  const url = byId("vision-url");
  const model = byId("vision-model");
  const key = byId("vision-key");
  const fetchButton = byId("vision-fetch");
  const closeButton = form.querySelector("[data-close-modal]");
  const scroll = form.querySelector(".scan-scroll");
  const setModels = bindModelPicker(model);
  let controller;
  let settings;

  function changed() {
    return settings && (url.value.trim() !== settings.baseUrl || model.value.trim() !== settings.model ||
      Boolean(key.value.trim()) || byId("vision-auto-in").checked !== settings.autoIn ||
      byId("vision-auto-out").checked !== settings.autoOut);
  }

  function fill(config) {
    settings = config;
    url.value = config.baseUrl;
    model.value = config.model;
    key.value = "";
    key.placeholder = config.configured ? "已保存，留空沿用原密钥" :
      window.KitchenNative ? "仅保存在本机" : "仅保存在厨房服务器";
    byId("vision-connection").disabled = false;
    url.disabled = key.disabled = config.locked;
    model.disabled = config.modelLocked;
    byId("vision-auto-in").checked = config.autoIn;
    byId("vision-auto-out").checked = config.autoOut;
    visible("vision-remove", config.configured && !config.locked);
    byId("vision-help").textContent = window.KitchenNative ?
      "请使用 HTTPS 接口和支持图片的模型。识别时手机会将压缩图发送给该服务，请先裁去个人信息。" :
      config.modelLocked ? "连接和模型由服务器环境变量指定。可查看模型列表和调整自动处理方式。" :
      config.locked ? "地址和密钥由服务器提供，可以拉取模型或手动填写模型 ID。" :
      "输入地址和密钥后即可拉取模型。请选择支持图片的模型，127.0.0.1 指厨房服务器本机。";
  }

  async function run(action) {
    const signal = controller.signal;
    const busy = [byId("vision-test"), byId("vision-save"), byId("vision-remove"), fetchButton];
    busy.forEach((button) => { button.disabled = true; });
    closeButton.disabled = action === "save" || action === "remove";
    scroll.inert = true;
    const payload = {
      baseUrl: url.value.trim(), model: model.value.trim(), apiKey: key.value.trim(),
      autoIn: byId("vision-auto-in").checked, autoOut: byId("vision-auto-out").checked
    };
    message("vision-status", action === "test" ? "正在用随机生成的重量标签测试识别…" :
      action === "models" ? "正在拉取模型…" : "", true);
    try {
      if (action === "load") {
        const result = await api.visionSettings(signal);
        if (!signal.aborted) fill(result.settings);
      } else if (action === "models") {
        const result = await api.visionModels(payload, signal);
        if (signal.aborted) return;
        message("vision-status");
        setModels(result.models);
      } else if (action === "test") {
        const result = await api.testVision({ ...payload, ...testLabel() }, signal);
        if (!signal.aborted) message("vision-status", `连接成功，${result.description}`, true);
      } else {
        const result = await api.saveVisionSettings(action === "remove" ? null : payload, signal);
        if (signal.aborted) return;
        onChange(result.settings);
        closeModal("vision-modal");
        if (byId("fridge-scan-modal").classList.contains("hidden")) {
          showToast(action === "remove" ? "已清除识别配置" : "已保存识别设置");
        }
      }
    } catch (error) {
      if (!signal.aborted) message("vision-status", errorText(error));
    } finally {
      if (controller?.signal === signal) {
        busy.forEach((button) => { button.disabled = !settings; });
        closeButton.disabled = false;
        scroll.inert = false;
      }
    }
  }

  for (const button of document.querySelectorAll("[data-vision-open]")) {
    button.addEventListener("click", () => {
      if (!byId("vision-modal").classList.contains("hidden")) return;
      controller = new AbortController();
      openModal("vision-modal");
      scroll.scrollTop = 0;
      byId("vision-connection").disabled = true;
      visible("vision-remove", false);
      closeButton.focus({ preventScroll: true });
      run("load");
    });
  }
  url.addEventListener("input", () => {
    setModels();
    key.placeholder = settings?.configured && settings.baseUrl === url.value.trim()
      ? "已保存，留空沿用原密钥" : "更换接口地址需重新输入密钥";
  });
  key.addEventListener("input", () => setModels());
  fetchButton.addEventListener("click", () => {
    if (url.reportValidity()) run("models");
  });
  form.addEventListener("input", () => message("vision-status"));
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!byId("vision-save").disabled) run("save");
  });
  byId("vision-test").addEventListener("click", () => {
    if (form.reportValidity()) run("test");
  });
  byId("vision-remove").addEventListener("click", () => {
    if (window.confirm("清除保存的接口地址、模型和密钥？现有库存不受影响。")) run("remove");
  });
  return {
    canClose() {
      return !closeButton.disabled && (!changed() || window.confirm("识别设置还没有保存，确定放弃修改吗？"));
    },
    reset() {
      controller?.abort();
      form.reset();
      setModels();
      key.value = "";
      settings = null;
      message("vision-status");
    }
  };
}

export function bindFridgeScanner({ openModal, closeModal, showToast, escapeHtml, defaultZone, flush, applyFridge }) {
  const picker = byId("scan-files");
  const camera = byId("scan-camera");
  const runShared = byId("scan-shared-run");
  const modal = byId("fridge-scan-modal");
  const list = byId("scan-rows");
  const confirm = byId("scan-confirm");
  const undo = byId("scan-undo");
  const reset = byId("scan-reset");
  const compare = byId("scan-compare");
  const frame = byId("scan-frame");
  const zoom = byId("scan-zoom");
  const photo = byId("scan-photo");
  let session = null;
  let saving = false;

  function showPhoto(index) {
    const preview = session?.photos[index];
    visible("scan-preview", Boolean(preview));
    compare.textContent = preview ? "收起图片" : "对照图片";
    compare.setAttribute("aria-expanded", String(Boolean(preview)));
    if (!preview) {
      photo.removeAttribute("src");
      return;
    }
    session.photoIndex = index;
    photo.src = preview.url;
    photo.alt = `本次识别的第 ${preview.number} 张图片`;
    zoom.setAttribute("aria-pressed", "false");
    zoom.setAttribute("aria-label", "放大图片");
    frame.scrollTo(0, 0);
    visible("scan-photo-nav", session.photos.length > 1);
    byId("scan-photo-index").textContent = `图 ${preview.number} · 点图缩放`;
    byId("scan-prev").disabled = index === 0;
    byId("scan-next").disabled = index === session.photos.length - 1;
  }

  compare.addEventListener("click", () => showPhoto(photo.hasAttribute("src") ? -1 : session.photoIndex));
  byId("scan-prev").addEventListener("click", () => showPhoto(session.photoIndex - 1));
  byId("scan-next").addEventListener("click", () => showPhoto(session.photoIndex + 1));
  zoom.addEventListener("click", (event) => {
    const rect = frame.getBoundingClientRect();
    const offsetX = event.detail ? event.clientX - rect.left : frame.clientWidth / 2;
    const offsetY = event.detail ? event.clientY - rect.top : frame.clientHeight / 2;
    const enlarged = zoom.getAttribute("aria-pressed") !== "true";
    const factor = enlarged ? 2 : 0.5;
    const left = (frame.scrollLeft + offsetX) * factor - offsetX;
    const top = (frame.scrollTop + offsetY) * factor - offsetY;
    zoom.setAttribute("aria-pressed", String(enlarged));
    zoom.setAttribute("aria-label", enlarged ? "缩小图片" : "放大图片");
    frame.scrollTo(left, top);
  });

  function enablePicker(config) {
    if (!session) return;
    const ready = config?.configured;
    session.ready = ready;
    byId("scan-take").disabled = !ready;
    byId("scan-pick").disabled = !ready;
    runShared.disabled = !ready;
    runShared.textContent = "识别分享图片";
    const auto = session.inbound ? config?.autoIn : config?.autoOut;
    byId("scan-policy").textContent = !config ? "正在读取设置…" : !ready ? "请先配置识别接口" :
      auto ? "匹配明确时自动记账" : "确认后才会记账";
    byId("scan-picker").classList.toggle("needs-config", Boolean(config && !ready));
    message("scan-error");
  }
  const vision = bindVisionSettings({ openModal, closeModal, showToast, onChange: enablePicker });

  function canLeaveScan() {
    return !saving && (session?.stage !== "review" || window.confirm("这批识别结果还没有记账，确定放弃吗？"));
  }

  function stage(name) {
    session.stage = name;
    for (const key of ["picker", "loading", "review", "result"]) visible(`scan-${key}`, key === name);
    showPhoto(-1);
    visible("scan-compare", name === "review" && session.photos.length > 0);
    if (name !== "review") session.photos = [];
    visible("scan-actions", name === "review" || name === "result");
    byId("scan-scroll").scrollTop = 0;
    reset.textContent = name === "result" ? "再识别一批" : "重新选择";
    confirm.disabled = false;
    if (name === "result") confirm.textContent = "完成";
    message("scan-error");
  }

  function dispose() {
    session?.controller.abort();
    showPhoto(-1);
    session = null;
    camera.value = "";
    picker.value = "";
    list.replaceChildren();
    for (const id of ["scan-excluded", "scan-summary", "scan-done", "scan-intro"]) byId(id).textContent = "";
    message("scan-error");
  }

  async function start(mode, share = null) {
    dispose();
    const current = {
      mode, inbound: mode === "in", rows: [], hashes: [], photos: [], photoIndex: 0, controller: new AbortController(),
      sharedFiles: share?.files
    };
    session = current;
    visible("scan-drop", !current.sharedFiles);
    visible("scan-shared", Boolean(current.sharedFiles));
    if (current.sharedFiles) {
      byId("scan-shared-count").textContent = `已收到 ${current.sharedFiles.length} 张分享图片`;
    }
    byId("scan-title").textContent = current.inbound ? "清单入库" : "拍照出库";
    byId("scan-prompt").textContent = current.inbound ? "上传订单截图或拍下小票" : "把要吃的食材放在一起";
    byId("scan-hint").textContent = current.inbound
      ? "保留商品名、规格和数量，长订单可分段截图。"
      : "包装标签朝上，拍清品名和净重，尽量避开反光。";
    openModal("fridge-scan-modal");
    stage("picker");
    enablePicker(null);
    try {
      const result = await api.visionSettings(current.controller.signal);
      if (session !== current || current.ready) return;
      enablePicker(result.settings);
      if (share?.error) message("scan-error", share.error);
      if (current.sharedFiles && current.ready && !share.needsConfirmation) {
        recognize(current.sharedFiles);
      }
    } catch (error) {
      if (session === current) {
        byId("scan-policy").textContent = "配置读取失败";
        runShared.disabled = false;
        runShared.textContent = "重试连接";
        message("scan-error", errorText(error));
      }
    }
  }

  function inRow(item) {
    return {
      ...item, checked: !item.review, automatic: !item.review && Boolean(item.zone && item.spec && sizeText(item)),
      amount: sizeText(item), zone: item.zone || defaultZone(item.name), prepType: "raw"
    };
  }

  async function recognize(files) {
    const current = session;
    if (!current?.ready || current.stage !== "picker" || !files.length) return;
    if (files.length > 5) return message("scan-error", "每批最多 5 张图片");
    const { signal } = current.controller;
    const items = [];
    const excluded = [];
    const warnings = [];
    stage("loading");
    byId("scan-loading").textContent = "准备识别…";
    let auto = true;
    await flush();
    for (const [index, file] of files.entries()) {
      if (signal.aborted) return;
      byId("scan-loading").textContent = `正在识别第 ${index + 1} / ${files.length} 张…`;
      try {
        if (!file.type.startsWith("image/") || file.size > 30 * 1024 * 1024) {
          throw new Error("请选择 30 MB 以内的图片");
        }
        const { base64, dataUrl } = await compressImageFile(file, { maxDim: current.inbound ? 2200 : 1600 });
        if (signal.aborted) return;
        const result = await api.recognizeFridgePhoto(current.mode, base64, signal);
        if (signal.aborted) return;
        if (current.hashes.includes(result.hash)) throw new Error("已跳过重复图片");
        excluded.push(...result.excluded);
        if (!result.items.length) throw new Error(current.inbound ? "没有可入库的食品" : "没有读到包装标签");
        current.hashes.push(result.hash);
        current.photos.push({ number: index + 1, url: dataUrl });
        current.fridge = result.fridge;
        items.push(...result.items.map((item) => ({ ...item, hash: result.hash, photoNumber: files.length > 1 ? index + 1 : 0 })));
        auto = auto && result.auto;
      } catch (error) {
        if (signal.aborted) return;
        warnings.push(`${files.length > 1 ? `第 ${index + 1} 张：` : ""}${errorText(error)}`);
      }
    }
    if (!items.length) {
      stage("picker");
      message("scan-error", warnings.join("。"));
      return;
    }
    current.sharedFiles = null;
    current.rows = current.inbound ? items.map(inRow) :
      matchLabels(items, current.fridge).map((row) => ({ ...row, amount: "" }));
    stage("review");
    byId("scan-intro").textContent = current.inbound
      ? "每包单独入库，点「修改」可调整规格和包数。"
      : "每行取一份。未勾选的会跳过，点「修改」可换库存或只吃一部分。";
    byId("scan-excluded").textContent = excluded.length ? `已排除 · ${excluded.join("、")}` : "";
    renderRows();
    if (warnings.length) message("scan-error", warnings.join("。"));
    if (auto && !warnings.length && files.length === 1 && current.rows.every((row) => row.automatic)) {
      await submit();
    }
  }

  function options(entries, selected) {
    return entries.map(([value, label]) =>
      `<option value="${escapeHtml(value)}" ${selected === value ? "selected" : ""}>${escapeHtml(label)}</option>`
    ).join("");
  }

  function incomingFields(row) {
    return `<input data-field="name" aria-label="商品名称" placeholder="填写商品名称" value="${escapeHtml(row.name)}" maxlength="50" />
      <div class="scan-spec">
        <label>单包规格<input data-field="amount" value="${escapeHtml(row.amount)}" placeholder="如 250g、10枚" maxlength="30" /></label>
        <label>包数<input data-field="count" type="number" inputmode="numeric" min="1" max="50" value="${row.count}" /></label>
        <label>温区<select data-field="zone">${options(Object.entries(zones), row.zone)}</select></label>
        <label>状态<select data-field="prepType">${options(Object.entries(prep), row.prepType)}</select></label>
      </div>`;
  }

  function outgoingFields(row) {
    const stock = session.fridge.items;
    const possible = new Set(row.candidates);
    const choices = [...stock].sort((left, right) => Number(possible.has(right.id)) - Number(possible.has(left.id)));
    const entries = choices.map((item) => [item.id,
      [item.name, item.packGrams ? `原装 ${item.packGrams}g，剩 ${item.grams}g` : sizeText(item),
        zones[item.zone], item.storedAt.slice(0, 10), item.note].filter(Boolean).join(" · ")]);
    return `<select data-field="id" aria-label="对应的库存">
        <option value="">${stock.length ? "选择库存或跳过" : "暂无库存"}</option>${options(entries, row.id)}
      </select>
      <div class="scan-use">
        <label>扣减<input data-field="amount" placeholder="整包吃完" aria-label="扣减重量，留空吃完整包" maxlength="20" value="${escapeHtml(row.amount)}" /></label>
        <span class="scan-remaining"></span>
      </div>
      <label class="scan-remember"><input data-field="remember" type="checkbox" ${row.remember ? "checked" : ""} />记住这组名称</label>`;
  }

  function renderRows() {
    list.innerHTML = session.rows.map((row, index) => {
      const text = session.inbound ? row.spec : row.position;
      const reason = session.inbound ? (row.review ? "待核对" : "") : row.reason;
      row.open ??= !row.checked;
      return `<section class="scan-row" data-index="${index}">
        <div class="scan-line">
          <label class="scan-select">
            <input type="checkbox" data-field="checked" ${row.checked ? "checked" : ""} />
            <span>
              <strong class="scan-name"></strong>
              <small class="scan-detail"></small>
              ${reason ? `<em>${escapeHtml(reason)}</em>` : ""}
            </span>
          </label>
          <button type="button" class="scan-edit mini-link-btn" aria-expanded="${row.open}">${row.open ? "收起" : "修改"}</button>
        </div>
        <div class="scan-fields${row.open ? "" : " hidden"}">
          ${text ? `<small>${escapeHtml(text)}</small>` : ""}
          ${session.inbound ? incomingFields(row) : outgoingFields(row)}
        </div>
      </section>`;
    }).join("");
    updateReview();
  }

  function updateReview() {
    const selected = session.rows.filter((row) => row.checked);
    const count = selected.reduce((sum, row) => sum + row.count, 0);
    confirm.textContent = session.inbound ? `确认入库 · ${count} 包` : `确认吃完 · ${count} 项`;
    confirm.disabled = !count || saving;
    const reserved = new Map(selected.filter((row) => row.id).map((row) => [row.id, row]));
    const stock = new Map();
    const counts = new Map();
    if (!session.inbound) {
      for (const item of session.fridge.items) {
        stock.set(item.id, item);
        const key = packKey(item);
        const sizes = counts.get(key) || { before: 0, after: 0 };
        sizes.before++;
        const selection = reserved.get(item.id);
        if (!selection || (selection.amount.trim() && parseWeightToGrams(selection.amount) !== item.grams)) {
          sizes.after++;
        }
        counts.set(key, sizes);
      }
    }
    for (const element of list.children) {
      const row = session.rows[Number(element.dataset.index)];
      element.classList.toggle("selected", row.checked);
      const title = element.querySelector(".scan-name");
      const detail = element.querySelector(".scan-detail");
      const name = row.name || (session.inbound ? "请补充品名" : row.position || "未读到品名");
      title.textContent = row.photoNumber ? `图 ${row.photoNumber} · ${name}` : name;
      if (session.inbound) {
        detail.textContent = `${row.amount || "规格待补充"} × ${row.count} 包 · ${zones[row.zone]} · ${prep[row.prepType]}`;
        continue;
      }
      const item = stock.get(row.id);
      detail.textContent = sizeText(row) || "可手动选择库存";
      const select = element.querySelector("select");
      for (const option of select.options) option.disabled = option.value !== row.id && reserved.has(option.value);
      element.querySelector(".scan-use").classList.toggle("hidden", !item);
      element.querySelector(".scan-remember").classList.toggle("hidden", !item || !row.name || row.name === item.name);
      if (!item) continue;
      const input = element.querySelector('[data-field="amount"]');
      input.disabled = !item.grams;
      const remaining = element.querySelector(".scan-remaining");
      try {
        const entry = toConsumptionRow(row, session.fridge.items);
        const { before, after } = counts.get(packKey(item));
        remaining.textContent = !row.checked ? "本次跳过" : entry.clearAll
          ? (item.packBatch ? `${before} 包 → ${after} 包` : "吃完这份") : `这份剩 ${Math.round((item.grams - entry.grams) * 10) / 10}g`;
        detail.textContent = [item.name !== row.name ? item.name : "", item.packGrams ? `剩 ${item.grams}g` : sizeText(item),
          zones[item.zone], remaining.textContent].filter(Boolean).join(" · ");
      } catch {
        detail.textContent = remaining.textContent = "请核对用量";
      }
    }
  }

  list.addEventListener("click", (event) => {
    const button = event.target.closest(".scan-edit");
    if (!button) return;
    const element = button.closest(".scan-row");
    const row = session.rows[Number(element.dataset.index)];
    row.open = !row.open;
    element.querySelector(".scan-fields").classList.toggle("hidden", !row.open);
    button.setAttribute("aria-expanded", String(row.open));
    button.textContent = row.open ? "收起" : "修改";
    if (row.open) element.scrollIntoView({ block: "nearest" });
  });

  list.addEventListener("input", (event) => {
    const target = event.target;
    const field = target.dataset.field;
    if (!field || saving) return;
    const element = target.closest(".scan-row");
    const row = session.rows[Number(element.dataset.index)];
    row[field] = target.type === "checkbox" ? target.checked : field === "count" ? Number(target.value) : target.value;
    if (field === "id") {
      const item = session.fridge.items.find((entry) => entry.id === row.id);
      row.amount = item?.grams && row.grams && row.grams < item.grams ? `${row.grams}g` : "";
      row.remember = false;
      element.querySelector('[data-field="amount"]').value = row.amount;
      element.querySelector('[data-field="remember"]').checked = false;
    }
    if (field !== "checked" && field !== "remember") {
      row.checked = field !== "id" || Boolean(row.id);
      element.querySelector('[data-field="checked"]').checked = row.checked;
    }
    message("scan-error");
    updateReview();
  });

  function setSaving(value) {
    saving = value;
    modal.querySelector("[data-close-modal]").disabled = value;
    byId("scan-review").inert = value;
    confirm.disabled = reset.disabled = undo.disabled = value;
  }

  async function submit() {
    if (saving || !session) return;
    if (session.stage === "result") return closeModal(modal.id);
    const current = session;
    const selected = current.rows.filter((row) => row.checked);
    if (!selected.length) return;
    try {
      const rows = selected.map((row) => current.inbound ? toStockRow(row) : toConsumptionRow(row, current.fridge.items));
      if (rows.reduce((total, row) => total + (row.count || 1), 0) > 50) throw new Error("每批最多 50 包，请减少勾选项");
      if (!current.inbound && new Set(rows.map((row) => row.id)).size !== rows.length) {
        throw new Error("两行选中了同一份库存，请重新指定");
      }
      const hashes = [...new Set(selected.map((row) => row.hash))];
      setSaving(true);
      confirm.textContent = "记账中…";
      const result = await api.confirmFridgeScan(current.mode, hashes, rows);
      if (current !== session) return;
      applyFridge(result.fridge);
      current.batch = result.batch;
      stage("result");
      visible("scan-undo", true);
      byId("scan-done").textContent = current.inbound ? `已放入 ${result.count} 包食材` : `已记录 ${result.count} 笔消耗`;
      const names = current.inbound ? rows.map((row) => `${row.name} × ${row.count}`) :
        rows.map((row) => current.fridge.items.find((item) => item.id === row.id).name);
      const skipped = current.rows.length - selected.length;
      byId("scan-summary").textContent = names.join("、") + (skipped ? `。已跳过 ${skipped} 项。` : "");
    } catch (error) {
      if (current === session) message("scan-error", errorText(error));
    } finally {
      setSaving(false);
      if (current === session && current.stage === "review") updateReview();
    }
  }

  undo.addEventListener("click", async () => {
    if (saving || !session?.batch) return;
    const current = session;
    setSaving(true);
    try {
      const result = await api.undoFridgeScan(current.batch);
      if (session !== current) return;
      applyFridge(result.fridge);
      visible("scan-undo", false);
      byId("scan-done").textContent = "已撤销，库存已恢复";
      byId("scan-summary").textContent = "";
      message("scan-error");
    } catch (error) {
      if (session === current) message("scan-error", errorText(error));
    } finally {
      setSaving(false);
    }
  });
  byId("scan-add").addEventListener("click", () => {
    const item = { name: "", count: 1, hash: session.hashes[0], checked: true, review: false, open: true };
    session.rows.push(session.inbound ? inRow(item) : { ...item, id: "", amount: "", candidates: [] });
    renderRows();
    list.lastElementChild.querySelector(session.inbound ? '[data-field="name"]' : "select").focus();
  });
  for (const button of document.querySelectorAll("[data-scan]")) {
    button.addEventListener("click", () => start(button.dataset.scan));
  }
  for (const input of [picker, camera]) {
    input.addEventListener("change", () => {
      const files = [...input.files];
      input.value = "";
      recognize(files);
    });
  }
  byId("scan-take").addEventListener("click", () => camera.click());
  byId("scan-pick").addEventListener("click", () => picker.click());
  byId("scan-reselect").addEventListener("click", () => start("in"));
  runShared.addEventListener("click", () => {
    if (!session?.sharedFiles) return;
    if (session.ready) recognize(session.sharedFiles);
    else start("in", { files: session.sharedFiles });
  });
  byId("scan-drop").addEventListener("dragover", (event) => event.preventDefault());
  byId("scan-drop").addEventListener("drop", (event) => {
    event.preventDefault();
    recognize([...event.dataTransfer.files]);
  });
  document.addEventListener("paste", (event) => {
    if (session?.stage !== "picker" || !byId("vision-modal").classList.contains("hidden")) return;
    const images = [...event.clipboardData.files].filter((file) => file.type.startsWith("image/"));
    if (images.length) {
      event.preventDefault();
      recognize(images);
    }
  });
  reset.addEventListener("click", () => {
    if (canLeaveScan()) start(session.mode);
  });
  confirm.addEventListener("click", submit);
  return {
    openSharedOrder: (share) => start("in", share),
    canClose: (id) => id === "vision-modal" ? vision.canClose() : canLeaveScan(),
    close(id) {
      if (id === modal.id) dispose();
      if (id === "vision-modal") vision.reset();
    }
  };
}
