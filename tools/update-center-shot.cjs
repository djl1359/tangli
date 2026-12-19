// 渲染更新中心无边框窗口的实际外观，用于核对自绘标题栏的观感。
const electron = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const profile = path.join(root, "dist", "update-center-shot-profile");
fs.mkdirSync(profile, { recursive: true });
electron.app.setPath("appData", profile);

const uc = require(path.join(root, "update-center"));
const CONFIG = require(path.join(root, "release-notes.json"));
const customVersion = require(path.join(root, "package.json")).version;
const model = uc.buildUpdateCenterModel({
  customVersion, customLatest: customVersion,
  originalBaseline: "1.4.0", originalLatest: "1.4.1", config: CONFIG,
});
electron.ipcMain.handle("update-center:versions", async () => model);
electron.ipcMain.handle("update-center:close", () => { electron.app.quit(); return true; });

electron.app.whenReady().then(async () => {
  const win = new electron.BrowserWindow({
    width: 500, height: 410, frame: false, resizable: false,
    minimizable: false, maximizable: false, autoHideMenuBar: true,
    center: true, backgroundColor: "#fbf8f0", title: "塘里 · 检查更新",
    webPreferences: { preload: path.join(root, "update-center-preload.js"),
      sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  await win.loadFile(path.join(root, "web", "update-center.html"));
  await new Promise((r) => setTimeout(r, 700));
  const img = await win.webContents.capturePage();
  fs.writeFileSync(path.join(root, "dist", "update-center-frameless.png"), img.toPNG());
  electron.app.quit();
});
