"use strict";

// 端到端 DOM 回归烟测：更新中心按钮、设置保存、走马灯悬停忽略、桌面模式控件。
// 使用真实 Electron 页面 + 轻量 IPC 桩，不依赖网络与真实通知源。
const assert = require("node:assert/strict");
const { app, BrowserWindow, session } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "tangli-ui-regression-"));
app.setPath("userData", profile);
const preload = path.join(profile, "stub-preload.cjs");
fs.writeFileSync(preload, `
  const { contextBridge } = require("electron");
  const calls = [];
  const listeners = {};
  const record = (name, value) => { calls.push({ name, value }); return value; };
  const on = (name) => (cb) => { (listeners[name] ||= []).push(cb); };
  contextBridge.exposeInMainWorld("__smoke", {
    calls: () => calls,
    emit: (name, value) => (listeners[name] || []).forEach((cb) => cb(value)),
  });
  contextBridge.exposeInMainWorld("wallpaper", {
    state: async () => ({ on: false }),
    toggle: async () => { record("toggle"); return { on: true }; },
    onChange: on("wallpaper:change"),
    onNotice: on("wallpaper:notice"),
    onNoticeSettings: on("wallpaper:notice-settings"),
    onOpenNoticeSettings: on("wallpaper:open-notice-settings"),
    ignoreNotice: async (source) => { record("ignoreNotice", source); return true; },
    save: async (value) => { record("save", value); return value; },
  });
  contextBridge.exposeInMainWorld("noticeSettings", {
    get: async () => ({ enabled: true, speed: "normal", repeats: 5, sources: { wechat: true, qq: true, system: true } }),
    set: async (value) => { record("noticeSettings:set", value); return value; },
    preview: async () => { record("noticeSettings:preview"); return true; },
  });
  contextBridge.exposeInMainWorld("wechatSettings", {
    get: async () => ({ enabled: true, detail: false }),
    set: async (value) => { record("wechatSettings:set", value); return value; },
    preview: async () => true,
    onChange: on("wechat:settings"),
  });
  contextBridge.exposeInMainWorld("appVersions", { get: async () => ({ upstream: "1.5.1", local: "1.5.3" }) });
  contextBridge.exposeInMainWorld("appUpdates", {
    check: async () => { record("updateCenter:check"); return true; },
    openCenter: async () => { record("updateCenter:open"); return true; },
  });
  contextBridge.exposeInMainWorld("appSettings", { export: async () => ({ ok: true }), import: async () => ({ ok: true }) });
  contextBridge.exposeInMainWorld("diagnostics", { open: async () => true });
  contextBridge.exposeInMainWorld("scenePreview", { state: async () => ({}), set: () => {}, onChange: () => {}, hour: () => {} });
  contextBridge.exposeInMainWorld("desktopTools", {
    open: () => {}, editTask: async () => {}, prompt: async () => null,
    arrangeIcons: async () => { record("arrangeIcons"); return true; },
    restoreIconPositions: async () => { record("restoreIconPositions"); return true; },
  });
  contextBridge.exposeInMainWorld("pondDeskBridge", { setDragRegions: () => {}, addControl: () => {}, removeControl: () => {} });
  contextBridge.exposeInMainWorld("updateCenter", {
    versions: async () => ({}),
    install: async (target) => { record("updateCenter:install", target); return { ok: true }; },
    upgradeBaseline: async () => { record("updateCenter:upgradeBaseline"); return { ok: true }; },
    openNotes: async (url) => { record("updateCenter:openNotes", url); return true; },
    close: async () => { record("updateCenter:close"); return true; },
    resize: () => {},
    onProgress: () => {},
  });
`);

