"use strict";

// 批量截取每个节日的节气提示浮层美化界面，供人工核对。
// 加载真实 web/index.html，逐个注入 FestivalCalendar.resolve 的节日主题后 capturePage。
// 模式：
//   默认            17 个节日整屏截图（池塘保持原样，仅浮层美化）
//   --tip <key>     单节日浮层特写（放大）+ 关闭美化基准浮层
//   --eve           配合 --tip，注入提前一天的预热态
//   --terms         24 个节气主题整屏截图
//   --settings      节日美化设置入口截图
//   --daily         日常（无节日/节气主题）浮层在不同时钟颜色/亮度下的对照截图
//   --panel         节日/节气左侧 1/3 信息面板截图（代表主题 + 预热态 + 透明度对照）
//   --term-icons    24 节气图片总览（印章/灯笼/彩色三素材 + 创意艺术字大字）+ 样式与大字面板对照
const electron = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const outDir = path.join(root, "dist", "festival-shots");
fs.mkdirSync(outDir, { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "tangli-festival-shots-"));
electron.app.setPath("userData", profile);

const preload = path.join(profile, "stub-preload.cjs");
fs.writeFileSync(preload, `
  const { contextBridge } = require("electron");
  const calls = [];
  const listeners = {};
  const record = (name, value) => { calls.push({ name, value }); return value; };
  const on = (name) => (cb) => { (listeners[name] ||= []).push(cb); };
  contextBridge.exposeInMainWorld("__smoke", {
    calls: () => calls,
    emit: (name, value) => (listeners[name] || []).forEach((cb) => cb(value)),
  });
  contextBridge.exposeInMainWorld("wallpaper", {
    state: async () => ({ on: false }), toggle: async () => ({ on: true }),
    onChange: on("wallpaper:change"), onNotice: on("wallpaper:notice"),
    onNoticeSettings: on("wallpaper:notice-settings"),
    onOpenNoticeSettings: on("wallpaper:open-notice-settings"),
    ignoreNotice: async () => true, save: async (v) => v,
  });
  contextBridge.exposeInMainWorld("noticeSettings", {
    get: async () => ({ enabled: false, speed: "normal", repeats: 5, sources: {} }),
    set: async (v) => v, preview: async () => true,
  });
  contextBridge.exposeInMainWorld("wechatSettings", {
    get: async () => ({ enabled: false, detail: false }), set: async (v) => v,
    preview: async () => true, onChange: on("wechat:settings"),
  });
  contextBridge.exposeInMainWorld("appVersions", { get: async () => ({ upstream: "1.5.1", local: "1.5.4" }) });
  contextBridge.exposeInMainWorld("appUpdates", { check: async () => true, openCenter: async () => true });
  contextBridge.exposeInMainWorld("appSettings", { export: async () => ({ ok: true }), import: async () => ({ ok: true }) });
  contextBridge.exposeInMainWorld("diagnostics", { open: async () => true });
  contextBridge.exposeInMainWorld("scenePreview", { state: async () => ({}), set: () => {}, onChange: () => {}, hour: () => {} });
  contextBridge.exposeInMainWorld("desktopTools", { open: () => {}, editTask: async () => {}, prompt: async () => null,
    arrangeIcons: async () => true, restoreIconPositions: async () => true });
  contextBridge.exposeInMainWorld("pondDeskBridge", { setDragRegions: () => {}, addControl: () => {}, removeControl: () => {} });
  contextBridge.exposeInMainWorld("updateCenter", {
    versions: async () => ({}), install: async () => ({ ok: true }), upgradeBaseline: async () => ({ ok: true }),
    openNotes: async () => true, close: async () => true, resize: () => {}, onProgress: () => {},
  });
`);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const Calendar = require(path.join(root, "web", "festival-calendar.js"));
const SolarTerm = require(path.join(root, "web", "solar-term.js"));
const TERMS_2026 = SolarTerm.buildTerms(2026);

