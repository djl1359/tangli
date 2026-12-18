// Electron integration smoke test for the update-center window and its IPC.
const electron = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const root = path.resolve(__dirname, "..");
const profile = path.join(root, "dist", "update-center-smoke-profile");
const result = path.join(root, "dist", "update-center-smoke.json");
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

      // 固定版本查询结果，避免烟测依赖网络。
      fetchReleaseInfo = async (repo) => {
        if (repo.indexOf('djl1359') >= 0) return { version: '1.4.13', assets: [] };
        return { version: '1.4.1', assets: [] };
      };

      const model = await buildUpdateCenterVersions();
      const opened = [];
      shell.openExternal = async (url) => { opened.push(url); };

      // 构造一个真实 BrowserWindow 加载更新中心页面。
      openUpdateCenter();
      await new Promise((resolve, reject) => {
        const wc = updateCenterWindow.webContents;
        wc.once('did-finish-load', resolve);
        wc.once('did-fail-load', (e, code, desc) => reject(new Error(desc)));
      });
      const rendered = await updateCenterWindow.webContents.executeJavaScript('document.querySelectorAll("#versions .row").length');
      const labels = await updateCenterWindow.webContents.executeJavaScript(
        'Array.from(document.querySelectorAll("#versions .row .label")).map(n=>n.textContent)');
      const headline = await updateCenterWindow.webContents.executeJavaScript('document.getElementById("headline").textContent');
      const versionResult = await ipcMain.emit;
      const originalTag = await updateCenterWindow.webContents.executeJavaScript(
        'document.querySelectorAll("#versions .row .ref-tag").length');

      const expected = {
        upToDate: model.upToDate,
        rows: model.rows.map(r => [r.label, r.value, r.clickable]),
        title: model.title,
        renderedRows: rendered,
        labels,
        headline,
        originalInstallDisabled: model.originalInstallDisabled,
        originalTargetExists: Object.prototype.hasOwnProperty.call(model.installTargets, 'original'),
        originalReferenceTags: originalTag,
      };
      const pass = rendered === 4 &&
        JSON.stringify(labels) === JSON.stringify(['当前版本（定制版）：','当前最新版本（定制版）：','当前原版版本：','原版最新版本：']) &&
        headline === '当前已是最新版本' &&
        model.rows[1].clickable === false &&
        model.rows[3].clickable === false && model.rows[3].target === null &&
        model.rows[3].referenceOnly === true &&
        model.originalInstallDisabled === true &&
        Object.prototype.hasOwnProperty.call(model.installTargets, 'original') === false &&
        originalTag === 1 &&
        model.buttons.length === 2;
      if (!pass) throw new Error('update-center mismatch: ' + JSON.stringify(expected));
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
