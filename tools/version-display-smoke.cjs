"use strict";
// Electron 端到端烟测：验证「安装版无 state.json」场景下官方基线显示为随包基线常量
// （当前 v1.4.1），而非错误回退到定制版版本号；并验证设置面板版本行已渲染。
const electron = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const root = path.resolve(__dirname, "..");
const profile = path.join(root, "dist", "version-display-smoke-profile");
const result = path.join(root, "dist", "version-display-smoke.json");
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

      // 模拟安装版：state.json 不存在时 readBaseline 回退到随包基线
      const baseline = require('./upstream-baseline');
      const missing = require('node:path').join(require('node:os').tmpdir(), 'no-state-' + Date.now() + '.json');
      const installedBaseline = baseline.readBaseline(missing);
      const resolved = baseline.resolveBaseline(installedBaseline, require('./package.json').version);
      const panel = await win.webContents.executeJavaScript(\`(() => {
        window.appVersions && window.appVersions.get && window.appVersions.get();
        const el = document.getElementById('version-upstream');
        return { hasEl: !!el, text: el ? el.textContent : '' };
      })()\`);

      // 期望值取随包基线常量（随官方基线升级同步），且绝不能等于定制版号。
      const expectedBaseline = baseline.FALLBACK_BASELINE.version;
      const pass = installedBaseline === expectedBaseline && resolved === expectedBaseline
        && installedBaseline !== require('./package.json').version && panel.hasEl;
      if (!pass) throw new Error('version display mismatch: ' + JSON.stringify({ installedBaseline, resolved, panel }));
      fs.writeFileSync(${JSON.stringify(result)}, JSON.stringify({ ok: true, installedBaseline, resolved, panel }, null, 2));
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