async function loadPage(file) {
  const win = new BrowserWindow({ width: 1280, height: 800, show: false,
    webPreferences: { preload, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  win.webContents.on("console-message", (_e, level, message) => {
    if (level >= 2) console.error("[page]", message);
  });
  win.webContents.on("render-process-gone", (_e, details) => console.error("[gone]", details.reason));
  await win.loadFile(path.join(root, "web", file));
  return win;
}

app.whenReady().then(async () => {
  const wins = [];
  try {
    session.defaultSession.webRequest.onBeforeRequest((details, done) => done({ cancel: /^https?:/i.test(details.url) }));
    const pond = await loadPage("index.html"); wins.push(pond);
    const run = (code) => pond.webContents.executeJavaScript(code);

    // 1) 设置面板：四标签页、设置保存、版本信息、诊断入口。
    const tabs = await run('Array.from(document.querySelectorAll("[data-fish-tab]")).map(n=>n.dataset.fishTab)');
    assert.deepEqual(tabs, ["pond", "look", "notice", "about"]);
    await run('document.getElementById("btn-fish").click()');
    const deadline = Date.now() + 8000;
    while (!(await run('!!document.getElementById("fish-count-goldfish")?.value'))) {
      if (Date.now() >= deadline) throw new Error("鱼群控件未初始化");
      await new Promise((r) => setTimeout(r, 100));
    }
    const savedFish = await run(`(() => {
      document.getElementById("overlay-fish").classList.remove("hidden");
      document.getElementById("fish-defaults").click();
      document.getElementById("fish-save").click();
      const closed = document.getElementById("overlay-fish").classList.contains("hidden");
      document.getElementById("overlay-fish").classList.remove("hidden");
      const enabled = document.getElementById("notice-enabled");
      enabled.checked = false; enabled.dispatchEvent(new Event("change", { bubbles: true }));
      document.getElementById("diag-open").click();
      document.getElementById("about-check-updates").click();
      return { closed, counts: Pond.getFishCounts() };
    })()`);
    await new Promise((r) => setTimeout(r, 150));
    const calls = await run("window.__smoke.calls()");
    assert.equal(savedFish.closed, true, "保存鱼群设置后应关闭设置面板");
    assert.ok(Object.keys(savedFish.counts).length > 0, "鱼群设置应生效");
    assert.ok(calls.some((c) => c.name === "noticeSettings:set" && c.value.enabled === false), "应保存走马灯设置");
    assert.ok(calls.some((c) => c.name === "updateCenter:check"), "检查更新按钮应可用");
    // Esc 关闭弹窗
    await run('document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))');
    assert.equal(await run('document.getElementById("overlay-fish").classList.contains("hidden")'), true);

    // 2) 走马灯悬停忽略：点击 persistent 提醒应调用 ignoreNotice 并隐藏。
    const marquee = await run(`(() => {
      window.noticeMarquee.show("微信有未读消息 · 点击忽略", null, { persistent: true, source: "wechat" });
      const track = document.getElementById("notice-marquee-text");
      track.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
      const paused = window.noticeMarquee.state().paused;
      track.click();
      return paused;
    })()`);
    assert.equal(marquee, true, "悬停应暂停滚动");
    await new Promise((r) => setTimeout(r, 100));
    assert.ok((await run("window.__smoke.calls()")).some((c) => c.name === "ignoreNotice" && c.value === "wechat"));

    // 3) 桌面模式控件工厂：平铺态下 select 弹层与 Esc 恢复焦点。
    const desktop = await run(`(() => {
      document.body.classList.add("wallpaper-mode");
      const sel = document.querySelector("select");
      sel.click();
      const popup = document.querySelector(".desktop-option-popup");
      const opened = !!popup;
      const types = window.desktopControls.types().map(t=>t.kind);
      const checklist = window.desktopControls.audit();
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      return { opened, closed: !document.querySelector(".desktop-option-popup"), types, checklist: checklist.length };
    })()`);
    assert.equal(desktop.opened, true, "平铺态应弹出 DOM 选项层");
    assert.equal(desktop.closed, true, "Esc 应关闭弹层");
    assert.deepEqual(desktop.types, ["select", "range", "color", "text"]);
    assert.ok(desktop.checklist > 10, "回归清单应覆盖设置面板控件");

    // 3b) 全屏/铺桌面时右键菜单应含「排列桌面图标」与「恢复桌面图标位置」。
    const arrange = await run(`(() => {
      window.__smoke.emit("wallpaper:change", true);
      document.getElementById("pond").dispatchEvent(new MouseEvent("contextmenu", { clientX: 120, clientY: 120, bubbles: true, cancelable: true }));
      const labels = Array.from(document.querySelectorAll("#menu button")).map(b=>b.textContent);
      const hit = Array.from(document.querySelectorAll("#menu button")).find(b=>b.textContent === "排列桌面图标");
      hit?.click();
      return labels;
    })()`);
    assert.ok(arrange.includes("排列桌面图标"), "铺桌面右键菜单应含排列桌面图标");
    assert.ok(arrange.includes("恢复桌面图标位置"), "铺桌面右键菜单应含恢复图标位置");
    await new Promise((r) => setTimeout(r, 100));
    assert.ok((await run("window.__smoke.calls()")).some((c) => c.name === "arrangeIcons"), "排列桌面图标应调用 IPC");

    // 4) 更新中心按钮。
    const uc = await loadPage("update-center.html"); wins.push(uc);
    await uc.webContents.executeJavaScript(`(() => {
      document.getElementById("btn-close").click();
      const install = document.querySelector("#versions .row .btn") || document.querySelector(".btn");
      if (install && install.dataset.install) install.click();
    })()`);
    await new Promise((r) => setTimeout(r, 100));
    const ucCalls = await uc.webContents.executeJavaScript("window.__smoke.calls()");
    assert.ok(ucCalls.some((c) => c.name === "updateCenter:close"), "更新中心关闭按钮应绑定 IPC");

    console.log(JSON.stringify({ ok: true, tabs, checklist: desktop.checklist, calls: calls.length }, null, 2));
  } finally {
    for (const w of wins) if (!w.isDestroyed()) w.destroy();
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) {}
    app.quit();
  }
});
