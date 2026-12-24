// 渲染更新中心窗口的实际外观，用于核对「只显示中间圆角卡片」的观感。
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

let win = null;
// 与 main.js 一致：透明窗口按卡片实际尺寸自适应，保持中心不变。
electron.ipcMain.on("update-center:resize", (_event, w, h) => {
  if (!win || win.isDestroyed()) return;
  const width = Math.max(320, Math.min(900, Math.round(Number(w) || 0)));
  const height = Math.max(180, Math.min(800, Math.round(Number(h) || 0)));
  const b = win.getBounds();
  if (b.width === width && b.height === height) return;
  win.setBounds({
    x: b.x + Math.round((b.width - width) / 2),
    y: b.y + Math.round((b.height - height) / 2),
    width, height,
  });
});

electron.app.whenReady().then(async () => {
  win = new electron.BrowserWindow({
    width: 500, height: 360, frame: false, transparent: true,
    backgroundColor: "#00000000", resizable: false, show: false,
    minimizable: false, maximizable: false, autoHideMenuBar: true,
    center: true, title: "塘里 · 检查更新",
    webPreferences: { preload: path.join(root, "update-center-preload.js"),
      sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  const reveal = () => { if (win && !win.isDestroyed() && !win.isVisible()) win.show(); };
  win.once("ready-to-show", reveal);
  win.webContents.once("did-finish-load", reveal);
  await win.loadFile(path.join(root, "web", "update-center.html"));
  await new Promise((r) => setTimeout(r, 700));
  reveal();
  const img = await win.webContents.capturePage();
  fs.writeFileSync(path.join(root, "dist", "update-center-frameless.png"), img.toPNG());
  electron.app.quit();
});
