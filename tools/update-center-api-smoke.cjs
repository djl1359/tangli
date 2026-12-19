"use strict";
// Electron 端到端烟测：不 stub fetchReleaseInfo，真实访问 GitHub Releases API，
// 验证两条「最新版」确实来自网络，且「完整说明」指向精确 tag。
// 与 tools/update-center-smoke.cjs（桩函数 / 离线 UI 烟测）互补。
const electron = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const root = path.resolve(__dirname, "..");
const profile = path.join(root, "dist", "update-center-api-smoke-profile");
const result = path.join(root, "dist", "update-center-api-smoke.json");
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

      const CONFIG = require('./release-notes.json');
      const install = require('./silent-installer');
      const apiCustom = install.latestReleaseApiURL(CONFIG.custom.repository);
      const apiOriginal = install.latestReleaseApiURL(CONFIG.original.repository);

      // 关键：不替换 fetchReleaseInfo，走真实网络查询。
      const model = await buildUpdateCenterVersions();
      const strict = (v) => /^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)$/.test(v || '');
      const customLatest = model.versions.customLatest;
      const originalLatest = model.versions.originalLatest;
      const notes = model.buttons.map((b) => b.url);

      const expected = {
        apiCustom, apiOriginal, customLatest, originalLatest,
        warnings: model.warnings, notes,
        rows: model.rows.map((r) => [r.label, r.value, r.clickable]),
        upToDate: model.upToDate,
        title: model.title,
      };
      const pass = apiCustom === 'https://api.github.com/repos/djl1359/tangli/releases/latest' &&
        apiOriginal === 'https://api.github.com/repos/devin2255/tangli/releases/latest' &&
        strict(customLatest) && strict(originalLatest) &&
        model.customLatestAvailable === true && model.originalLatestAvailable === true &&
        model.warnings.length === 0 &&
        notes[0] === 'https://github.com/devin2255/tangli/releases/tag/v' + originalLatest &&
        notes[1] === 'https://github.com/djl1359/tangli/releases/tag/v' + customLatest &&
        model.rows[1].value === customLatest && model.rows[3].value === originalLatest;
      if (!pass) throw new Error('update center API smoke mismatch: ' + JSON.stringify(expected));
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
