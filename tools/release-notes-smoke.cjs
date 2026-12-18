// Electron integration smoke test for the tray "检查更新" notes dialog.
// Stubs desktop attachment so the user's wallpaper is not changed.
const electron = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const root = path.resolve(__dirname, "..");
const profile = path.join(root, "dist", "release-notes-smoke-profile");
const result = path.join(root, "dist", "release-notes-smoke.json");
fs.mkdirSync(profile, { recursive: true });
electron.app.setPath("appData", profile);
const entry = path.join(root, "main.js");
const instrument = `
app.whenReady().then(() => {
  win.show = () => {}; win.showInactive = () => {}; win.focus = () => {};
  setTimeout(async () => {
    try {
      runPs = async (args) => {
        const action = args[args.indexOf("-Action") + 1];
        if (action === "monitors") {
          const rect = screen.dipToScreenRect(null, screen.getPrimaryDisplay().bounds);
          return "OK displays=" + [rect.x, rect.y, rect.width, rect.height].join(",");
        }
        if (action === "attach" || action === "move") return "OK style=123 ex=0 x=0 y=0 w=100 h=100";
        return "OK detached=1";
      };
      startDeskInput = () => {}; stopDeskInput = () => {};
      registerWallpaperHotkey = () => {}; unregisterWallpaperHotkey = () => {};
      balloon = () => {}; writePref = () => {};

      const captured = [];
      const opened = [];
      let nextResponse = 1;
      dialog.showMessageBox = async (opts) => { captured.push(opts); return { response: nextResponse }; };
      shell.openExternal = async (url) => { opened.push(url); };

      nextResponse = 1; // 原版完整说明
      await showInstalledUpdateNotes(true);
      const first = captured[captured.length - 1];
      nextResponse = 2; // 定制版完整说明
      await showInstalledUpdateNotes(true);
      const second = captured[captured.length - 1];

      const expected = {
        message: first.message,
        detail: first.detail,
        buttons: first.buttons,
        originalURL: opened[0],
        customURL: opened[1],
      };
      const pass = first.message === "当前已是最新版本" &&
        /定制版/.test(first.detail) && /原版/.test(first.detail) &&
        JSON.stringify(first.buttons) === JSON.stringify(["知道了", "原版完整说明", "定制版完整说明"]) &&
        opened[0] === "https://github.com/devin2255/tangli/releases/tag/v1.4.1" &&
        opened[1] === "https://github.com/djl1359/tangli/releases/tag/v1.4.12";
      if (!pass) throw new Error("dialog mismatch: " + JSON.stringify(expected));
      fs.writeFileSync(${JSON.stringify(path.join(root, "dist", "release-notes-smoke.json"))}, JSON.stringify({ ok: true, expected }, null, 2));
      app.quit();
    } catch (error) {
      fs.writeFileSync(${JSON.stringify(result)}, JSON.stringify({ ok: false, error: String(error.stack || error) }));
      app.exit(1);
    }
  }, 2200);
});`;
const target = new Module(entry, module);
target.filename = entry;
target.paths = Module._nodeModulePaths(root);
target._compile(fs.readFileSync(entry, "utf8") + instrument, entry);
