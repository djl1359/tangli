"use strict";
// Electron 端到端烟测：节日/节气左侧 1/3 信息面板的显示、层级、字体与透明度。
const electron = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const result = path.join(root, "dist", "festival-panel-smoke.json");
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
      win = new BrowserWindow({ width: 1280, height: 900, show: false,
        webPreferences: { nodeIntegration: false, contextIsolation: true } });
      await win.loadFile(path.join(root, "tools", "festival-panel-test.html"));
      const run = (code) => win.webContents.executeJavaScript(code);
      const ready = await run('!!(window.FestivalCalendar && window.FestivalPanel && window.FestivalPanelContent && window.TipPalette)');
      if (!ready) throw new Error("scripts not loaded");

      // 默认无主题时面板必须隐藏。
      await run("window.FestivalCalendar.resolve = () => null; window.FestivalPanel.refresh(); true");
      const off = await run("window.FestivalPanel.state()");

      // 注入中秋主题，核对内容、图标、字号层级与 CSS 变量。
      const theme = await run(`(() => {
        const t = window.FestivalCalendar.themeFor('midautumn');
        window.FestivalCalendar.resolve = () => Object.assign({}, t, {
          phase: 'festival', dayIndex: 1, totalDays: 3, dayKey: '', festivalDay: '',
          windowStart: '', windowEnd: '', tz: window.FestivalCalendar.DEFAULT_TZ });
        localStorage.removeItem('bitan.festival.panel.opacity');
        window.FestivalPanel.refresh();
        const el = document.getElementById('festival-panel');
        const cs = (sel) => getComputedStyle(el.querySelector(sel));
        const name = cs('.fp-name'), summary = cs('.fp-summary'), seal = cs('.fp-seal');
        const rect = el.getBoundingClientRect();
        return {
          state: window.FestivalPanel.state(),
          nameFont: parseFloat(name.fontSize), summaryFont: parseFloat(summary.fontSize),
          nameFamily: name.fontFamily, summaryFamily: summary.fontFamily,
          nameZ: name.zIndex, sealZ: seal.zIndex, washZ: cs('.fp-wash').zIndex,
          washOpacity: cs('.fp-wash').opacity, nameOpacity: name.opacity,
          width: rect.width, viewport: window.innerWidth,
          writingMode: name.writingMode, sealBg: seal.backgroundImage,
          nameLeft: el.querySelector('.fp-name').getBoundingClientRect().left,
          sideLeft: el.querySelector('.fp-side').getBoundingClientRect().left,
          copyLeft: el.querySelector('.fp-summary').getBoundingClientRect().left,
          imgs: Array.from(el.querySelectorAll('img')).map((n) => ({ src: n.getAttribute('src'), ok: n.complete && n.naturalWidth > 0 })),
          meta: (el.querySelector('.fp-meta') || {}).textContent || '',
        };
      })()`);

      // 面板刷新是幂等的：同一主题重复刷新不应重建或改变状态。
      const stable = await run(`(() => {
        const before = document.querySelector('.fp-name');
        window.FestivalPanel.refresh();
        return before === document.querySelector('.fp-name');
      })()`);

      // 透明度只改变底色与水印，文字保持不透明。
      const dim = await run(`(() => {
        localStorage.setItem('bitan.festival.panel.opacity', '40');
        window.FestivalPanel.refresh();
        const el = document.getElementById('festival-panel');
        return { opacity: el.style.getPropertyValue('--fp-opacity'),
          wash: getComputedStyle(el.querySelector('.fp-wash')).opacity,
          name: getComputedStyle(el.querySelector('.fp-name')).opacity };
      })()`);

      // 开关与总开关都能收起面板；预热态与节气态文案正确。
      const switches = await run(`(() => {
        const hidden = () => document.getElementById('festival-panel').classList.contains('hidden');
        const show = () => { window.FestivalPanel.refresh(); return hidden(); };
        localStorage.setItem('bitan.festival.panel', '0');
        const panelOff = show();
        localStorage.setItem('bitan.festival.panel', '1');
        localStorage.setItem('bitan.festival.enabled', '0');
        const festivalOff = show();
        localStorage.removeItem('bitan.festival.enabled');
        const restored = show();
        const t = window.FestivalCalendar.themeFor('term-lichun');
        window.FestivalCalendar.resolve = () => Object.assign({}, t, {
          phase: 'festival', dayIndex: 0, totalDays: 1, dayKey: '', festivalDay: '',
          windowStart: '', windowEnd: '', tz: window.FestivalCalendar.DEFAULT_TZ });
        window.FestivalPanel.refresh();
        const term = window.FestivalPanel.state();
        const s = window.FestivalCalendar.themeFor('term-shuangjiang');
        window.FestivalCalendar.resolve = () => Object.assign({}, s, {
          phase: 'eve', dayIndex: -1, totalDays: 1, dayKey: '', festivalDay: '',
          windowStart: '', windowEnd: '', tz: window.FestivalCalendar.DEFAULT_TZ });
        window.FestivalPanel.refresh();
        const eve = window.FestivalPanel.state();
        return { panelOff, festivalOff, restored, term, eve };
      })()`);
      // 连续多日：中秋窗口的每一日（含预热日）祝福、谚语、当日小标题都不同。
      const daily = await run(`(() => {
        const t = window.FestivalCalendar.themeFor('midautumn');
        const variants = window.FestivalPanelContent.variantsFor('midautumn');
        const out = [];
        for (let d = -1; d < t.days; d++) {
          window.FestivalCalendar.resolve = () => Object.assign({}, t, {
            phase: d < 0 ? 'eve' : 'festival', dayIndex: d, totalDays: t.days,
            dayKey: '', festivalDay: '', windowStart: '', windowEnd: '', tz: window.FestivalCalendar.DEFAULT_TZ });
          window.FestivalPanel.refresh();
          const s = window.FestivalPanel.state();
          out.push({ dayIndex: d, label: s.dayLabel, blessing: s.blessing, proverb: s.proverb, meta: s.theme.dayIndex });
        }
        return { out, expected: variants.map((v, i) => ({ label: v[0], blessing: v[1], proverb: v[2] })) };
      })()`);

      // 竖排/横排切换与底色右端浓度。
      const layout = await run(`(() => {
        const el = document.getElementById('festival-panel');
        const box = () => getComputedStyle(el.querySelector('.fp-name')).writingMode;
        const vertical = box();
        localStorage.setItem('bitan.festival.panel.vertical', '0');
        window.FestivalPanel.refresh();
        const horizontal = box(), offState = window.FestivalPanel.state().vertical;
        localStorage.setItem('bitan.festival.panel.vertical', '1');
        localStorage.setItem('bitan.festival.panel.edge', '100');
        window.FestivalPanel.refresh();
        const edge100 = window.FestivalPanel.state().edge;
        localStorage.removeItem('bitan.festival.panel.edge');
        window.FestivalPanel.refresh();
        return { vertical, horizontal, offState, edge100, edgeDefault: window.FestivalPanel.state().edge,
          backToVertical: box() };
      })()`);
      await new Promise((r) => setTimeout(r, 300));
      const imagesOk = await run(`Array.from(document.querySelectorAll('#festival-panel img'))
        .every((n) => n.complete && n.naturalWidth > 0)`);

      const st = theme.state;
      const ok = ready === true && off.visible === false &&
        st.visible === true && st.name === "中秋节" && st.kicker === "中国传统节日" &&
        /农历八月十五/.test(st.summary) && /十六追月/.test(st.blessing) &&
        /十五的月亮十六圆/.test(st.proverb) && st.icon === "assets/festival-icon-midautumn.png" &&
        st.opacity === "0.88" && st.edge === "0.00" && st.vertical === true && st.accent === "#C8902F" &&
        st.dayLabel === "十六 · 追月" && st.art === true && st.seal === "中秋" && st.blessingCols === 2 &&
        theme.nameFont > theme.summaryFont * 2.5 &&
        /STXingkai|KaiTi|STKaiti/.test(theme.nameFamily) && /YaHei|PingFang/.test(theme.summaryFamily) &&
        Number(theme.nameZ) >= 3 && Number(theme.nameZ) > Number(theme.sealZ) &&
        Number(theme.nameZ) > Number(theme.washZ) &&
        theme.writingMode === "vertical-rl" && theme.sideLeft < theme.nameLeft &&
        /gradient/.test(theme.sealBg) &&
        theme.nameLeft < theme.copyLeft &&
        daily.out.length === 4 &&
        daily.out.every((d, i) => d.label === daily.expected[i].label &&
          d.blessing === daily.expected[i].blessing && d.proverb.includes(daily.expected[i].proverb)) &&
        new Set(daily.out.map((d) => d.blessing)).size === 4 &&
        new Set(daily.out.map((d) => d.proverb)).size === 4 &&
        layout.vertical === "vertical-rl" && layout.horizontal === "horizontal-tb" && layout.offState === false &&
        layout.edge100 === "1.00" && layout.edgeDefault === "0.00" && layout.backToVertical === "vertical-rl" &&
        Math.abs(theme.washOpacity - 0.88) < 0.01 &&
        theme.width <= theme.viewport / 3 + 1 && theme.width > theme.viewport / 3 - 8 &&
        theme.imgs.length === 2 && theme.imgs.every((i) => i.src === "assets/festival-icon-midautumn.png") &&
        /第 2 \/ 3 日/.test(theme.meta) && stable === true &&
        dim.opacity === "0.40" && Math.abs(Number(dim.wash) - 0.4) < 0.01 && dim.name === "1" &&
        switches.panelOff === true && switches.festivalOff === true && switches.restored === false &&
        switches.term.visible === true && switches.term.kicker === "二十四节气 · 春" &&
        switches.term.name === "立春" && switches.term.icon === "assets/term-seal-lichun.png" &&
        switches.term.seal === "立春" &&
        switches.eve.name === "霜降" && switches.eve.theme.phase === "eve" && imagesOk === true;
      finish({ ok, ready, off, theme, stable, dim, switches, daily, layout, imagesOk });
    } catch (error) {
      finish({ ok: false, error: String(error.stack || error) });
    }
  });
}
