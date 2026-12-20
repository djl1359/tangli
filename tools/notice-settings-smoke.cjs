"use strict";
// Electron 端到端烟测：走马灯设置 IPC + 设置面板渲染 + 保存/过滤/预览。
const electron = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const root = path.resolve(__dirname, "..");
const profile = path.join(root, "dist", "notice-settings-smoke-profile-" + Date.now() + "-" + process.pid);
const result = path.join(root, "dist", "notice-settings-smoke.json");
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
      noticeEnabled = false; stopNoticeWatcher();

      await new Promise((resolve) => {
        if (win.webContents.isLoading()) win.webContents.once('did-finish-load', resolve);
        else resolve();
      });

      const initial = await win.webContents.executeJavaScript('window.noticeSettings.get()');
      const panel = await win.webContents.executeJavaScript(\`(() => {
        const needed = ['notice-enabled','notice-type-wechat','notice-type-qq','notice-type-system','notice-type-desktop','notice-speed','notice-repeats','notice-preview'];
        return { ids: needed.filter(id => document.getElementById(id)), bridge: !!window.noticeSettings };
      })()\`);
      const saved = await win.webContents.executeJavaScript(\`window.noticeSettings.set({
        enabled: true, sources: { wechat: false, qq: true, system: true, desktop: true },
        speed: 'fast', repeats: 8
      })\`);
      const afterSave = await win.webContents.executeJavaScript(\`(() => ({
        enabled: document.getElementById('notice-enabled').checked,
        repeats: document.getElementById('notice-repeats').value,
        speed: document.getElementById('notice-speed').value,
        wechat: document.getElementById('notice-type-wechat').checked
      }))()\`);
      const model = publishNoticeMarquee('测试过滤', 'wechat');
      const allowed = publishNoticeMarquee('测试允许', 'qq');
      const preview = await win.webContents.executeJavaScript('window.noticeSettings.preview()');

      const pass = initial && initial.enabled === true && initial.repeats === 5 &&
        panel.bridge && panel.ids.length === 8 &&
        saved && saved.speed === 'fast' && saved.repeats === 8 && saved.sources.wechat === false &&
        afterSave.speed === 'fast' && afterSave.repeats === '8' && afterSave.wechat === false &&
        model === null && allowed !== null && preview === true;
      const expected = { initial, panel, saved, afterSave, filtered: model === null, allowed: !!allowed, preview };
      if (!pass) throw new Error('notice settings mismatch: ' + JSON.stringify(expected));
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
