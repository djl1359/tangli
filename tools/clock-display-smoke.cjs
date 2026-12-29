"use strict";

// End-to-end smoke test for the three pond-bottom rows (date / time / lunar)
// through the real pond-clock helpers and the real Chromium canvas renderer.
// It toggles each row, checks the row slots (even spacing, lone row centered,
// two rows on the upper two lines) and cycles every format set.
// Usage: env -u ELECTRON_RUN_AS_NODE node_modules/electron/dist/electron.exe tools/clock-display-smoke.cjs
const { app, BrowserWindow, session } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const root = path.resolve(__dirname, "..");
const web = path.join(root, "web");
const result = path.join(root, "dist", "clock-display-smoke.json");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "tangli-clock-display-"));
app.setPath("userData", path.join(temp, "profile"));
if (process.argv.includes("--software")) app.disableHardwareAcceleration();

const hook = `
  window.__clockDisplayProbe = function (display, hidden) {
    const previous = { ctx, dpr, W, H, floorClockText, floorClockSecond, floorClockTz,
      floorClockSkinKey, floorClockColors, floorClockDisplayKey, stateTz: state.tz };
    const W0 = 700, H0 = 460;
    const layer = makeCanvas(W0, H0);
    try {
      ctx = layer.getContext("2d"); dpr = 1; W = W0; H = H0;
      state.tz = "Asia/Shanghai";
      localStorage.setItem("bitan.journal.hidden", JSON.stringify(hidden !== false));
      if (display) localStorage.setItem("bitan.clock.display", JSON.stringify(display));
      else localStorage.removeItem("bitan.clock.display");
      floorClockSecond = -1; floorClockDisplayKey = null;
      floorClockSkinKey = null; floorClockColors = null;
      ctx.clearRect(0, 0, W0, H0);
      drawFloorClock();
      const data = ctx.getImageData(0, 0, W0, H0).data;
      const band = (y0, y1) => {
        let n = 0, sum = 0;
        for (let y = y0; y < y1; y++) {
          for (let x = 60; x < 640; x++) {
            if (data[(y * W0 + x) * 4 + 3] > 40) { n++; sum += y; }
          }
        }
        return { n, y: n ? +(sum / n).toFixed(1) : null };
      };
      const rows = [band(185, 232), band(233, 292), band(293, 350)];
      return {
        date: rows[0].n, time: rows[1].n, lunar: rows[2].n,
        centers: rows.map((row) => row.y),
        rows: window.PondClock.formatDisplay(new Date(), "Asia/Shanghai", window.PondClock.readDisplay()),
        display: window.PondClock.readDisplay(),
        lunarRect: window.Pond.getLunarRect(),
      };
    } finally {
      ctx = previous.ctx; dpr = previous.dpr; W = previous.W; H = previous.H;
      floorClockText = previous.floorClockText; floorClockSecond = previous.floorClockSecond;
      floorClockTz = previous.floorClockTz; floorClockSkinKey = previous.floorClockSkinKey;
      floorClockColors = previous.floorClockColors; floorClockDisplayKey = previous.floorClockDisplayKey;
      state.tz = previous.stateTz;
    }
  };
`;
const source = fs.readFileSync(path.join(web, "pond.js"), "utf8");
const marker = "  window.Pond = {";
if (!source.includes(marker)) throw new Error("Cannot instrument clock renderer");
fs.writeFileSync(path.join(temp, "pond.js"), source.replace(marker, hook + marker));
const scripts = ["seasons.js", "fish-species.js", "fish-art.js", "fish-motion.js", "performance-governor.js", "boss-activity.js",
  "boss-dance.js", "boss-dance-rig.js", "pond-performance.js", "boss-character.js", "pond-clock.js", "butterfly-flight.js", "pond-wildlife.js"];
const html = "<!doctype html><meta charset=utf-8><base href=" + JSON.stringify(pathToFileURL(web + path.sep).href) + ">" +
  scripts.map((name) => `<script src=${JSON.stringify(name)}></script>`).join("") +
  `<script src=${JSON.stringify(pathToFileURL(path.join(temp, "pond.js")).href)}></script>`;
fs.writeFileSync(path.join(temp, "test.html"), html);

const DEFAULT = {
  dateEnabled: true, dateFormat: "cn-week",
  timeEnabled: true, timeFormat: "hms",
  lunarEnabled: true, lunarFormat: "lunar",
};

