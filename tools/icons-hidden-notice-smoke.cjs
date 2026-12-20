"use strict";
// Electron 端到端烟测：双击隐藏桌面图标 → 走马灯提示，且与消息提醒完全同规则。
const electron = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const root = path.resolve(__dirname, "..");
const profile = path.join(root, "dist", "icons-hidden-notice-profile-" + Date.now() + "-" + process.pid);
const result = path.join(root, "dist", "icons-hidden-notice-smoke.json");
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
      const js = (code) => win.webContents.executeJavaScript(code);
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      await js('window.noticeMarquee.hide()');

      // 复现消息提醒使用的同一模型（publishNoticeMarquee 内部就是这么构造的）
      let size = { width: 1920, height: 1080 };
      try { size = screen.getPrimaryDisplay().size || size; } catch (_) {}
      const model = buildMarqueeModel({ text: DESKTOP_ICONS_HIDDEN_NOTICE, screenWidth: size.width, screenHeight: size.height });

      // 模拟 C# 桌面交互助手的 stdout 行
      onDeskLine('icons hidden');
      const stamp1 = lastIconsHiddenNotice;
      await wait(320);

      const state = await js('window.noticeMarquee.state()');
      const css = await js(\`(() => {
        const root = document.getElementById('notice-marquee');
        const track = document.getElementById('notice-marquee-text');
        const c = getComputedStyle(track), r = getComputedStyle(root);
        return {
          animationName: c.animationName,
          iterationCount: c.animationIterationCount,
          duration: c.animationDuration,
          maskImage: r.webkitMaskImage || r.maskImage,
          width: Math.round(root.getBoundingClientRect().width),
          top: Math.round(root.getBoundingClientRect().top),
          overflow: r.overflow,
          pointerEvents: r.pointerEvents,
          text: track.textContent
        };
      })()\`);

      // 4 秒节流：紧接的第二次 hidden 不应重播
      onDeskLine('icons hidden');
      const throttled = lastIconsHiddenNotice === stamp1;

      await js('document.getElementById("notice-marquee-text").dispatchEvent(new AnimationEvent("animationend", { bubbles: true }))');
      await wait(150);
      const after = await js('window.noticeMarquee.state()');

      // 恢复图标不应弹出提示
      onDeskLine('icons shown');
      await wait(200);
      const afterShown = await js('window.noticeMarquee.state()');

      const pass =
        state.visible === true &&
        state.text === DESKTOP_ICONS_HIDDEN_NOTICE &&
        css.text === DESKTOP_ICONS_HIDDEN_NOTICE &&
        state.repeats === 5 && css.iterationCount === '5' &&
        css.animationName === 'nm-scroll' &&
        css.width === model.width && css.top === model.top &&
        state.mask === model.maskImage &&
        css.maskImage === 'linear-gradient(90deg, rgba(0, 0, 0, 0) 0%, rgb(0, 0, 0) 24%, rgb(0, 0, 0) 76%, rgba(0, 0, 0, 0) 100%)' &&
        css.pointerEvents === 'none' &&
        throttled === true &&
        after.visible === false && afterShown.visible === false;

      const expected = { notice: DESKTOP_ICONS_HIDDEN_NOTICE, model, state, css, throttled, afterVisible: after.visible, afterShownVisible: afterShown.visible };
      if (!pass) throw new Error('icons hidden notice mismatch: ' + JSON.stringify(expected));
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
