"use strict";
// Electron integration smoke test for the tray icon's right-click menu.
// Loads main.js in an isolated appData profile, captures the exact template
// passed to tray.setContextMenu and asserts the menu layout.
// Usage: env -u ELECTRON_RUN_AS_NODE node_modules/electron/dist/electron.exe tools/tray-menu-smoke.cjs
const electron = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const root = path.resolve(__dirname, "..");
const profile = path.join(root, "dist", "tray-menu-smoke-profile");
const result = path.join(root, "dist", "tray-menu-smoke.json");
fs.mkdirSync(profile, { recursive: true });
electron.app.setPath("appData", profile);
const entry = path.join(root, "main.js");
const instrument = `
app.whenReady().then(() => {
  setTimeout(() => {
    try {
      let captured = null;
      const setMenu = tray.setContextMenu.bind(tray);
      tray.setContextMenu = (menu) => { captured = menu; return setMenu(menu); };
      refreshTrayMenu();
      if (!captured) throw new Error("托盘右键菜单未生成");
      const items = captured.items.map((item) => ({
        label: item.label || "", type: item.type, enabled: item.enabled,
      }));
      const labels = items.map((item) => item.label);
      const expected = "检查更新（原版 / 定制版）";
      const checks = {
        center: labels.filter((l) => l === expected).length === 1,
        noLegacyCheck: !labels.some((l) => l && l !== expected && l.indexOf("检查更新") === 0),
        about: labels.filter((l) => l === "关于").length === 1,
        noVersionNotes: !labels.some((l) => l.indexOf("更新说明") >= 0 || l.indexOf("当前版本") >= 0),
        noMarqueeTest: !labels.some((l) => l.indexOf("测试走马灯") >= 0),
        marqueeSettings: labels.filter((l) => l === "通知走马灯提醒").length === 1 &&
          labels.filter((l) => l === "走马灯消息设置").length === 1,
        quitLast: labels[labels.length - 1] === "退出",
      };
      const failed = Object.keys(checks).filter((key) => !checks[key]);
      const payload = { ok: failed.length === 0, version: require("./package.json").version,
        checks, failed, items };
      fs.writeFileSync(${JSON.stringify(result)}, JSON.stringify(payload, null, 2));
      if (failed.length) console.error("托盘菜单断言失败：" + failed.join(", "));
      else console.log("托盘菜单：" + labels.filter((l) => l && l !== "separator").join(" | "));
      app.quit();
      if (failed.length) app.exit(1);
    } catch (error) {
      fs.writeFileSync(${JSON.stringify(result)}, JSON.stringify({ ok: false, error: String(error.stack || error) }, null, 2));
      console.error(error.message);
      app.exit(1);
    }
  }, 2200);
});`;
const target = new Module(entry, module);
target.filename = entry;
target.paths = Module._nodeModulePaths(root);
target._compile(fs.readFileSync(entry, "utf8") + instrument, entry);
