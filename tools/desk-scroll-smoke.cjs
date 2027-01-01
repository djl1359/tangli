"use strict";
// Electron 端到端烟测：铺桌面（wallpaper）模式下，桌面钩子转发的合成事件
// 仍能拖动可滚动容器的滚动条；普通内容区的点击不会被误判为滚动条拖拽。
const electron = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const root = path.resolve(__dirname, "..");
const profile = path.join(root, "dist", "desk-scroll-smoke-profile");
const result = path.join(root, "dist", "desk-scroll-smoke.json");
fs.mkdirSync(profile, { recursive: true });
electron.app.setPath("appData", profile);

const entry = path.join(root, "main.js");
const instrument = `
app.whenReady().then(() => {
  win.show = () => {}; win.showInactive = () => {}; win.focus = () => {};
  let rendererLog = "";
  win.webContents.on('console-message', (_event, _level, message) => { rendererLog += message + "\\n"; });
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
      await win.webContents.executeJavaScript(DESK_BOOT);

      const data = await win.webContents.executeJavaScript(\`(() => {
        try {
          document.body.classList.add('wallpaper-mode');
          document.getElementById('overlay-fish').classList.remove('hidden');
          document.querySelector('[data-fish-tab="look"]').click();
          const pane = document.querySelector('.fish-pane.active');
          const rect = pane.getBoundingClientRect();
          const bar = pane.offsetWidth - pane.clientWidth;
          const max = pane.scrollHeight - pane.clientHeight;
          const x = rect.right - bar / 2;
          const desk = window.__desk;
          const top = () => pane.scrollTop;

          // 1) 按住滚动条滑块并向下拖动
          pane.scrollTop = 0;
          const y0 = rect.top + 30;
          desk('down', x, y0, 0);
          const afterDown = top();
          desk('move', x, y0 + 160, 0);
          const afterMove = top();
          desk('up', x, y0 + 160, 0);
          desk('move', x, y0 + 320, 0);
          const afterRelease = top();

          // 2) 普通内容区按下不应触发滚动条拖拽
          pane.scrollTop = 0;
          desk('down', rect.left + 40, rect.top + 40, 0);
          desk('move', rect.left + 40, rect.top + 140, 0);
          const afterContentDrag = top();
          desk('up', rect.left + 40, rect.top + 140, 0);

          // 3) 点击轨道下部应跳转到接近底部
          pane.scrollTop = 0;
          desk('down', x, rect.bottom - 20, 0);
          const afterTrackClick = top();
          desk('up', x, rect.bottom - 20, 0);

          // 4) 滚轮兜底仍可用
          pane.scrollTop = 0;
          desk('wheel', rect.left + 40, rect.top + 40, 80);
          const afterWheel = top();

          return { bar, max, rectHeight: rect.height, afterDown, afterMove,
            afterRelease, afterContentDrag, afterTrackClick, afterWheel };
        } catch (error) { return { error: String(error.stack || error) }; }
      })()\`);

      if (data.error) throw new Error(data.error);
      const pass = data.bar >= 4 && data.max > 100 &&
        data.afterDown === 0 && data.afterMove > 40 &&
        data.afterRelease === data.afterMove &&
        data.afterContentDrag === 0 &&
        data.afterTrackClick > data.max * 0.6 &&
        data.afterWheel > 0;
      if (!pass) throw new Error('desk scroll mismatch: ' + JSON.stringify(data));
      fs.writeFileSync(${JSON.stringify(result)}, JSON.stringify({ ok: true, data }, null, 2));
      app.quit();
    } catch (error) {
      fs.writeFileSync(${JSON.stringify(result)}, JSON.stringify({ ok: false, error: String(error.stack || error), rendererLog }));
      app.exit(1);
    }
  }, 2400);
});`;
const target = new Module(entry, module);
target.filename = entry;
target.paths = Module._nodeModulePaths(root);
target._compile(fs.readFileSync(entry, "utf8") + instrument, entry);