app.whenReady().then(async () => {
  let win;
  try {
    session.defaultSession.webRequest.onBeforeRequest((details, callback) => callback({ cancel: /^https?:/i.test(details.url) }));
    win = new BrowserWindow({ width: 720, height: 480, show: false, webPreferences: { backgroundThrottling: false } });
    await win.loadFile(path.join(temp, "test.html"));
    const probe = (patch, hidden = true) => win.webContents.executeJavaScript(
      `window.__clockDisplayProbe(${JSON.stringify({ ...DEFAULT, ...patch })}, ${JSON.stringify(hidden)})`);
    const all = await probe();
    const noLunar = await probe({ lunarEnabled: false });
    const noDate = await probe({ dateEnabled: false });
    const noTime = await probe({ timeEnabled: false });
    const onlyDate = await probe({ timeEnabled: false, lunarEnabled: false });
    const onlyTime = await probe({ dateEnabled: false, lunarEnabled: false });
    const onlyLunar = await probe({ dateEnabled: false, timeEnabled: false });
    const none = await probe({ dateEnabled: false, timeEnabled: false, lunarEnabled: false });
    const shownJournal = await probe({}, false);
    const formats = await probe({ dateFormat: "iso", timeFormat: "cn-hm", lunarFormat: "lunar-full" });
    // The LED second changes between probes and canvas text antialiasing can
    // vary by a few pixels, so untouched bands are compared with a tolerance;
    // only the row being toggled must appear/disappear.
    const close = (a, b) => Math.abs(a - b) <= 120;
    const middleOnly = (sample) => sample.date === 0 && sample.time > 100 && sample.lunar === 0 &&
      sample.centers[0] === null && sample.centers[1] !== null && sample.centers[2] === null;
    const upperTwo = (sample) => sample.date > 100 && sample.time > 100 && sample.lunar === 0 &&
      sample.centers[0] !== null && sample.centers[1] !== null && sample.centers[2] === null;
    const checks = {
      threeRows: all.date > 100 && all.time > 200 && all.lunar > 100,
      // 字体光栅化与背景噪声会造成重心像素轻微漂移，允许 8px 内的行距差。
      equalSpacing: Math.abs((all.centers[1] - all.centers[0]) - (all.centers[2] - all.centers[1])) <= 8,
      lunarToggle: all.lunar > noLunar.lunar + 80 && noLunar.lunar === 0 &&
        close(noLunar.date, all.date) && noLunar.time > 100 && upperTwo(noLunar),
      // With one row removed the remaining two move to the upper two bands,
      // so the band names no longer match the row names.
      dateToggle: noDate.rows.date === "" && upperTwo(noDate),
      timeToggle: noTime.rows.time === "" && upperTwo(noTime),
      singleDate: middleOnly(onlyDate),
      singleTime: middleOnly(onlyTime),
      singleLunar: middleOnly(onlyLunar),
      allOff: none.date === 0 && none.time === 0 && none.lunar === 0,
      journalVisible: shownJournal.date === 0 && shownJournal.time === 0 && shownJournal.lunar === 0,
      formats: /^\d{4}-\d{2}-\d{2}$/.test(formats.rows.date) && /时/.test(formats.rows.time) &&
        /年/.test(formats.rows.lunar),
      formatsDrawn: formats.date > 100 && formats.time > 100 && formats.lunar > 100,
      // The lunar hover hit-box must follow the drawn lunar row and disappear
      // when the lunar row is switched off (used by solar-term-tip.js).
      lunarRect: !!all.lunarRect && all.lunarRect.left < all.lunarRect.right &&
        all.lunarRect.right - all.lunarRect.left > 50 && all.lunarRect.top >= 270 &&
        all.lunarRect.bottom <= 360 && all.lunarRect.cx > 0,
      lunarRectOff: noLunar.lunarRect === null && none.lunarRect === null,
    };
    const failed = Object.keys(checks).filter((key) => !checks[key]);
    const payload = { ok: failed.length === 0, failed, checks,
      all, noLunar, noDate, noTime, onlyDate, onlyTime, onlyLunar, none, shownJournal,
      formats: { rows: formats.rows, date: formats.date, time: formats.time, lunar: formats.lunar }, temp };
    fs.mkdirSync(path.dirname(result), { recursive: true });
    fs.writeFileSync(result, JSON.stringify(payload, null, 2));
    console.log(JSON.stringify(payload));
    if (win && !win.isDestroyed()) win.destroy();
    app.exit(failed.length ? 1 : 0);
  } catch (error) {
    console.error(String(error.stack || error));
    if (win && !win.isDestroyed()) win.destroy();
    app.exit(1);
  }
});
