const STEPS_STORAGE_KEY = "ameibao_steps_done_v1";

function loadStepsMap() {
  try {
    const raw = sessionStorage.getItem(STEPS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveStepsMap(map) {
  try {
    sessionStorage.setItem(STEPS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function getDoneSteps(recipeId) {
  if (!recipeId) return new Set();
  const map = loadStepsMap();
  const arr = Array.isArray(map[recipeId]) ? map[recipeId] : [];
  return new Set(arr.filter((n) => Number.isInteger(n) && n >= 0));
}

export function toggleDoneStep(recipeId, idx) {
  if (!recipeId || !Number.isInteger(idx) || idx < 0) return new Set();
  const map = loadStepsMap();
  const set = new Set(Array.isArray(map[recipeId]) ? map[recipeId] : []);
  if (set.has(idx)) set.delete(idx);
  else set.add(idx);
  if (set.size > 0) map[recipeId] = Array.from(set);
  else delete map[recipeId];
  saveStepsMap(map);
  return set;
}

export function clearDoneSteps(recipeId) {
  if (!recipeId) return;
  const map = loadStepsMap();
  if (recipeId in map) {
    delete map[recipeId];
    saveStepsMap(map);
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

export function formatCountdown(totalSec) {
  const sec = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function playGentleChime() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const notes = [659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const start = ctx.currentTime + i * 0.18;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.16, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.36);
    });
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 1500);
  } catch {
    // ignore audio playback restrictions
  }
}

export function createCookingTimerManager({ barEl, onJumpRecipe, onTimerComplete } = {}) {
  let timers = [];
  let nextId = 1;
  let tickInterval = null;

  function render() {
    if (!barEl) return;
    if (timers.length === 0) {
      barEl.classList.add("hidden");
      barEl.innerHTML = "";
      return;
    }
    barEl.classList.remove("hidden");
    barEl.innerHTML = timers
      .map((t) => {
        const isUrgent = !t.finished && t.remainingSec <= 10;
        const statusCls = t.finished ? "finished" : isUrgent ? "urgent" : t.paused ? "paused" : "";
        const timeText = t.finished ? "⏰ 到点啦" : formatCountdown(t.remainingSec);
        return `
          <div class="cooking-timer-pill ${statusCls}" data-timer-id="${t.id}">
            <button type="button" class="timer-jump-btn" data-timer-jump="${escapeHtml(
              t.recipeId || ""
            )}" title="回到菜谱查看步骤">
              <span class="timer-title">${escapeHtml(t.recipeTitle || "做菜计时")}</span>
              <span class="timer-label">${escapeHtml(t.label)}</span>
            </button>
            <span class="timer-clock">${timeText}</span>
            <div class="timer-controls">
              ${
                t.finished
                  ? ""
                  : `<button type="button" class="timer-mini-btn" data-timer-toggle="${t.id}" aria-label="${
                      t.paused ? "继续计时" : "暂停计时"
                    }">${t.paused ? "▶️" : "⏸️"}</button>`
              }
              <button type="button" class="timer-mini-btn" data-timer-add1m="${t.id}" title="加 1 分钟">+1m</button>
              <button type="button" class="timer-mini-btn danger" data-timer-close="${t.id}" aria-label="关闭计时器">✕</button>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function ensureTicker() {
    const hasActive = timers.some((t) => !t.finished && !t.paused);
    if (hasActive && !tickInterval) {
      tickInterval = setInterval(() => {
        let changed = false;
        for (const t of timers) {
          if (t.finished || t.paused) continue;
          if (t.remainingSec > 0) {
            // WebView 后台可能暂停回调，回到前台时按截止时间补算。
            t.remainingSec = Math.max(0, Math.ceil((t.endsAt - Date.now()) / 1000));
            changed = true;
            if (t.remainingSec <= 0) {
              t.finished = true;
              playGentleChime();
              if (navigator.vibrate) {
                navigator.vibrate([200, 100, 200]);
              }
              onTimerComplete?.({ ...t });
            }
          }
        }
        if (changed) render();
        if (!timers.some((t) => !t.finished && !t.paused) && tickInterval) {
          clearInterval(tickInterval);
          tickInterval = null;
        }
      }, 1000);
    } else if (!hasActive && tickInterval) {
      clearInterval(tickInterval);
      tickInterval = null;
    }
  }

  if (barEl) {
    barEl.addEventListener("click", (e) => {
      const jumpBtn = e.target.closest("[data-timer-jump]");
      if (jumpBtn) {
        const rid = jumpBtn.dataset.timerJump;
        if (rid) onJumpRecipe?.(rid);
        return;
      }
      const toggleBtn = e.target.closest("[data-timer-toggle]");
      if (toggleBtn) {
        const id = Number(toggleBtn.dataset.timerToggle);
        const timer = timers.find((t) => t.id === id);
        if (timer && !timer.finished) {
          timer.paused = !timer.paused;
          if (!timer.paused) timer.endsAt = Date.now() + timer.remainingSec * 1000;
          ensureTicker();
          render();
        }
        return;
      }
      const addBtn = e.target.closest("[data-timer-add1m]");
      if (addBtn) {
        const id = Number(addBtn.dataset.timerAdd1m);
        const timer = timers.find((t) => t.id === id);
        if (timer) {
          timer.remainingSec += 60;
          timer.endsAt = Date.now() + timer.remainingSec * 1000;
          timer.finished = false;
          timer.paused = false;
          ensureTicker();
          render();
        }
        return;
      }
      const closeBtn = e.target.closest("[data-timer-close]");
      if (closeBtn) {
        const id = Number(closeBtn.dataset.timerClose);
        timers = timers.filter((t) => t.id !== id);
        ensureTicker();
        render();
      }
    });
  }

  return {
    addTimer({ recipeId = "", recipeTitle = "", label = "倒计时", seconds = 60 }) {
      const sec = Math.max(1, Math.round(Number(seconds) || 60));
      const endsAt = Date.now() + sec * 1000;
      const existing = timers.find(
        (t) => t.recipeId === recipeId && t.label === label && !t.finished
      );
      if (existing) {
        existing.remainingSec = sec;
        existing.endsAt = endsAt;
        existing.totalSec = sec;
        existing.paused = false;
      } else {
        timers.push({
          id: nextId++,
          recipeId,
          recipeTitle,
          label,
          remainingSec: sec,
          endsAt,
          totalSec: sec,
          paused: false,
          finished: false
        });
      }
      ensureTicker();
      render();
    },
    clearAll() {
      timers = [];
      ensureTicker();
      render();
    }
  };
}

export function createWakeLockController({ onStatusChange, onUnsupported } = {}) {
  const wakeState = {
    wanted: false,
    active: false,
    sentinel: null
  };

  async function acquire() {
    if (!window.KitchenNative && !("wakeLock" in navigator)) {
      onUnsupported?.();
      return false;
    }
    try {
      if (window.KitchenNative) {
        window.KitchenNative.keepAwake(true);
        wakeState.active = true;
        onStatusChange?.(wakeState);
        return true;
      }
      if (wakeState.sentinel) {
        await wakeState.sentinel.release().catch(() => {});
      }
      const sentinel = await navigator.wakeLock.request("screen");
      wakeState.sentinel = sentinel;
      wakeState.active = true;
      sentinel.addEventListener("release", () => {
        wakeState.active = false;
        wakeState.sentinel = null;
        onStatusChange?.(wakeState);
      });
      onStatusChange?.(wakeState);
      return true;
    } catch {
      wakeState.active = false;
      onStatusChange?.(wakeState);
      return false;
    }
  }

  async function release() {
    if (wakeState.active && window.KitchenNative) window.KitchenNative.keepAwake(false);
    wakeState.wanted = false;
    wakeState.active = false;
    if (wakeState.sentinel) {
      const s = wakeState.sentinel;
      wakeState.sentinel = null;
      await s.release().catch(() => {});
    }
    onStatusChange?.(wakeState);
  }

  async function restoreIfNeeded(isDetailOpen) {
    if (wakeState.wanted && !wakeState.active && isDetailOpen) {
      await acquire();
    }
  }

  return {
    state: wakeState,
    setWanted(val) {
      wakeState.wanted = Boolean(val);
    },
    acquire,
    release,
    restoreIfNeeded
  };
}
