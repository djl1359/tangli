"use strict";

// Verify the moon stays a complete disc when the coarse foliage mask crosses it.
// Runs drawMoonOnWater in Chromium's canvas with the real pond bed and cover.
const { app, BrowserWindow, session } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const root = path.resolve(__dirname, "..");
const web = path.join(root, "web");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "tangli-moon-render-"));
app.setPath("userData", path.join(temp, "profile"));
if (process.argv.includes("--software")) app.disableHardwareAcceleration();

const hook = `
  window.__moonProbe = async function (mode, hour) {
    await bedPhoto.decode().catch(() => {});
    const previous = { W, H, ctx, dpr, cover, bg, realistic };
    const el = makeCanvas(1080, 672);
    try {
      W = 1080; H = 672; dpr = 1;
      bakeBackground();
      ctx = el.getContext("2d");
      const grad = ctx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, "#163a4c");
      grad.addColorStop(1, "#0d2c3c");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
      state.moonMode = mode;
      state.hour = hour;
      state.effect = "clear";
      state.overcast = false;
      const arc = PondLight.dayArc(0);
      const light = PondLight.resolve(arc, hour, state.effect, moonPhase(), state.overcast);
      if (!light.moon) return { error: "moon not visible", mode, hour };
      drawMoonOnWater(0, light);
      const layer = moonFx.layer;
      const lg = layer.getContext("2d");
      const sz = moonFx.sprite.width / dpr;
      const R = sz / 7.6;
      const cx = Math.round((4 + sz / 2) * dpr);
      const cy = Math.round((sz / 2) * dpr);
      const probe = (dx, dy) => lg.getImageData(Math.round(cx + dx * R * dpr), Math.round(cy + dy * R * dpr), 1, 1).data[3];
      const alpha = {
        center: probe(0, 0),
        left: probe(-0.45, 0),
        right: probe(0.45, 0),
        top: probe(0, -0.45),
        bottom: probe(0, 0.45),
      };
      const coverRatio = cover ? cover.m.reduce((a, b) => a + b, 0) / cover.m.length : 0;
      return { mode, hour, phase: light.moon.phase, illum: light.moon.illum, fade: light.moon.fade, alpha, coverRatio };
    } finally {
      ({ W, H, ctx, dpr, cover, bg, realistic } = previous);
    }
  };
`;
const source = fs.readFileSync(path.join(web, "pond.js"), "utf8");
const marker = "  window.Pond = {";
if (!source.includes(marker)) throw new Error("Cannot instrument moon renderer");
fs.writeFileSync(path.join(temp, "pond.js"), source.replace(marker, hook + marker));
const scripts = ["seasons.js", "pond-light.js", "fish-species.js", "fish-art.js", "fish-motion.js", "performance-governor.js", "boss-activity.js", "boss-dance.js", "boss-dance-rig.js",
  "pond-performance.js", "boss-character.js", "butterfly-flight.js", "pond-wildlife.js"];
const html = "<!doctype html><meta charset=utf-8><base href=" + JSON.stringify(pathToFileURL(web + path.sep).href) + ">" +
  scripts.map((name) => `<script src=${JSON.stringify(name)}></script>`).join("") +
  `<script src=${JSON.stringify(pathToFileURL(path.join(temp, "pond.js")).href)}></script>`;
fs.writeFileSync(path.join(temp, "test.html"), html);

app.whenReady().then(async () => {
  let win;
  try {
    session.defaultSession.webRequest.onBeforeRequest((details, callback) => callback({ cancel: /^https?:/i.test(details.url) }));
    win = new BrowserWindow({ width: 320, height: 240, show: false, webPreferences: { backgroundThrottling: false } });
    await win.loadFile(path.join(temp, "test.html"));
    const cases = [
      ["full", 18.35],
      ["full", 23],
      ["full", 0],
      ["auto", 23],
    ];
    const results = [];
    for (const [mode, hour] of cases) {
      results.push(await win.webContents.executeJavaScript(`window.__moonProbe(${JSON.stringify(mode)}, ${hour})`));
    }
    // 满月时四向都应完整；auto 模式跟随真实月相，非满月时月盘本身有明暗边界，
    // 只需确认月盘中心未被荷叶遮罩硬切。
    // auto 模式跟随真实月相；月亮在指定时刻本就不可见是合法天文结果（与日期相关），
    // 不应判定为荷叶遮罩回归。三个 full 模式案例仍严格校验月盘完整性。
    const checked = results.filter((r) => !(r.mode === "auto" && r.error === "moon not visible"));
    const ok = checked.length >= 3 && checked.every((r) => !r.error && r.coverRatio > 0.05 && r.fade > 0.1 &&
      (r.illum > 0.95 ? Object.values(r.alpha).every((a) => a > 180) : r.alpha.center > 180));
    console.log(JSON.stringify({ ok, software: process.argv.includes("--software"), temp, results }));
    if (win && !win.isDestroyed()) win.destroy();
    app.exit(ok ? 0 : 1);
  } catch (error) {
    console.error(String(error.stack || error));
    if (win && !win.isDestroyed()) win.destroy();
    app.exit(1);
  }
});
