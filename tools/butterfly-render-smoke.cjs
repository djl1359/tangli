"use strict";

// Verify butterflies are rendered as AIRBORNE: a flattened shadow sits on the
// water surface (b.x, b.y) while the colourful body is drawn `altitude` pixels
// higher, so the insect reads as flying above the pond instead of in it.
const { app, BrowserWindow, session } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const root = path.resolve(__dirname, "..");
const web = path.join(root, "web");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "tangli-butterfly-render-"));
app.setPath("userData", path.join(temp, "profile"));
if (process.argv.includes("--software")) app.disableHardwareAcceleration();

const hook = `
  window.__butterflyProbe = function () {
    const previous = { ctx, dpr, W, H, seasonWeights, effect: state.effect, leafPieces };
    const W0 = 600, H0 = 400;
    const layer = makeCanvas(W0, H0);
    try {
      ctx = layer.getContext("2d"); dpr = 1; W = W0; H = H0;
      seasonWeights = { spring: 0, summer: 1, autumn: 0, winter: 0 };
      state.effect = "none";
      leafPieces = [];
      // The wander course points right; the drawn heading derived from
      // velocity must point right as well.
      const b = { x: 300, y: 260, a: 0, heading: Math.PI / 2, scale: 1, speed: 30,
        phase: 0, flap: 10, kind: "white", altitude: 24 };
      ctx.clearRect(0, 0, W0, H0);
      drawButterfly(b, 0.08); // cycle -> spread near 1
      const data = ctx.getImageData(0, 0, W0, H0).data;
      const alphaAt = (x, y) => data[(Math.round(y) * W0 + Math.round(x)) * 4 + 3];
      // Scan a vertical strip around x=300 for non-transparent rows.
      const rows = [];
      for (let y = 150; y <= 300; y++) {
        let maxA = 0;
        for (let x = 270; x <= 330; x++) maxA = Math.max(maxA, alphaAt(x, y));
        if (maxA > 8) rows.push({ y, a: maxA });
      }
      const bodyPixels = rows.filter((r) => r.y < 250);   // above water line
      const shadowPixels = rows.filter((r) => r.y >= 258); // at/below water line
      const bodyMaxAlpha = bodyPixels.reduce((m, r) => Math.max(m, r.a), 0);

      // Re-render in mid-winter snow: the butterfly must stay just as vivid,
      // with no seasonal/weather fading.
      seasonWeights = { spring: 0, summer: 0, autumn: 0, winter: 1 };
      state.effect = "snow";
      ctx.clearRect(0, 0, W0, H0);
      drawButterfly(b, 0.08);
      const winter = ctx.getImageData(0, 0, W0, H0).data;
      let winterMaxAlpha = 0;
      for (let y = 150; y < 250; y++) {
        for (let x = 270; x <= 330; x++) winterMaxAlpha = Math.max(winterMaxAlpha, winter[(y * W0 + x) * 4 + 3]);
      }
      return {
        bodyTop: bodyPixels.length ? bodyPixels[0].y : null,
        bodyBottom: bodyPixels.length ? bodyPixels[bodyPixels.length - 1].y : null,
        shadowTop: shadowPixels.length ? shadowPixels[0].y : null,
        shadowBottom: shadowPixels.length ? shadowPixels[shadowPixels.length - 1].y : null,
        bodyCount: bodyPixels.length,
        shadowCount: shadowPixels.length,
        bodyMaxAlpha,
        winterMaxAlpha,
        waterY: b.y,
        altitude: b.altitude,
      };
    } finally {
      ctx = previous.ctx; dpr = previous.dpr; W = previous.W; H = previous.H;
      seasonWeights = previous.seasonWeights; state.effect = previous.effect;
      leafPieces = previous.leafPieces;
    }
  };

  window.__butterflyFlightProbe = function () {
    const previous = { effect: state.effect, wind: state.wind, W, H, butterflies: butterflies.slice() };
    const scenarios = [
      { name: "right", a: 0, phase: 0, effect: "clear" },
      { name: "left", a: Math.PI, phase: 0, effect: "clear" },
      { name: "down", a: Math.PI / 2, phase: 0, effect: "clear" },
      { name: "up", a: -Math.PI / 2, phase: Math.PI, effect: "clear" },
      { name: "wind-reversal", a: Math.PI, phase: 0, effect: "wind" },
    ];
    const results = [];
    try {
      W = 600; H = 400;
      for (const scenario of scenarios) {
        state.effect = scenario.effect;
        state.wind = 0;
        const speed = 30;
        const initial = ButterflyFlight.velocity(scenario.a, speed, 1, 0, 0);
        const b = {
          x: 300, y: 220, a: scenario.a,
          heading: ButterflyFlight.headingFromVelocity(initial.vx, initial.vy),
          scale: 1, speed, phase: scenario.phase, flap: 10,
          kind: "white", altitude: 24,
        };
        butterflies.length = 0;
        butterflies.push(b);
        let prevX = b.x, prevY = b.y;
        // Keep the wander/lift phase fixed so the measured displacement is
        // determined solely by the course, wind and flap lift.
        for (let i = 0; i < 90; i++) {
          prevX = b.x; prevY = b.y;
          updateButterflies(1 / 60, 0);
        }
        const dx = b.x - prevX, dy = b.y - prevY;
        const length = Math.hypot(dx, dy);
        const nose = ButterflyFlight.noseVector(b.heading);
        const dot = length ? (nose.x * dx + nose.y * dy) / length : 0;
        const cross = length ? Math.abs(nose.x * dy - nose.y * dx) / length : 1;
        results.push({ name: scenario.name, dx, dy, heading: b.heading, dot, cross });
      }
      return results;
    } finally {
      butterflies.length = 0;
      previous.butterflies.forEach((item) => butterflies.push(item));
      W = previous.W; H = previous.H;
      state.effect = previous.effect; state.wind = previous.wind;
    }
  };

  window.__wildlifeProbe = function () {
    const previous = {
      seasonWeights, wildlife, effect: state.effect,
      temperature: state.temperature, latitude: state.latitude,
    };
    const winter = { spring: 0, summer: 0, autumn: 0, winter: 1 };
    const summer = { spring: 0, summer: 1, autumn: 0, winter: 0 };
    const measure = (name, weights, temperature, latitude, effect) => {
      seasonWeights = Object.assign({}, weights);
      state.temperature = temperature;
      state.latitude = latitude;
      state.effect = effect;
      applyWildlife();
      const counts = Object.assign({}, wildlife.counts);
      return {
        name, zone: wildlife.zone, counts,
        visibleButterflies: activeAnimals([1, 2, 3, 4, 5, 6], "butterflies").length,
        visibleDragonflies: activeAnimals([1, 2, 3], "dragonflies").length,
        visibleFrogs: activeAnimals([1, 2, 3, 4], "frogs").length,
        visibleTurtles: activeAnimals([1, 2, 3, 4, 5], "turtles").length,
        fish: wildlife.fish,
      };
    };
    try {
      return [
        measure("temperate-winter", winter, -4, 40, "clear"),
        measure("tropical-winter", winter, 29, 10, "clear"),
        measure("temperate-summer", summer, 27, 40, "clear"),
        measure("cold-snap", summer, 3, 40, "clear"),
      ];
    } finally {
      seasonWeights = previous.seasonWeights;
      wildlife = previous.wildlife;
      state.effect = previous.effect;
      state.temperature = previous.temperature;
      state.latitude = previous.latitude;
    }
  };
`;
const source = fs.readFileSync(path.join(web, "pond.js"), "utf8");
const marker = "  window.Pond = {";
if (!source.includes(marker)) throw new Error("Cannot instrument butterfly renderer");
fs.writeFileSync(path.join(temp, "pond.js"), source.replace(marker, hook + marker));
const scripts = ["seasons.js", "fish-species.js", "fish-art.js", "fish-motion.js", "performance-governor.js", "boss-activity.js",
  "boss-dance.js", "boss-dance-rig.js", "pond-performance.js", "boss-character.js", "butterfly-flight.js", "pond-wildlife.js"];
