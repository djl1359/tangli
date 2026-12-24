"use strict";
// Electron 端到端烟测：微信/QQ/系统通知有未读就持续走马灯，
// 点击消息忽略 或 收到已读信号 后停止；新消息会重新提醒。
const electron = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

// 让主进程跳过已读去抖（生产默认 2500ms），烟测按毫秒级时序断言。
process.env.TANGLI_UNREAD_CLEAR_DELAY_MS = "0";
const root = path.resolve(__dirname, "..");
const profile = path.join(root, "dist", "unread-reminder-profile-" + Date.now() + "-" + process.pid);
const result = path.join(root, "dist", "unread-reminder-smoke.json");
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
      // 彻底隔离：3s 后 syncWechatWatcher() 会重新启动真实监听器，
      // 所以连启动函数一起置空，避免桌面上的真实微信状态干扰断言。
      noticeEnabled = false;
      startNoticeWatcher = () => {};
      startWechatWatcher = () => {};
      startWechatTrayWatcher = () => {};
      stopNoticeWatcher(); stopWechatWatcher(); stopWechatTrayWatcher();
      unreadReminder.reset();
      const unreadCalls = [];
      const origOnUnread = onUnreadSignal;
      onUnreadSignal = (s, u, f) => {
        unreadCalls.push({ source: String(s), unread: !!u, fresh: !!f, at: Date.now() });
        return origOnUnread(s, u, f);
      };
      await new Promise((resolve) => {
        if (win.webContents.isLoading()) win.webContents.once('did-finish-load', resolve);
        else resolve();
      });
      const js = (code) => win.webContents.executeJavaScript(code);
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const state = () => js('window.noticeMarquee.state()');
      const iter = () => js(\`(() => {
        const t = document.getElementById('notice-marquee-text');
        const c = getComputedStyle(t);
        return { count: c.animationIterationCount, name: c.animationName,
          duration: c.animationDuration, cssVar: getComputedStyle(document.getElementById('notice-marquee')).getPropertyValue('--nm-repeats') };
      })()\`);
      const steps = [];

      // 1) 微信有未读 → 无限循环持续提醒
      onUnreadSignal('wechat', true);
      await wait(180);
      const s1 = await state();
      steps.push({ step: 'wechat-unread', state: s1, iteration: await iter(),
        active: unreadReminder.active(), snapshot: unreadReminder.state(),
        settings: publicNoticeSettings(noticeSettings) });

      // 2) 重复未读信号不应重启或改变文案
      onUnreadSignal('wechat', true);
      await wait(120);
      steps.push({ step: 'repeat-unread', state: await state(), active: unreadReminder.active() });

      // 3) 点击走马灯消息 → 忽略并隐藏（走真实 preload → ipcMain 链路）
      await js("document.getElementById('notice-marquee-text').click()");
      await wait(250);
      steps.push({ step: 'click-ignore', state: await state(), active: unreadReminder.active() });

      // 3a) 忽略后同一批未读的普通信号仍不重新提醒
      onUnreadSignal('wechat', true);
      await wait(120);
      steps.push({ step: 'ignored-repeat', state: await state(), active: unreadReminder.active() });

      // 3b) 忽略后直接来新消息（fresh）→ 再次提醒，无需先收到已读信号
      onUnreadSignal('wechat', true, true);
      await wait(180);
      steps.push({ step: 'fresh-after-ignore', state: await state(), active: unreadReminder.active(),
        generation: unreadReminder.state().wechat.generation });

      // 4) 已读后新消息 → 重新提醒
      onUnreadSignal('wechat', false);
      onUnreadSignal('wechat', true);
      await wait(180);
      steps.push({ step: 'new-round', state: await state(), active: unreadReminder.active() });

      // 5) 已读信号 → 自动停止（无需点击）
      onUnreadSignal('wechat', false);
      await wait(180);
      steps.push({ step: 'read-signal', state: await state(), active: unreadReminder.active() });

      // 6) 多来源：QQ + 微信，忽略 QQ 后自动切到微信
      onUnreadSignal('qq', true);
      onUnreadSignal('wechat', true);
      await wait(180);
      const s6 = await state();
      ignoreUnreadReminder('qq');
      await wait(180);
      steps.push({ step: 'multi-source', before: s6, after: await state(), active: unreadReminder.active() });

      // 7) 超时兜底（模拟未来时间点触发 expire）
      const expired = unreadReminder.expire(Date.now() + 600001);
      for (const source of expired) endUnreadReminder(source, 'timeout');
      await wait(180);
      steps.push({ step: 'timeout', expired, state: await state(), active: unreadReminder.active() });

      // 8) notice-watch.ps1 的未读快照行协议 → 解析 → 状态机 → 渲染
      const parsed = ['unread|WeChat|3', 'unread|QQ|1', 'unread|MailApp|2'].map((l) => parseNoticeLine(l));
      const shownLine = parsed[0];
      onUnreadSignal(shownLine.source, shownLine.count > 0);
      await wait(180);
      const shownByLine = await state();
      const clearLine = parseNoticeLine('unread|WeChat|0');
      onUnreadSignal(clearLine.source, clearLine.count > 0);
      await wait(180);
      steps.push({ step: 'snapshot-protocol', parsed, shownByLine, cleared: await state(),
        active: unreadReminder.active() });

      // 9) QQ 已忽略时收到新消息（fresh）→ 重新提醒
      onUnreadSignal('qq', true);
      const qqGen1 = unreadReminder.state().qq.generation;
      onUnreadSignal('qq', true, true);
      const qqGen2 = unreadReminder.state().qq.generation;
      steps.push({ step: 'qq-fresh', qqGen1, qqGen2, state: await state(), active: unreadReminder.active() });

      const byStep = Object.fromEntries(steps.map((s) => [s.step, s]));
      const checks = {
        unreadPersistent: byStep['wechat-unread'].state.visible === true &&
          byStep['wechat-unread'].state.persistent === true &&
          byStep['wechat-unread'].iteration.count === 'infinite' &&
          byStep['wechat-unread'].iteration.name === 'nm-scroll' &&
          /未读/.test(byStep['wechat-unread'].state.text) &&
          byStep['wechat-unread'].active.includes('wechat'),
        repeatDoesNotRestart: byStep['repeat-unread'].state.text === byStep['wechat-unread'].state.text &&
          byStep['repeat-unread'].state.persistent === true,
        clickIgnores: byStep['click-ignore'].state.visible === false &&
          byStep['click-ignore'].state.persistent === false &&
          byStep['click-ignore'].active.length === 0,
        ignoredRepeatStaysHidden: byStep['ignored-repeat'].state.visible === false &&
          byStep['ignored-repeat'].active.length === 0,
        freshAfterIgnoreRearms: byStep['fresh-after-ignore'].state.visible === true &&
          byStep['fresh-after-ignore'].state.persistent === true &&
          byStep['fresh-after-ignore'].active.includes('wechat') &&
          byStep['fresh-after-ignore'].generation === 2,
        qqFreshRestarts: byStep['qq-fresh'].qqGen2 === byStep['qq-fresh'].qqGen1 + 1 &&
          byStep['qq-fresh'].active.includes('qq'),
        newRoundRearms: byStep['new-round'].state.visible === true &&
          byStep['new-round'].state.persistent === true,
        readStops: byStep['read-signal'].state.visible === false &&
          byStep['read-signal'].active.length === 0,
        multiSourceFallback: byStep['multi-source'].before.visible === true &&
          byStep['multi-source'].after.visible === true &&
          /微信/.test(byStep['multi-source'].after.text) &&
          byStep['multi-source'].active.length === 1,
        timeoutStops: byStep['timeout'].expired.length === 1 &&
          byStep['timeout'].state.visible === false &&
          byStep['timeout'].active.length === 0,
        snapshotProtocol: byStep['snapshot-protocol'].parsed.map((p) => p.source).join(',') === 'wechat,qq,system' &&
          byStep['snapshot-protocol'].shownByLine.visible === true &&
          byStep['snapshot-protocol'].shownByLine.persistent === true &&
          byStep['snapshot-protocol'].cleared.visible === false &&
          byStep['snapshot-protocol'].active.length === 0,
      };
      const failed = Object.keys(checks).filter((k) => !checks[k]);
      const payload = { ok: failed.length === 0, failed, checks, steps, unreadCalls };
      fs.writeFileSync(${JSON.stringify(result)}, JSON.stringify(payload, null, 2));
      app.exit(failed.length ? 1 : 0);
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
