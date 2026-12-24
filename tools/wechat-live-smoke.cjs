"use strict";
// Live integration: confirm main.js can spawn wechat-watch.ps1 and it reaches ready.
const electron = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const root = path.resolve(__dirname, "..");
const profile = path.join(root, "dist", "wechat-live-profile-" + Date.now() + "-" + process.pid);
const result = path.join(root, "dist", "wechat-live-smoke.json");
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
      // wechatEnabled() 现在受通知总开关约束，保持开启但隔离其余监听器。
      noticeEnabled = true;
      startNoticeWatcher = () => {};
      startWechatTrayWatcher = () => {};
      stopNoticeWatcher && stopNoticeWatcher();

      // Force-enable WeChat layer A and start it, capturing stdout lines.
      wechatSettings = { enabled: true, detail: false };
      stopWechatWatcher();
      const seen = [];
      const origPublish = publishNoticeMarquee;
      let readySeen = false;
      startWechatWatcher();
      const proc = wechatWatcher;
      if (proc && proc.stdout) proc.stdout.on('data', (d) => {
        const s = d.toString();
        if (/ready\\|a/.test(s)) readySeen = true;
      });
      await new Promise(r => setTimeout(r, 13000));
      const alive = !!wechatWatcher && !wechatWatcher.killed;
      const pass = !!proc && readySeen && alive;
      const expected = { spawned: !!proc, readySeen, alive, pid: proc && proc.pid };
      if (!pass) throw new Error('wechat live smoke failed: ' + JSON.stringify(expected));
      fs.writeFileSync(${JSON.stringify(result)}, JSON.stringify({ ok: true, expected }, null, 2));
      stopWechatWatcher();
      app.quit();
    } catch (error) {
      fs.writeFileSync(${JSON.stringify(result)}, JSON.stringify({ ok: false, error: String(error.stack || error) }));
      stopWechatWatcher && stopWechatWatcher();
      app.exit(1);
    }
  }, 1200);
});`;
const target = new Module(entry, module);
target.filename = entry;
target.paths = Module._nodeModulePaths(root);
target._compile(fs.readFileSync(entry, "utf8") + instrument, entry);
