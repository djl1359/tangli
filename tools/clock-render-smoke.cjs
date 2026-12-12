"use strict";

// Exercise the real seven-segment clock renderer through Chromium canvas.
// Verifies the LED time is drawn, that its colour follows the configured skin,
// and that the segments light up (non-background pixels above the date line).
const { app, BrowserWindow, session } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const root = path.resolve(__dirname, "..");
const web = path.join(root, "web");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "tangli-clock-render-"));
app.setPath("userData", path.join(temp, "profile"));
if (process.argv.includes("--software")) app.disableHardwareAcceleration();

const hook = `
  window.__clockProbe = function (skin) {
    const previous = { ctx, dpr, W, H, floorClockText, floorClockSecond, floorClockTz, floorClockSkinKey, floorClockColors, stateTz: state.tz };
    const W0 = 700, H0 = 460;
    const layer = makeCanvas(W0, H0);
    try {
      ctx = layer.getContext("2d"); dpr = 1; W = W0; H = H0;
      state.tz = "Asia/Shanghai";
      window.PondClock = {
        DEFAULT_COLOR: "#7dffb2", DEFAULT_OPACITY: 85, DEFAULT_SIZE: 100, DEFAULT_FONT: "seg7",
        isHidden: () => true,
        format: () => ({ date: "2026年12月9日 星期三", time: "10:08:09", weekday: "星期三" }),
        localFallback: () => ({ date: "2026年12月9日 星期三", time: "10:08:09" }),
        readSkin: () => skin,
        isSeg7: (font) => !font || font === "seg7",
        isGlyphFont: (font) => ["seg7", "lcd-bold", "lcd-outline", "lcd-thin", "lcd-wide", "lcd-dot-square", "lcd-dot-round"].indexOf(font) !== -1,
        fontStack: (font) => ({ mono: "'Consolas', monospace", yahei: "'Microsoft YaHei', sans-serif" })[font] || "'Consolas', monospace",
        hexToRgb: (value) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(value)); return m ? {
          r: parseInt(m[1].slice(0,2),16), g: parseInt(m[1].slice(2,4),16), b: parseInt(m[1].slice(4,6),16) } : null; },
      };
      floorClockSecond = -1; floorClockSkinKey = null; floorClockColors = null;
      ctx.clearRect(0, 0, W0, H0);
      drawFloorClock();
      const data = ctx.getImageData(0, 0, W0, H0).data;
      // Time band sits below centreY=0.52H (239) + size*0.15, roughly y 250..390.
      let lit = 0, rSum = 0, gSum = 0, bSum = 0;
      for (let y = 250; y < 400; y++) {
        for (let x = 100; x < 600; x++) {
          const i = (y * W0 + x) * 4;
          if (data[i + 3] > 40) { lit++; rSum += data[i]; gSum += data[i + 1]; bSum += data[i + 2]; }
        }
      }
      return { lit, avgR: lit ? Math.round(rSum / lit) : 0, avgG: lit ? Math.round(gSum / lit) : 0,
        avgB: lit ? Math.round(bSum / lit) : 0 };
    } finally {
      ctx = previous.ctx; dpr = previous.dpr; W = previous.W; H = previous.H;
      floorClockText = previous.floorClockText; floorClockSecond = previous.floorClockSecond;
      floorClockTz = previous.floorClockTz; floorClockSkinKey = previous.floorClockSkinKey;
      floorClockColors = previous.floorClockColors; state.tz = previous.stateTz;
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

app.whenReady().then(async () => {
  let win;
  try {
    session.defaultSession.webRequest.onBeforeRequest((details, callback) => callback({ cancel: /^https?:/i.test(details.url) }));
    win = new BrowserWindow({ width: 720, height: 480, show: false, webPreferences: { backgroundThrottling: false } });
    await win.loadFile(path.join(temp, "test.html"));
    const green = await win.webContents.executeJavaScript(`window.__clockProbe({ color: "#7dffb2", opacity: 85, size: 100, font: "seg7" })`);
    const amber = await win.webContents.executeJavaScript(`window.__clockProbe({ color: "#ffb454", opacity: 85, size: 100, font: "seg7" })`);
    const dim = await win.webContents.executeJavaScript(`window.__clockProbe({ color: "#7dffb2", opacity: 20, size: 100, font: "seg7" })`);
    const large = await win.webContents.executeJavaScript(`window.__clockProbe({ color: "#7dffb2", opacity: 85, size: 180, font: "seg7" })`);
    const small = await win.webContents.executeJavaScript(`window.__clockProbe({ color: "#7dffb2", opacity: 85, size: 60, font: "seg7" })`);
    const mono = await win.webContents.executeJavaScript(`window.__clockProbe({ color: "#7dffb2", opacity: 85, size: 100, font: "mono" })`);
    const faces = {};
    for (const face of ["seg7", "lcd-bold", "lcd-outline", "lcd-thin", "lcd-wide", "lcd-dot-square", "lcd-dot-round"]) {
      faces[face] = await win.webContents.executeJavaScript(
        `window.__clockProbe({ color: "#7dffb2", opacity: 85, size: 100, font: "${face}" })`);
    }
    const faceNames = Object.keys(faces);
    const allFacesLit = faceNames.every((name) => faces[name].lit > 100);
    const boldHeavierThanThin = faces["lcd-bold"].lit > faces["lcd-thin"].lit;
    const wideHeavierThanBold = faces["lcd-wide"].lit > faces["lcd-bold"].lit;
    const ok = green.lit > 200 && amber.lit > 200 &&
      green.avgG > green.avgR && amber.avgR > amber.avgG &&
      dim.lit > 0 && dim.lit < green.lit && // lower opacity -> fewer lit pixels
      large.lit > green.lit * 1.3 && // larger digits -> more lit pixels
      small.lit > 0 && small.lit < green.lit * 0.8 && // shorter digits -> fewer
      mono.lit > 100 && mono.avgG > mono.avgR && // font mode renders in the chosen colour
      allFacesLit && boldHeavierThanThin && wideHeavierThanBold; // all LCD faces render distinctly
    console.log(JSON.stringify({ ok, software: process.argv.includes("--software"), temp, green, amber, dim, large, small, mono,
      faces, allFacesLit, boldHeavierThanThin, wideHeavierThanBold }));
    if (win && !win.isDestroyed()) win.destroy();
    app.exit(ok ? 0 : 1);
  } catch (error) {
    console.error(String(error.stack || error));
    if (win && !win.isDestroyed()) win.destroy();
    app.exit(1);
  }
});
