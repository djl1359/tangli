"use strict";
// Electron 端到端烟测：微信 / QQ / 系统通知 / 降级通知是否真的运行走马灯。
// 模拟 notice-watch.ps1 的 stdout 行，走完 解析 → 限流 → 发布 → 渲染 全链路。
const electron = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const root = path.resolve(__dirname, "..");
const profile = path.join(root, "dist", "notice-sources-marquee-profile-" + Date.now() + "-" + process.pid);
const result = path.join(root, "dist", "notice-sources-marquee-smoke.json");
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
      // 不启动真实监听器，避免烟测期间收到桌面上的真实通知。
      noticeEnabled = false; stopNoticeWatcher(); stopWechatWatcher();

      await new Promise((resolve) => {
        if (win.webContents.isLoading()) win.webContents.once('did-finish-load', resolve);
        else resolve();
      });
      const js = (code) => win.webContents.executeJavaScript(code);
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const settings = await js('window.noticeSettings.get()');

      const cases = [
        { name: '微信', line: 'winrt|WeChat|微信|张三：在吗', source: 'wechat', text: '微信有新消息' },
        { name: 'QQ', line: 'winrt|QQ|QQ|李四：你好', source: 'qq', text: 'QQ有新消息' },
        { name: '系统通知', line: 'winrt|MailApp|邮件提醒|新邮件到达', source: 'system', text: '系统通知：邮件提醒' },
        { name: '降级通知', line: 'db|123456', source: 'unknown', text: '收到新通知，请查看消息' },
      ];
      const results = [];
      for (const item of cases) {
        await js('window.noticeMarquee.hide()');
        const notice = parseNoticeLine(item.line);
        const accepted = !!notice && noticeGovernor.accept(notice, Date.now());
        const model = accepted ? publishNoticeMarquee(noticeMessage(notice), notice.source) : null;
        await wait(150);
        const state = await js('window.noticeMarquee.state()');
        const animation = await js(\`(() => {
          const track = document.getElementById('notice-marquee-text');
          return getComputedStyle(track).animationName;
        })()\`);
        results.push({ name: item.name, line: item.line, expectedSource: item.source,
          parsedSource: notice && notice.source, expectedText: item.text,
          accepted, published: !!model, visible: state.visible, text: state.text,
          running: state.running, paused: state.paused, animation });
      }
      await js('window.noticeMarquee.hide()');

      const pass = results.every((r) => r.accepted === true && r.published === true &&
        r.parsedSource === r.expectedSource && r.visible === true &&
        r.text === r.expectedText && r.running === true && r.paused === false &&
        r.animation === 'nm-scroll');
      const expected = { settings, results };
      if (!pass) throw new Error('notice sources marquee mismatch: ' + JSON.stringify(expected));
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
