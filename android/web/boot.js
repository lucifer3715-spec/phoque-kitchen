import { api, clearOfflineData } from "../js/api.js";

function passwords(local, editing) {
  const dialog = document.createElement("dialog");
  dialog.style.cssText = "width:100%;max-width:100%;height:100%;max-height:100%;border:0;padding:0;background:var(--bg-cream);overflow:auto";
  dialog.innerHTML = `
    <section class="lock-screen">
      <div class="lock-sky-arch"></div>
      <div class="lock-card">
        <img width="76" height="76" style="border-radius:24px;margin-bottom:10px" src="/icons/icon-192.png" alt="">
        <h1 class="lock-title">${editing ? "修改本机密码" : "阿咩豹的小厨房"}</h1>
        <p class="lock-subtitle">${editing ? "请重新填写访客密码，留空将关闭访客访问。" : "设置家庭密码，解锁这台手机上的小厨房。<br>访客只能浏览菜谱和买菜好物。"}</p>
        <form class="login-form">
          ${editing ? '<div class="passcode-input-wrap"><input name="current" type="password" autocomplete="current-password" required placeholder="当前家庭密码"></div>' : ''}
          <div class="passcode-input-wrap"><input name="family" type="password" autocomplete="new-password" required maxlength="128" placeholder="${editing ? "新" : ""}家庭密码"></div>
          <div class="passcode-input-wrap"><input name="confirm" type="password" autocomplete="new-password" required maxlength="128" placeholder="再次输入家庭密码"></div>
          <div class="passcode-input-wrap"><input name="guest" type="password" autocomplete="new-password" maxlength="128" placeholder="访客密码（可选）"></div>
          <p class="form-error hidden" role="alert"></p>
          <button class="btn btn-primary btn-lg btn-block" type="submit">${editing ? "保存密码" : "进入小厨房"}</button>
          ${editing ? '<button type="button" class="mini-link-btn">取消</button>' : ''}
        </form>
        <p class="lock-hint">数据仅保存在本机，卸载后会删除。<br>请记住密码，定期在设置中导出备份。</p>
      </div>
    </section>`;
  document.body.append(dialog);
  dialog.showModal();
  const form = dialog.querySelector("form");
  const submit = form.querySelector('[type="submit"]');
  const message = form.querySelector('[role="alert"]');
  const cancel = () => { if (editing && !submit.disabled) dialog.close(); };
  dialog.oncancel = e => { e.preventDefault(); cancel(); };
  dialog.onclose = () => dialog.remove();
  dialog.querySelector('[type="button"]')?.addEventListener("click", cancel);
  window.closeAndroidPasswords = () => {
    if (!dialog.open) return false;
    cancel();
    return true;
  };
  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const { current, family, confirm, guest } = Object.fromEntries(new FormData(form));
    submit.disabled = true;
    const label = submit.textContent;
    submit.textContent = "正在保存…";
    try {
      if (!family.trim() || family !== confirm) throw Error("请输入两次相同的家庭密码");
      if (guest && (!guest.trim() || guest === family)) throw Error("请为访客设置不同的密码，或留空");
      if (editing) await local.changeLocalPasswords(current, family, guest);
      else await local.setupLocalPasswords(family, guest);
    } catch (error) {
      message.textContent = error.message;
      message.classList.remove("hidden");
      submit.textContent = label;
      submit.disabled = false;
      return;
    }
    clearOfflineData();
    try {
      if (!editing) local.installLocalApi();
      await api.login(family);
    } finally {
      location.reload();
    }
  };
}

async function boot() {
  if (!window.KitchenNative || !crypto.randomUUID || !window.structuredClone) {
    throw new Error("请更新 Android 系统 WebView 或 Chrome 后重新打开。");
  }
  const local = await import("./local-api.js");
  if (!local.hasLocalPasswords()) {
    passwords(local, false);
    return;
  }
  local.installLocalApi();
  window.changeLocalPasswords = () => passwords(local, true);
  await import("../js/app.js");
}

boot().catch(error => {
  const message = document.createElement("p");
  message.style.cssText = "padding:36px;line-height:1.8";
  message.textContent = "小厨房启动失败。" + error.message;
  document.body.prepend(message);
});