// 节气截图把三行节气信息也对齐到当前主题，避免显示真实运行日的节气造成语义错位。
function termInfoFor(name) {
  const i = TERMS_2026.findIndex((t) => t.name === name && new Date(t.time).getUTCFullYear() === 2026);
  if (i < 0 || !TERMS_2026[i + 1]) return null;
  const next = TERMS_2026[i + 1];
  return {
    current: { name, time: TERMS_2026[i].time, local: SolarTerm.formatLocal(TERMS_2026[i].time, "Asia/Shanghai") },
    next: { name: next.name, time: next.time, local: SolarTerm.formatLocal(next.time, "Asia/Shanghai") },
    countdown: "15天", countdownMs: 15 * 86400000, tz: "Asia/Shanghai",
  };
}
const argv = process.argv.slice(2);
const tipIdx = argv.indexOf("--tip");
const tipOnly = tipIdx >= 0 ? (argv[tipIdx + 1] || "midautumn") : null;
const eveMode = argv.includes("--eve");
const settingsMode = argv.includes("--settings");
const dailyMode = argv.includes("--daily");
const panelMode = argv.includes("--panel");
const termsMode = argv.includes("--terms");
const termIconsMode = argv.includes("--term-icons");
const closeUp = !!tipOnly || dailyMode || termIconsMode;
const mode = termIconsMode ? "term-icons" : panelMode ? "panel" : dailyMode ? "daily" : settingsMode ? "settings" : (tipOnly ? (eveMode ? "tip-eve" : "tip-only")
  : (termsMode ? "terms" : "all"));

function finish(report, error) {
  const name = termIconsMode ? "report-term-icons.json" : panelMode ? "report-panel.json" : dailyMode ? "report-daily.json"
    : settingsMode ? "report-settings.json"
    : (tipOnly ? (eveMode ? "report-tip-eve.json" : "report-tip.json")
      : (termsMode ? "report-terms.json" : "report.json"));
  fs.writeFileSync(path.join(outDir, name),
    JSON.stringify({ error: error || null, mode, shots: report }, null, 2));
  console.log(JSON.stringify({ ok: !error, error: error || null, count: report.length,
    bytes: report.reduce((n, r) => n + r.bytes, 0) }, null, 2));
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) { /* safe-delete guard */ }
  try { electron.app.quit(); } catch (_) { process.exit(0); }
}

// 浮层状态快照，写入报告用于核对每个节日的美化是否真正生效。
const readTip = `(() => {
  const el = document.getElementById('solar-term-tip');
  if (!el) return null;
  const text = (sel) => (el.querySelector(sel) || {}).textContent || '';
  return {
    cls: el.className,
    left: el.style.left, top: el.style.top,
    name: text('.st-festival-name'), greeting: text('.st-festival-greeting'),
    badge: text('.st-festival-badge'), label: text('.st-section-label'),
    kicker: text('.st-festival-kicker'),
    art: el.querySelectorAll('.st-festival-art').length,
    watermark: el.querySelectorAll('.st-festival-watermark').length,
    rows: el.querySelectorAll('.st-row').length,
    accent: el.style.getPropertyValue('--festival-accent'),
    rgb: el.style.getPropertyValue('--festival-rgb'),
    solemn: el.classList.contains('st-festival-solemn'),
    eve: el.classList.contains('st-eve-tip'),
    term: el.classList.contains('st-term-tip'),
  };
})()`;

