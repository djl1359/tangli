"use strict";
// Electron 端到端烟测：主进程广播 → preload → 渲染层走马灯真实渲染。
const electron = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const root = path.resolve(__dirname, "..");
const profile = path.join(root, "dist", "notice-marquee-smoke-profile-" + Date.now() + "-" + process.pid);
const result = path.join(root, "dist", "notice-marquee-smoke.json");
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
      // 隔离真实监听器：未读持续提醒会覆盖本烟测的预览文案。
      noticeEnabled = false;
      startNoticeWatcher = () => {};
      startWechatWatcher = () => {};
      startWechatTrayWatcher = () => {};
      stopNoticeWatcher(); stopWechatWatcher(); stopWechatTrayWatcher();

      await new Promise((resolve) => {
        if (win.webContents.isLoading()) win.webContents.once('did-finish-load', resolve);
        else resolve();
      });

      const model = publishNoticeMarquee('微信有新消息 · 走马灯提醒测试');
      await new Promise((r) => setTimeout(r, 350));

      const state = await win.webContents.executeJavaScript('window.noticeMarquee.state()');
      const css = await win.webContents.executeJavaScript(\`(() => {
        const root = document.getElementById('notice-marquee');
        const track = document.getElementById('notice-marquee-text');
        const c = getComputedStyle(track), r = getComputedStyle(root);
        return {
          animationName: c.animationName,
          iterationCount: c.animationIterationCount,
          duration: c.animationDuration,
          maskImage: r.webkitMaskImage || r.maskImage,
          width: Math.round(root.getBoundingClientRect().width),
          height: Math.round(root.getBoundingClientRect().height),
          top: Math.round(root.getBoundingClientRect().top),
          left: Math.round(root.getBoundingClientRect().left),
          overflow: r.overflow,
          text: track.textContent
        };
      })()\`);

      const hover = await win.webContents.executeJavaScript(\`(() => {
        const root = document.getElementById('notice-marquee');
        const track = document.getElementById('notice-marquee-text');
        const before = window.noticeMarquee.state();
        track.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
        const paused = window.noticeMarquee.state();
        const pausedClassOn = root.classList.contains('paused');
        const computedPaused = getComputedStyle(track).animationPlayState;
        track.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
        const resumed = window.noticeMarquee.state();
        const pausedClassOff = root.classList.contains('paused');
        const computedResumed = getComputedStyle(track).animationPlayState;
        return { before, paused, resumed, computedPaused, computedResumed,
          pausedClassOn, pausedClassOff,
          rootPointerEvents: getComputedStyle(root).pointerEvents,
          trackPointerEvents: getComputedStyle(track).pointerEvents };
      })()\`);

      const desktopHover = await win.webContents.executeJavaScript(\`(() => {
        const root = document.getElementById('notice-marquee');
        const track = document.getElementById('notice-marquee-text');
        const r = track.getBoundingClientRect(), c = root.getBoundingClientRect();
        const x = Math.max(r.left, c.left) + Math.min(4, Math.max(0, (Math.min(r.right, c.right) - Math.max(r.left, c.left)) / 2));
        const y = c.top + c.height / 2;
        window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: x, clientY: y }));
        const inside = window.noticeMarquee.state();
        window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 2, clientY: 2 }));
        const outside = window.noticeMarquee.state();
        return { inside, outside };
      })()\`);

      await win.webContents.executeJavaScript(
        'document.getElementById("notice-marquee-text").dispatchEvent(new AnimationEvent("animationend", { bubbles: true }))');
      await new Promise((r) => setTimeout(r, 150));
      const after = await win.webContents.executeJavaScript('window.noticeMarquee.state()');

      const expected = {
        model: { width: model.width, left: model.left, top: model.top, repeats: model.repeats, totalMs: model.totalMs },
        state, css, hover, desktopHover, afterVisible: after.visible,
      };
      const pass = state.visible === true &&
        state.text.indexOf('微信有新消息') >= 0 &&
        state.repeats === 5 &&
        css.animationName === 'nm-scroll' &&
        css.iterationCount === '5' &&
        css.maskImage && css.maskImage.indexOf('linear-gradient') >= 0 &&
        (css.maskImage.indexOf('rgba(0, 0, 0, 0)') >= 0 || css.maskImage.indexOf('transparent') >= 0) &&
        css.maskImage.indexOf('rgb(0, 0, 0) 24%') >= 0 &&
        css.width === model.width && css.top === model.top &&
        css.overflow === 'hidden' &&
        hover.before.paused === false &&
        hover.paused.paused === true && hover.computedPaused === 'paused' && hover.pausedClassOn === true &&
        hover.resumed.paused === false && hover.computedResumed === 'running' && hover.pausedClassOff === false &&
        hover.rootPointerEvents === 'none' && hover.trackPointerEvents === 'auto' &&
        desktopHover.inside.paused === true && desktopHover.inside.hovered === true &&
        desktopHover.outside.paused === false && desktopHover.outside.hovered === false &&
        after.visible === false;
      if (!pass) throw new Error('notice marquee mismatch: ' + JSON.stringify(expected));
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
