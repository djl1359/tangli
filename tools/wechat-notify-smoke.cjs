"use strict";
// Electron 端到端烟测：微信设置 IPC + 选项卡面板渲染 + 保存/预览。
const electron = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const root = path.resolve(__dirname, "..");
const profile = path.join(root, "dist", "wechat-notify-smoke-profile-" + Date.now() + "-" + process.pid);
const result = path.join(root, "dist", "wechat-notify-smoke.json");
fs.mkdirSync(profile, { recursive: true });
electron.app.setPath("appData", profile);

const entry = path.join(root, "main.js");
const instrument = `
app.whenReady().then(() => {
  win.show = () => {}; win.showInactive = () => {}; win.focus = () => {};
  setTimeout(async () => {
    try {
      runPs = async () => "OK detached=1";
      startDeskInput = () => {}; stopDeskInput = () => {};
      registerWallpaperHotkey = () => {}; unregisterWallpaperHotkey = () => {};
      balloon = () => {}; writePref = () => {};
      noticeEnabled = false; stopNoticeWatcher(); stopWechatWatcher();

      await new Promise((resolve) => {
        if (win.webContents.isLoading()) win.webContents.once('did-finish-load', resolve);
        else resolve();
      });

      const initial = await win.webContents.executeJavaScript('window.wechatSettings.get()');
      const panel = await win.webContents.executeJavaScript(\`(() => {
        const tabs = [...document.querySelectorAll('[data-fish-tab]')].map(b => b.dataset.fishTab);
        const panes = [...document.querySelectorAll('[data-fish-pane]')].map(p => p.dataset.fishPane);
        const needed = ['wechat-enabled','wechat-detail','wechat-preview'];
        return { tabs, panes, ids: needed.filter(id => document.getElementById(id)), bridge: !!window.wechatSettings };
      })()\`);
      const tabState = await win.webContents.executeJavaScript(\`(() => {
        const tab = document.querySelector('[data-fish-tab="notice"]');
        tab.click();
        const pane = document.querySelector('[data-fish-pane="notice"]');
        return { tabActive: tab.classList.contains('active'), paneActive: pane.classList.contains('active'), paneHidden: pane.hidden };
      })()\`);
      const saved = await win.webContents.executeJavaScript(\`window.wechatSettings.set({ enabled: true, detail: true })\`);
      const afterSave = await win.webContents.executeJavaScript(\`(() => ({
        enabled: document.getElementById('wechat-enabled').checked,
        detail: document.getElementById('wechat-detail').checked,
        detailDisabled: document.getElementById('wechat-detail').disabled
      }))()\`);
      const preview = await win.webContents.executeJavaScript('window.wechatSettings.preview()');

      const pass = initial && initial.enabled === true && initial.detail === false &&
        panel.bridge && panel.tabs.length === 3 && panel.panes.length === 3 && panel.ids.length === 3 &&
        tabState.tabActive && tabState.paneActive && tabState.paneHidden === false &&
        saved && saved.enabled === true && saved.detail === true &&
        afterSave.enabled === true && afterSave.detail === true && afterSave.detailDisabled === false &&
        preview === true;
      const expected = { initial, panel, tabState, saved, afterSave, preview };
      if (!pass) throw new Error('wechat smoke mismatch: ' + JSON.stringify(expected));
      fs.writeFileSync(${JSON.stringify(result)}, JSON.stringify({ ok: true, expected }, null, 2));
      app.quit();
    } catch (error) {
      fs.writeFileSync(${JSON.stringify(result)}, JSON.stringify({ ok: false, error: String(error.stack || error) }));
      app.exit(1);
    }
  }, 2400);
});`;
const target = new Module(entry, module);
target.filename = entry;
target.paths = Module._nodeModulePaths(root);
target._compile(fs.readFileSync(entry, "utf8") + instrument, entry);