electron.app.whenReady().then(async () => {
  const report = [];
  let win;
  try {
    win = new electron.BrowserWindow({
      width: 1280, height: 900, show: false,
      webPreferences: { preload, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
    });
    electron.session.defaultSession.webRequest.onBeforeRequest((d, done) => done({ cancel: /^https?:/i.test(d.url) }));
    win.webContents.on("console-message", (_e, level, message) => {
      if (level >= 2) console.error("[page]", message);
    });
    const run = (code) => win.webContents.executeJavaScript(code);
    await win.loadFile(path.join(root, "web", "index.html"));
    await sleep(1600);
    // 隐藏窗口下渲染被节流，capturePage 会拿到旧合成帧；显示窗口确保截图对应最新状态。
    win.show();
    await sleep(250);

    const diag = await run(`(() => {
      const c = document.getElementById('pond');
      const r = c ? c.getBoundingClientRect() : null;
      return { pond: !!window.Pond, cal: !!window.FestivalCalendar, tip: !!window.SolarTermTip,
        lunarRect: window.Pond && window.Pond.getLunarRect ? window.Pond.getLunarRect() : null,
        canvas: r ? { w: c.width, h: c.height, left: r.left, top: r.top, width: r.width, height: r.height } : null,
        inner: [window.innerWidth, window.innerHeight] };
    })()`);
    if (!diag.pond || !diag.cal || !diag.tip) {
      throw new Error("page scripts not ready: " + JSON.stringify(diag));
    }
    fs.writeFileSync(path.join(outDir, "diag.json"), JSON.stringify(diag, null, 2));

    // 设置面板模式：打开「池塘设置 → 外观与时钟」，高亮节日美化设置组。
    if (settingsMode) {
      const state = await run(`(() => {
        document.getElementById('btn-fish').click();
        document.getElementById('overlay-fish').style.backdropFilter = 'none';
        const tab = document.querySelector('[data-fish-tab="look"]');
        if (tab) tab.click();
        const target = Array.from(document.querySelectorAll('fieldset'))
          .find((n) => n.querySelector('#festival-optional'));
        if (target) {
          target.style.outline = '3px solid #C4382E';
          target.style.outlineOffset = '3px';
          target.style.background = 'rgba(196, 56, 46, 0.07)';
          const pane = target.closest('[data-fish-pane]');
          if (pane) pane.scrollTop = Math.max(0, target.offsetTop - 160);
        }
        return { opened: !document.getElementById('overlay-fish').classList.contains('hidden'),
          optionalChecked: document.getElementById('festival-optional').checked,
          pondSwitchPresent: !!document.getElementById('festival-pond'),
          highlighted: !!target };
      })()`);
      await sleep(600);
      win.show();
      await sleep(400);
      const img = await win.webContents.capturePage();
      const buf = img.toPNG();
      fs.writeFileSync(path.join(outDir, "festival-settings.png"), buf);
      console.log("shot settings", JSON.stringify(state), buf.length);
      finish([{ key: "settings", file: "festival-settings.png", bytes: buf.length, state }]);
      return;
    }

    // 截图专用：隐藏与节日无关的池畔小记（stub 环境显示「天气加载中」），
    // 固定浮层到画面中央偏上（真实运行时由农历行位置决定，此环境 getLunarRect 为 null）。
    // 特写模式用独立 scale 属性放大浮层，避开入场动画对 transform 的占用。
    await run(`(() => {
      window.__origSolarTermInfo = window.SolarTerm.solarTermInfo;
      const j = document.getElementById('journal'); if (j) j.style.display = 'none';
      const el = document.getElementById('solar-term-tip');
      el.style.left = '640px'; el.style.top = '150px';
      if (${JSON.stringify(closeUp)}) {
        el.style.scale = '1.85';
        el.style.transformOrigin = 'top center';
        el.style.top = '170px';
      }
      return true;
    })()`);

    // 日常浮层对照：同一张三行节气信息，切换「水底时钟」颜色/亮度看底色联动。
    if (dailyMode) {
      await run("window.FestivalCalendar.resolve = () => null; window.SolarTermTip.hide(); true");
      const cases = [
        { key: "default", label: "默认：晶体管绿 / 亮度 85%", color: null, opacity: null },
        { key: "ice", label: "冰蓝 / 亮度 85%", color: "#7fd8ff", opacity: "85" },
        { key: "dim", label: "晶体管绿 / 亮度 20%", color: null, opacity: "20" },
        { key: "amber", label: "琥珀橙 / 亮度 100%", color: "#ffb454", opacity: "100" },
      ];
      for (const c of cases) {
        await run(`(() => {
          localStorage.removeItem('bitan.clock.color');
          localStorage.removeItem('bitan.clock.opacity');
          ${c.color ? `localStorage.setItem('bitan.clock.color', ${JSON.stringify(c.color)});` : ""}
          ${c.opacity ? `localStorage.setItem('bitan.clock.opacity', ${JSON.stringify(c.opacity)});` : ""}
          window.SolarTermTip.hide();
          window.SolarTermTip.show();
          const el = document.getElementById('solar-term-tip');
          el.style.left = '640px'; el.style.top = '170px';
          return true;
        })()`);
        await sleep(520);
        const state = await run(readTip);
        const palette = await run(`(() => {
          const el = document.getElementById('solar-term-tip');
          const names = ['rgb', 'ink', 'base', 'base-2', 'mix', 'soft', 'strength'];
          return Object.fromEntries(names.map((n) => [n, el.style.getPropertyValue('--tip-' + n)]));
        })()`);
        const img = await win.webContents.capturePage();
        const buf = img.toPNG();
        const file = "daily-tip-" + c.key + ".png";
        fs.writeFileSync(path.join(outDir, file), buf);
        report.push({ key: c.key, label: c.label, file, bytes: buf.length, tip: state, palette });
        console.log("shot", c.key, buf.length);
      }
      finish(report);
      return;
    }

    // 24 节气图片总览（印章 / 灯笼 / 彩色图标）+ 四种「节气图片样式」面板对照。
    if (termIconsMode) {
      const order = ["lichun", "yushui", "jingzhe", "chunfen", "qingming", "guyu",
        "lixia", "xiaoman", "mangzhong", "xiazhi", "xiaoshu", "dashu",
        "liqiu", "chushu", "bailu", "qiufen", "hanlu", "shuangjiang",
        "lidong", "xiaoxue", "daxue", "dongzhi", "xiaohan", "dahan"];
      const names = Object.fromEntries(Calendar.TERMS.map((t) => [t.key.replace(/^term-/, ""), t.name]));
      const sheet = await win.webContents.executeJavaScript(`(async () => {
        const order = ${JSON.stringify(order)}, names = ${JSON.stringify(names)};
        const load = async (src) => { const i = new Image(); i.src = src; await i.decode(); return i; };
        const sets = await Promise.all(order.map((k) => Promise.all([
          load('assets/term-seal-' + k + '.png'),
          load('assets/term-lantern-' + k + '.png'),
          load('assets/festival-icon-term-' + k + '.png'),
        ])));
        const CW = 248, CH = 156, GAP = 12, PAD = 24;
        const c = document.createElement('canvas');
        c.width = PAD * 2 + 6 * (CW + GAP); c.height = 98 + 4 * (CH + GAP);
        const x = c.getContext('2d');
        x.fillStyle = '#FCFBF7'; x.fillRect(0, 0, c.width, c.height);
        x.fillStyle = '#8E140C'; x.font = 'bold 26px "STSong",serif';
        x.fillText('二十四节气图片总览 · 三种可选图片素材', PAD, 38);
        x.fillStyle = '#6B5A4E'; x.font = '14px sans-serif';
        x.fillText('每组从左到右：红篆刻印章 · 书法灯笼 · 彩色节气图标（均为 128×128 透明 PNG，运行时不联网）', PAD, 64);
        for (let i = 0; i < order.length; i++) {
          const col = i % 6, row = Math.floor(i / 6);
          const px = PAD + col * (CW + GAP), py = 98 + row * (CH + GAP);
          x.fillStyle = '#F5F1E8'; x.fillRect(px, py, CW, CH);
          x.strokeStyle = '#E4DAC8'; x.strokeRect(px + .5, py + .5, CW - 1, CH - 1);
          x.fillStyle = '#2E241E'; x.font = 'bold 18px "STSong",serif';
          x.fillText(names[order[i]], px + 12, py + 26);
          x.fillStyle = '#8A7B6B'; x.font = '11px sans-serif'; x.fillText(order[i], px + 64, py + 25);
          for (let j = 0; j < 3; j++) x.drawImage(sets[i][j], px + 8 + j * 78, py + 40, 74, 74);
          x.fillStyle = '#7A6D5E'; x.font = '11px sans-serif';
          ['红篆刻印章', '书法灯笼', '彩色图标'].forEach((t, j) => x.fillText(t, px + 8 + j * 78, py + 134));
        }
        return c.toDataURL('image/png');
      })()`);
      const sheetBuf = Buffer.from(sheet.slice(sheet.indexOf(",") + 1), "base64");
      fs.writeFileSync(path.join(outDir, "term-icons-sheet.png"), sheetBuf);
      report.push({ file: "term-icons-sheet.png", bytes: sheetBuf.length, terms: order.length, styles: 3 });
      console.log("shot term-icons-sheet.png", sheetBuf.length);

      // 24 节气「创意艺术字大字」可选图片总览（竖排两字上下）。
      const artSheet = await win.webContents.executeJavaScript(`(async () => {
        const order = ${JSON.stringify(order)}, names = ${JSON.stringify(names)};
        const load = async (src) => { const i = new Image(); i.src = src; await i.decode(); return i; };
        const imgs = await Promise.all(order.map(k => load('assets/term-art-' + k + '.png')));
        const CW = 130, CH = 300, GAP = 8, PAD = 22;
        const c = document.createElement('canvas');
        c.width = PAD * 2 + 8 * (CW + GAP); c.height = 88 + 3 * (CH + GAP);
        const x = c.getContext('2d');
        x.fillStyle = '#FCFBF7'; x.fillRect(0, 0, c.width, c.height);
        x.fillStyle = '#8E140C'; x.font = 'bold 26px "STSong",serif';
        x.fillText('二十四节气创意艺术字大字总览 · 对应 1.jpg / 2.jpg / 3.jpg', PAD, 38);
        x.fillStyle = '#6B5A4E'; x.font = '14px sans-serif';
        x.fillText('设置项「节气名称大字 → 创意艺术字图片」启用；透明 PNG，运行时不联网（128×256 竖排 / 256×128 横排）', PAD, 64);
        for (let i = 0; i < order.length; i++) {
          const col = i % 8, row = Math.floor(i / 8);
          const px = PAD + col * (CW + GAP), py = 88 + row * (CH + GAP);
          x.fillStyle = '#F5F1E8'; x.fillRect(px, py, CW, CH);
          x.strokeStyle = '#E4DAC8'; x.strokeRect(px + .5, py + .5, CW - 1, CH - 1);
          x.drawImage(imgs[i], px + (CW - 106) / 2, py + 12, 106, 212);
          x.fillStyle = '#2E241E'; x.font = 'bold 16px "STSong",serif'; x.textAlign = 'center';
          x.fillText(names[order[i]] + ' ' + order[i], px + CW / 2, py + 252);
          x.textAlign = 'left';
        }
        return c.toDataURL('image/png');
      })()`);
      const artBuf = Buffer.from(artSheet.slice(artSheet.indexOf(",") + 1), "base64");
      fs.writeFileSync(path.join(outDir, "term-art-sheet.png"), artBuf);
      report.push({ file: "term-art-sheet.png", bytes: artBuf.length, terms: order.length });
      console.log("shot term-art-sheet.png", artBuf.length);

      const theme = Calendar.themeFor("term-lichun");
      const forced = Object.assign({}, theme, {
        phase: "festival", dayIndex: 0, totalDays: theme.days, priority: theme.priority,
        dayKey: "", festivalDay: "", windowStart: "", windowEnd: "", tz: Calendar.DEFAULT_TZ,
      });
      for (const style of ["seal", "lantern", "emoji", "none"]) {
        await run(`(() => {
          window.FestivalCalendar.resolve = () => (${JSON.stringify(forced)});
          localStorage.setItem('bitan.festival.panel', '1');
          localStorage.setItem('bitan.festival.panel.termIcon', ${JSON.stringify(style)});
          window.SolarTermTip.hide();
          window.FestivalPanel.refresh();
          const p = document.getElementById('festival-panel');
          p.style.animation = 'none'; p.style.opacity = '1'; p.style.transform = 'none';
          return true;
        })()`);
        const expected = style === "none" ? 0 : (style === "emoji" ? 2 : 3);
        for (let i = 0; i < 20; i++) {
          const ready = await run(`(() => {
            const imgs = Array.from(document.querySelectorAll('#festival-panel img'));
            return imgs.length === ${expected} && imgs.every((n) => n.complete && n.naturalWidth > 0);
          })()`);
          if (ready) break;
          await sleep(100);
        }
        await sleep(450);
        const state = await run("window.FestivalPanel.state()");
        const buf = (await win.webContents.capturePage()).toPNG();
        const file = "panel-term-lichun-style-" + style + ".png";
        fs.writeFileSync(path.join(outDir, file), buf);
        report.push({ style, file, bytes: buf.length, state });
        console.log("shot", file, buf.length);
      }
      // 「节气名称大字 → 创意艺术字图片」面板对照（竖排 + 横排）。
      for (const [label, vertical] of [["vertical", "1"], ["horizontal", "0"]]) {
        await run(`(() => {
          window.FestivalCalendar.resolve = () => (${JSON.stringify(forced)});
          localStorage.setItem('bitan.festival.panel', '1');
          localStorage.setItem('bitan.festival.panel.vertical', ${JSON.stringify(vertical)});
          localStorage.setItem('bitan.festival.panel.termName', 'art');
          localStorage.removeItem('bitan.festival.panel.termIcon');
          window.SolarTermTip.hide();
          window.FestivalPanel.refresh();
          const p = document.getElementById('festival-panel');
          p.style.animation = 'none'; p.style.opacity = '1'; p.style.transform = 'none';
          return true;
        })()`);
        for (let i = 0; i < 20; i++) {
          const ready = await run(`(() => {
            const imgs = Array.from(document.querySelectorAll('#festival-panel img'));
            return imgs.length > 0 && imgs.every((n) => n.complete && n.naturalWidth > 0);
          })()`);
          if (ready) break;
          await sleep(100);
        }
        await sleep(450);
        const state = await run("window.FestivalPanel.state()");
        const buf = (await win.webContents.capturePage()).toPNG();
        const file = "panel-term-lichun-name-art-" + label + ".png";
        fs.writeFileSync(path.join(outDir, file), buf);
        report.push({ nameArt: label, file, bytes: buf.length, state });
        console.log("shot", file, buf.length);
      }
      await run("localStorage.removeItem('bitan.festival.panel.termName')");
      finish(report);
      return;
    }

    // 左侧 1/3 信息面板：注入代表主题，隐藏悬停浮层，只截面板效果。
    if (panelMode) {
      const cases = [
        { key: "midautumn", phase: "festival", dayIndex: 0 },
        { key: "midautumn", phase: "festival", dayIndex: 1, tag: "day2" },
        { key: "midautumn", phase: "festival", dayIndex: 2, tag: "day3" },
        { key: "midautumn", phase: "eve", dayIndex: -1, tag: "eve" },
        { key: "spring", phase: "festival", dayIndex: 0 },
        { key: "qingming", phase: "festival", dayIndex: 0 },
        { key: "term-lichun", phase: "festival", dayIndex: 0 },
        { key: "term-shuangjiang", phase: "eve", dayIndex: -1 },
        { key: "zhongyuan", phase: "festival", dayIndex: 0 },
        { key: "nationalday", phase: "festival", dayIndex: 3 },
        { key: "midautumn", phase: "festival", dayIndex: 0, opacity: "40", tag: "opacity40" },
        { key: "midautumn", phase: "festival", dayIndex: 0, edge: "0", tag: "edge0" },
        { key: "midautumn", phase: "festival", dayIndex: 0, edge: "100", tag: "edge100" },
        { key: "midautumn", phase: "festival", dayIndex: 0, vertical: false, tag: "horizontal" },
      ];
      for (const c of cases) {
        const theme = Calendar.themeFor(c.key);
        const forced = Object.assign({}, theme, {
          phase: c.phase, dayIndex: c.dayIndex === undefined ? (theme.category === "term" ? 0 : 1) : c.dayIndex,
          totalDays: theme.days,
          priority: theme.priority, dayKey: "", festivalDay: "", windowStart: "", windowEnd: "",
          tz: Calendar.DEFAULT_TZ,
        });
        await run(`(() => {
          window.FestivalCalendar.resolve = () => (${JSON.stringify(forced)});
          localStorage.setItem('bitan.festival.panel', '1');
          ${c.opacity ? `localStorage.setItem('bitan.festival.panel.opacity', ${JSON.stringify(c.opacity)});`
            : "localStorage.removeItem('bitan.festival.panel.opacity');"}
          ${c.edge !== undefined ? `localStorage.setItem('bitan.festival.panel.edge', ${JSON.stringify(c.edge)});`
            : "localStorage.removeItem('bitan.festival.panel.edge');"}
          localStorage.setItem('bitan.festival.panel.vertical', ${JSON.stringify(c.vertical === false ? "0" : "1")});
          localStorage.removeItem('bitan.festival.panel.termIcon');
          localStorage.removeItem('bitan.festival.panel.termName');
          window.SolarTermTip.hide();
          window.FestivalPanel.refresh();
          // 截图取最终态，跳过 0.5s 入场动画，避免落在半透明/位移的初始帧。
          const p = document.getElementById('festival-panel');
          p.style.animation = 'none'; p.style.opacity = '1'; p.style.transform = 'none';
          return true;
        })()`);
        for (let i = 0; i < 20; i++) {
          const ready = await run(`(() => {
            const el = document.getElementById('festival-panel');
            const imgs = Array.from(el.querySelectorAll('img'));
            return imgs.length === 2 && imgs.every((n) => n.complete && n.naturalWidth > 0);
          })()`);
          if (ready) break;
          await sleep(100);
        }
        await sleep(650);
        const state = await run("window.FestivalPanel.state()");
        const img = await win.webContents.capturePage();
        const buf = img.toPNG();
        const file = "panel-" + c.key + (c.phase === "eve" && !c.tag ? "-eve" : "") + (c.tag ? "-" + c.tag : "") + ".png";
        fs.writeFileSync(path.join(outDir, file), buf);
        report.push({ key: c.key, phase: c.phase, dayIndex: forced.dayIndex,
          opacity: c.opacity || null, edge: c.edge === undefined ? 0 : Number(c.edge),
          vertical: c.vertical !== false, file, bytes: buf.length, state });
        console.log("shot", file, buf.length);
      }
      finish(report);
      return;
    }

    const list = termsMode ? Calendar.TERMS
      : (tipOnly ? Calendar.ENTRIES.filter((f) => f.key === tipOnly) : Calendar.FESTIVALS);
    if (!list.length) throw new Error("unknown theme key: " + (tipOnly || "none"));

    for (const f of list) {
      const theme = Calendar.themeFor(f.key);
      const forced = Object.assign({}, theme, {
        phase: eveMode ? "eve" : "festival", dayIndex: termsMode ? 0 : 1, totalDays: f.days, priority: f.priority,
        dayKey: "", festivalDay: "", windowStart: "", windowEnd: "", tz: Calendar.DEFAULT_TZ,
      });
      await run(`(() => {
        window.FestivalCalendar.resolve = () => (${JSON.stringify(forced)});
        ${(termsMode || theme.category === "term") ? "window.SolarTerm.solarTermInfo = () => (" + JSON.stringify(termInfoFor(f.name)) + ");" : ""}
        window.SolarTermTip.hide();
        window.SolarTermTip.show();
        const el = document.getElementById('solar-term-tip');
        el.style.left = '640px'; el.style.top = ${JSON.stringify(tipOnly ? "170px" : "150px")};
        return true;
      })()`);
      // 等徽章/水印图片 onload 与入场动画结束。
      await sleep(650);
      if (!eveMode) {
        for (let i = 0; i < 20; i++) {
          const ready = await run(`(() => {
            const el = document.getElementById('solar-term-tip');
            const arts = Array.from(el.querySelectorAll('.st-festival-art, .st-festival-watermark'));
            return arts.length >= 2 && arts.every((n) => n.complete && n.naturalWidth > 0);
          })()`);
          if (ready) break;
          await sleep(100);
        }
      }
      await sleep(320);
      const state = await run(readTip);
      const img = await win.webContents.capturePage();
      const buf = img.toPNG();
      const file = termsMode ? "term-" + f.key.replace(/^term-/, "") + ".png"
        : "festival-" + f.key + (tipOnly ? (eveMode ? "-eve-tip" : "-tip") : "") + ".png";
      fs.writeFileSync(path.join(outDir, file), buf);
      report.push({ key: f.key, name: f.name, color: f.color, greeting: f.greeting,
        season: f.season || null, category: theme.category, optional: !!f.optional,
        file, bytes: buf.length, tip: state });
      console.log("shot", f.key, buf.length);
    }

    // 浮层特写模式：额外截一张「关闭节日美化」的基准浮层，便于对照差异。
    if (tipOnly && !eveMode) {
      await run(`(() => {
        window.FestivalCalendar.resolve = () => null;
        window.SolarTerm.solarTermInfo = window.__origSolarTermInfo;
        window.SolarTermTip.hide();
        window.SolarTermTip.show();
        const el = document.getElementById('solar-term-tip');
        el.style.left = '640px'; el.style.top = '170px';
        return true;
      })()`);
      await sleep(450);
      const offState = await run(readTip);
      const img = await win.webContents.capturePage();
      const buf = img.toPNG();
      fs.writeFileSync(path.join(outDir, "festival-tip-off.png"), buf);
      report.push({ key: "off", name: "关闭节日美化（基准）", file: "festival-tip-off.png",
        bytes: buf.length, tip: offState });
      console.log("shot off", buf.length);
    }
    finish(report);
  } catch (error) {
    finish(report, String(error.stack || error));
  }
});
