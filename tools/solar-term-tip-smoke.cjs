"use strict";
// Electron 端到端烟测：农历悬停 >5 秒弹出节气浮层，移开隐藏。
const electron = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const result = path.join(root, "dist", "solar-term-tip-smoke.json");
let app, BrowserWindow;
try {
  ({ app, BrowserWindow } = electron);
  if (!app && electron.default) ({ app, BrowserWindow } = electron.default);
} catch (_) { /* handled below */ }

function finish(payload) {
  fs.mkdirSync(path.dirname(result), { recursive: true });
  fs.writeFileSync(result, JSON.stringify(payload, null, 2));
  try { app.quit(); } catch (_) { process.exit(0); }
}

if (!app || !BrowserWindow) {
  finish({ ok: false, error: "electron app/BrowserWindow unavailable" });
} else {
  app.disableHardwareAcceleration();
  app.whenReady().then(async () => {
    let win;
    try {
      win = new BrowserWindow({ width: 820, height: 640, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
      await win.loadFile(path.join(root, "tools", "solar-term-tip-test.html"));
      const ready = await win.webContents.executeJavaScript('!!(window.SolarTerm && window.SolarTermTip && window.Pond)');
      if (!ready) throw new Error("scripts not loaded");

      // Move into the lunar row and wait past the 5s dwell threshold.
      await win.webContents.executeJavaScript('window.SolarTermTip.onMove(400, 300)');
      await new Promise((r) => setTimeout(r, 5400));
      const afterDwell = await win.webContents.executeJavaScript(`(() => {
        const el = document.getElementById('solar-term-tip');
        const st = window.SolarTermTip.state();
        return { visible: st.visible, hidden: el.classList.contains('hidden'), text: el.textContent,
          rows: el.querySelectorAll('.st-row').length, countdown: st.info && st.info.countdown };
      })()`);

      // Move away: tooltip must hide immediately.
      await win.webContents.executeJavaScript('window.SolarTermTip.onMove(50, 50)');
      await new Promise((r) => setTimeout(r, 150));
      const afterLeave = await win.webContents.executeJavaScript(`(() => {
        const el = document.getElementById('solar-term-tip');
        const st = window.SolarTermTip.state();
        return { visible: st.visible, hidden: el.classList.contains('hidden'),
          hovering: st.hovering, heldMs: st.heldMs, rect: window.Pond.getLunarRect() };
      })()`);

      // Quick re-hover must not show before 5s.
      await win.webContents.executeJavaScript('window.SolarTermTip.onMove(400, 300)');
      await new Promise((r) => setTimeout(r, 300));
      const early = await win.webContents.executeJavaScript('window.SolarTermTip.state().visible');

      // 节日主题：节庆态叠加横幅与祝语，预热态只显示「明日」，窗口外完全回退。
      const festival = await win.webContents.executeJavaScript(`(() => {
        const C = window.FestivalCalendar;
        if (!C) return { loaded: false };
        const original = C.resolve;
        const sample = { key: 'spring', name: '春节', phase: 'festival', color: '#C4382E',
          greeting: '岁启新章 · 新春大吉', sprite: 'assets/festival-tip-spring.png' };
        const read = () => {
          const el = document.getElementById('solar-term-tip');
          return { cls: el.classList.contains('festival-tip'),
            head: el.querySelectorAll('.st-festival-head').length,
            art: el.querySelectorAll('.st-festival-art').length,
            name: (el.querySelector('.st-festival-name') || {}).textContent || '',
            greeting: (el.querySelector('.st-festival-greeting') || {}).textContent || '',
            rows: el.querySelectorAll('.st-row').length,
            accent: el.style.getPropertyValue('--festival-accent') };
        };
        const show = () => { window.SolarTermTip.hide(); window.SolarTermTip.show(); return read(); };
        C.resolve = () => Object.assign({}, sample, { phase: 'festival' });
        const on = show();
        C.resolve = () => Object.assign({}, sample, { phase: 'eve' });
        const eve = show();
        C.resolve = () => null;
        const off = show();
        C.resolve = original;
        window.SolarTermTip.hide();
        return { loaded: true, on, eve, off };
      })()`);
      // 公历节日开关：浮层判定须把 includeOptional 传给 resolve。
      const optional = await win.webContents.executeJavaScript(`(() => {
        const C = window.FestivalCalendar;
        const original = C.resolve;
        let lastOpts = null;
        C.resolve = (date, opts) => { lastOpts = opts || null; return null; };
        const sample = () => {
          window.SolarTermTip.hide(); window.SolarTermTip.show();
          return !!(lastOpts && lastOpts.includeOptional);
        };
        localStorage.removeItem('bitan.festival.optional');
        const off = sample();
        localStorage.setItem('bitan.festival.optional', '1');
        const on = sample();
        localStorage.removeItem('bitan.festival.optional');
        C.resolve = original;
        window.SolarTermTip.hide();
        return { off, on };
      })()`);
      const optionalOk = optional.off === false && optional.on === true;
      // 24 节气主题：同样的节日样卡片，另有季节眉标与交节徽标。
      const term = await win.webContents.executeJavaScript(`(() => {
        const C = window.FestivalCalendar;
        const original = C.resolve;
        const sample = { key: 'term-lichun', name: '立春', phase: 'festival', color: '#4E8C5B',
          greeting: '东风解冻 · 万物始生', sprite: 'assets/term-tip-lichun.png',
          category: 'term', season: '春', dayIndex: 0, totalDays: 1 };
        const read = () => {
          const el = document.getElementById('solar-term-tip');
          return { cls: el.classList.contains('festival-tip'), term: el.classList.contains('st-term-tip'),
            head: el.querySelectorAll('.st-festival-head').length,
            art: el.querySelectorAll('.st-festival-art').length,
            kicker: (el.querySelector('.st-festival-kicker') || {}).textContent || '',
            badge: (el.querySelector('.st-festival-badge') || {}).textContent || '',
            name: (el.querySelector('.st-festival-name') || {}).textContent || '',
            rows: el.querySelectorAll('.st-row').length,
            accent: el.style.getPropertyValue('--festival-accent') };
        };
        const show = () => { window.SolarTermTip.hide(); window.SolarTermTip.show(); return read(); };
        C.resolve = () => Object.assign({}, sample);
        const on = show();
        C.resolve = () => Object.assign({}, sample, { phase: 'eve' });
        const eve = show();
        C.resolve = original;
        window.SolarTermTip.hide();
        return { on, eve };
      })()`);
      const termOk = term.on.cls === true && term.on.term === true && term.on.head === 1 &&
        term.on.art === 1 && term.on.rows === 3 && term.on.accent === '#4E8C5B' &&
        /立春/.test(term.on.name) && /二十四节气/.test(term.on.kicker) &&
        term.on.badge === '交节日' && term.eve.badge === '明日交节' && term.eve.art === 0;

      // 浮层底色跟随「水底时钟」数字颜色与亮度：改 localStorage 后重新浮出即生效。
      const skin = await win.webContents.executeJavaScript(`(() => {
        const el = document.getElementById('solar-term-tip');
        const read = () => ({ rgb: el.style.getPropertyValue('--tip-rgb'),
          base: el.style.getPropertyValue('--tip-base'),
          ink: el.style.getPropertyValue('--tip-ink'),
          mix: el.style.getPropertyValue('--tip-mix') });
        const show = () => { window.SolarTermTip.hide(); window.SolarTermTip.show(); return read(); };
        const def = show();
        localStorage.setItem('bitan.clock.color', '#7fd8ff');
        localStorage.setItem('bitan.clock.opacity', '20');
        const cool = show();
        localStorage.removeItem('bitan.clock.color');
        localStorage.removeItem('bitan.clock.opacity');
        const restored = show();
        window.SolarTermTip.hide();
        return { loaded: !!window.TipPalette, def, cool, restored };
      })()`);
      const clockOk = skin.loaded === true && skin.def.rgb === '125, 255, 178' &&
        skin.def.mix === '0.589' && skin.cool.rgb === '127, 216, 255' &&
        skin.cool.mix === '0.368' && skin.cool.base !== skin.def.base &&
        skin.cool.ink !== skin.def.ink && skin.restored.rgb === skin.def.rgb;

      const festivalOk = festival.loaded === true &&
        festival.on.cls === true && festival.on.head === 1 && festival.on.rows === 3 &&
        festival.on.accent === '#C4382E' && /春节/.test(festival.on.name) &&
        /岁启新章/.test(festival.on.greeting) &&
        festival.eve.head === 1 && festival.eve.art === 0 && /明日/.test(festival.eve.name) &&
        festival.off.cls === false && festival.off.head === 0 && festival.off.rows === 3;

      // F11 desktop mode: the lunar row proxy must be registered as a control
      // and stay aligned with the hit band so injected mouse events arrive.
      const desktop = await win.webContents.executeJavaScript(`(() => {
        const el = window.__registeredControl;
        if (!el) return { registered: false };
        const r = el.getBoundingClientRect();
        return { registered: true, cls: el.className,
          left: r.left, right: r.right, top: r.top, bottom: r.bottom,
          pointerEvents: getComputedStyle(el).pointerEvents };
      })()`);
      const desktopOk = desktop.registered === true && desktop.cls === 'solar-term-hit' &&
        desktop.left === 300 && desktop.right === 500 && desktop.top === 280 && desktop.bottom === 320;

      const ok = ready && afterDwell.visible === true && afterDwell.hidden === false &&
        afterDwell.rows === 3 && /节气/.test(afterDwell.text) && /小时|天/.test(afterDwell.countdown || '') &&
        afterLeave.visible === false && afterLeave.hidden === true && early === false && desktopOk && festivalOk && optionalOk && termOk && clockOk;
      finish({ ok, ready, afterDwell, afterLeave, early, desktop, desktopOk, festival, festivalOk,
        optional, optionalOk, term, termOk, skin, clockOk });
    } catch (error) {
      finish({ ok: false, error: String(error.stack || error) });
    }
  });
}
