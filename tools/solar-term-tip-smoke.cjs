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
        afterLeave.visible === false && afterLeave.hidden === true && early === false && desktopOk;
      finish({ ok, ready, afterDwell, afterLeave, early, desktop, desktopOk });
    } catch (error) {
      finish({ ok: false, error: String(error.stack || error) });
    }
  });
}
