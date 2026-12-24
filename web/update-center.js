(() => {
  "use strict";
  const api = window.updateCenter;
  if (!api) return;

  const el = (id) => document.getElementById(id);
  const headline = el("headline");
  const subhead = el("subhead");
  const versions = el("versions");
  const progressWrap = el("progress-wrap");
  const progressFill = el("progress-fill");
  const progressText = el("progress-text");
  const progressPercent = el("progress-percent");
  const notice = el("notice");
  const baselineAction = el("baseline-action");
  const btnBaseline = el("btn-baseline-upgrade");
  const baselineHint = el("baseline-hint");
  let model = null;
  let busy = false;

  function showNotice(text, isError, done) {
    if (!text) { notice.classList.add("hidden"); return; }
    notice.textContent = text;
    notice.classList.toggle("error", !!isError);
    notice.classList.toggle("done", !!done && !isError);
    notice.classList.remove("hidden");
  }

  function render(m) {
    model = m;
    const upgradeMode = m.baselineUpgrade && m.baselineUpgrade.mode;
    const isPackage = upgradeMode === "package";
    headline.textContent = m.title;
    if (m.customUpdatable) {
      subhead.textContent = "点击带 ↻ 的版本号可自动下载并静默安装";
    } else if (m.baselineUpgradable && isPackage) {
      subhead.textContent = "定制版已是最新；原版基础可一键升级（保留定制功能）";
    } else if (m.baselineUpgradable) {
      subhead.textContent = "定制版已是最新；原版基础可三方合并升级";
    } else if (m.originalUpdatable) {
      subhead.textContent = "定制版已是最新；原版版本仅供查看说明";
    } else {
      subhead.textContent = "原版与定制版均已是最新";
    }
    versions.replaceChildren();
    for (const row of m.rows) {
      const line = document.createElement("div");
      line.className = "row";
      const label = document.createElement("span");
      label.className = "label";
      label.textContent = row.label;
      const value = document.createElement("span");
      value.className = "value" + (row.unavailable ? " unavailable" : row.clickable ? " clickable" : row.target ? " latest" : "");
      value.textContent = row.value;
      if (row.unavailable) value.title = "网络版本查询失败，最新版本暂不可用";
      if (row.referenceOnly) {
        value.classList.add("reference");
        value.title = row.upgradeAvailable
          ? (m.baselineUpgrade && m.baselineUpgrade.mode === "package"
            ? "可用下方按钮升级原版基础（安装已合并原版的定制版升级包，保留定制功能）"
            : "可用下方按钮升级本地原版基础（三方合并，保留定制功能）")
          : "原版仅供查看说明，覆盖安装会丢失本地定制功能";
        const tag = document.createElement("span");
        tag.className = "ref-tag";
        tag.textContent = "仅供参考";
        line.append(label, value, tag);
      } else {
        value.title = row.value;
        if (row.clickable && row.target) {
          value.addEventListener("click", () => startUpdate(row.target, value));
        }
        line.append(label, value);
      }
      versions.append(line);
    }
    const noticeText = m.customUpdatable
      ? "更新将完全退出塘里、静默安装并自动重新打开；池塘设置会保留。"
      : (m.originalNotice || "");
    // 网络版本查询失败时不静默伪装：明确告知「最新版」不可用，且完整说明仍打开最新版说明页。
    const warnings = Array.isArray(m.warnings) ? m.warnings : [];
    if (warnings.length) {
      subhead.textContent = "本地版本读取成功，网络版本暂不可用";
      showNotice([warnings.join("；") + "，最新版暂不可用（显示 —）", noticeText].filter(Boolean).join("；"), false);
    } else {
      showNotice(noticeText, false);
    }

    // 原版基础升级动作：源码工作区为三方合并，安装版为定制版升级包；官方确有新版且可用时显示。
    const action = (Array.isArray(m.actions) ? m.actions : []).find((a) => a.target === "baseline");
    const showAction = !!(m.baselineUpgradable && action && action.enabled);
    baselineAction.classList.toggle("hidden", !showAction);
    btnBaseline.textContent = showAction ? (action.label || "升级原版基础") : "升级原版基础";
    const pkgVersion = m.baselineUpgrade && m.baselineUpgrade.packageVersion;
    baselineHint.textContent = isPackage
      ? `下载并安装已合并原版 v${m.baselineUpgrade.version} 的定制版升级包 v${pkgVersion}；仅替换程序文件，升级前自动备份，保留全部定制功能与个人数据`
      : "下载官方新版源码做三方合并；升级前自动备份，升级后校验并保留全部定制功能";
  }

  async function refresh() {
    try {
      const m = await api.versions();
      if (m && m.error) { headline.textContent = "检查更新失败"; subhead.textContent = ""; showNotice(m.error, true); return; }
      render(m);
    } catch (error) {
      headline.textContent = "检查更新失败";
      showNotice(String(error && error.message || error), true);
    }
  }

  function setBusy(on) {
    busy = on;
    progressWrap.classList.toggle("hidden", !on);
    for (const node of versions.querySelectorAll(".value.clickable")) node.classList.toggle("busy", on);
    el("btn-original-notes").disabled = on;
    el("btn-custom-notes").disabled = on;
    btnBaseline.disabled = on;
  }

  function onProgress(event) {
    const percent = Math.max(0, Math.min(100, Number(event.percent) || 0));
    progressFill.style.width = percent + "%";
    progressPercent.textContent = percent + "%";
    progressText.textContent = event.text || "处理中…";
  }

  async function startUpdate(target, valueEl) {
    if (busy || !model) return;
    setBusy(true);
    showNotice("正在准备更新…", false);
    onProgress({ percent: 0, text: "准备中…" });
    valueEl.classList.remove("clickable");
    valueEl.classList.add("busy");
    try {
      const result = await api.install(target);
      if (result && result.error) throw new Error(result.error);
      // 主进程即将退出并交给静默安装助手；保持窗口显示状态提示。
      headline.textContent = "更新已就绪";
      subhead.textContent = "塘里即将退出，安装完成后会自动打开新版本";
      showNotice("请不要手动关闭或强制结束进程。", false);
    } catch (error) {
      setBusy(false);
      headline.textContent = "更新未完成";
      showNotice(String(error && error.message || error), true);
      if (valueEl) { valueEl.classList.remove("busy"); valueEl.classList.add("clickable"); }
    }
  }

  async function startBaselineUpgrade() {
    if (busy || !model || !model.baselineUpgradable) return;
    setBusy(true);
    showNotice("正在准备升级原版基础…", false);
    onProgress({ percent: 0, text: "准备中…" });
    try {
      const result = await api.upgradeBaseline();
      if (result && result.error) throw new Error(result.error);
      if (result && result.ok && result.mode === "package") {
        // 安装版：升级包已下载并交给静默安装助手，主进程即将退出；保持忙碌态。
        headline.textContent = result.headline || "原版基础升级包已就绪";
        subhead.textContent = "塘里即将退出并安装新版，完成后会自动打开（定制功能与个人数据保留）";
        showNotice(result.message || "正在安装升级包…", false);
        return;
      }
      setBusy(false);
      if (result && result.ok) {
        // 合并完成后重新取模型：当前原版版本行会显示新的本地基线。
        await refresh();
        showNotice(result.message || "原版基础升级完成，定制功能完整保留。", false, true);
      } else {
        showNotice((result && result.message) || "原版基础升级未完成。", true);
      }
    } catch (error) {
      setBusy(false);
      showNotice(String(error && error.message || error), true);
    }
  }

  // 无边框透明窗口只显示中间的圆角卡片：把卡片实际外形（含 20px 透明留白）
  // 同步给主进程调整窗口尺寸；进度条、提示、升级区出现/隐藏时自动跟随。
  const card = document.querySelector(".card");
  const CARD_MARGIN = 40;
  let lastCardSize = "";
  function syncWindowSize() {
    if (!card || typeof api.resize !== "function") return;
    const rect = card.getBoundingClientRect();
    const width = Math.ceil(rect.width) + CARD_MARGIN;
    const height = Math.ceil(rect.height) + CARD_MARGIN;
    const key = width + "x" + height;
    if (key === lastCardSize) return;
    lastCardSize = key;
    api.resize(width, height);
  }
  // MutationObserver 在内容/隐藏类变化的微任务里立即同步，不依赖渲染帧；
  // 窗口隐藏或后台节流时 ResizeObserver 可能延后，二者互补避免窗口尺寸滞后。
  if (typeof MutationObserver !== "undefined") {
    new MutationObserver(syncWindowSize).observe(card, {
      childList: true, subtree: true, characterData: true, attributes: true,
    });
  }
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(syncWindowSize).observe(card);
  window.addEventListener("resize", syncWindowSize);
  syncWindowSize();

  api.onProgress(onProgress);
  btnBaseline.addEventListener("click", startBaselineUpgrade);
  el("btn-close").addEventListener("click", () => api.close());
  el("btn-dismiss").addEventListener("click", () => api.close());
  el("btn-original-notes").addEventListener("click", () => {
    const url = model && model.buttons.find((b) => b.target === "notes-original");
    if (url) api.openNotes(url.url);
  });
  el("btn-custom-notes").addEventListener("click", () => {
    const url = model && model.buttons.find((b) => b.target === "notes-custom");
    if (url) api.openNotes(url.url);
  });
  refresh();
})();