const html = "<!doctype html><meta charset=utf-8><base href=" + JSON.stringify(pathToFileURL(web + path.sep).href) + ">" +
  scripts.map((name) => `<script src=${JSON.stringify(name)}></script>`).join("") +
  `<script src=${JSON.stringify(pathToFileURL(path.join(temp, "pond.js")).href)}></script>`;
fs.writeFileSync(path.join(temp, "test.html"), html);

app.whenReady().then(async () => {
  let win;
  try {
    session.defaultSession.webRequest.onBeforeRequest((details, callback) => callback({ cancel: /^https?:/i.test(details.url) }));
    win = new BrowserWindow({ width: 620, height: 420, show: false, webPreferences: { backgroundThrottling: false } });
    await win.loadFile(path.join(temp, "test.html"));
    const result = await win.webContents.executeJavaScript(`window.__butterflyProbe()`);
    const flightResults = await win.webContents.executeJavaScript(`window.__butterflyFlightProbe()`);
    const wildlifeResults = await win.webContents.executeJavaScript(`window.__wildlifeProbe()`);
    const headingOk = flightResults.length === 5 && flightResults.every((item) =>
      item.dot >= Math.SQRT1_2 - 1e-6 && item.cross <= Math.SQRT1_2 + 1e-6);
    const byName = (name) => wildlifeResults.find((item) => item.name === name);
    const visibleMatch = (item) => item.visibleButterflies === item.counts.butterflies &&
      item.visibleDragonflies === item.counts.dragonflies &&
      item.visibleFrogs === item.counts.frogs &&
      item.visibleTurtles === item.counts.turtles;
    const wildlifeOk = wildlifeResults.length === 4 && wildlifeResults.every(visibleMatch) &&
      Object.values(byName("temperate-winter").counts).every((count) => count === 0) &&
      Object.values(byName("cold-snap").counts).every((count) => count === 0) &&
      byName("tropical-winter").counts.butterflies > 0 &&
      byName("tropical-winter").counts.frogs > 0 &&
      byName("temperate-summer").counts.butterflies === 6 &&
      byName("temperate-summer").counts.turtles === 5;
    const ok = result.bodyCount > 0 && result.shadowCount > 0 &&
      result.bodyBottom !== null && result.shadowTop !== null &&
      result.bodyBottom < result.shadowTop &&
      (result.shadowTop - result.bodyBottom) >= 6 &&
      result.bodyMaxAlpha >= 250 &&
      result.winterMaxAlpha >= 250 && // vivid even in winter snow, no fading
      headingOk && wildlifeOk; // heading follows motion; wildlife follows climate
    console.log(JSON.stringify({ ok, software: process.argv.includes("--software"), temp, ...result, flight: flightResults, wildlife: wildlifeResults }));
    if (win && !win.isDestroyed()) win.destroy();
    app.exit(ok ? 0 : 1);
  } catch (error) {
    console.error(String(error.stack || error));
    if (win && !win.isDestroyed()) win.destroy();
    app.exit(1);
  }
});
