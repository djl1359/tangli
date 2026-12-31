"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const P = require("../web/tip-palette.js");

const web = path.join(__dirname, "..", "web");

function fakeStorage(values) {
  const data = new Map(Object.entries(values || {}));
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
}
function channels(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  assert.ok(m, "expected hex colour: " + hex);
  return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
}
function luminance(hex) {
  const [r, g, b] = channels(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function fakeEl() {
  const vars = new Map();
  return { style: { setProperty: (k, v) => vars.set(k, String(v)) }, vars };
}

test("default clock skin produces a light tinted base and dark readable ink", () => {
  const p = P.palette(P.readClockSkin(fakeStorage()));
  assert.equal(p.color, "#7dffb2");
  assert.equal(p.opacity, 85);
  assert.equal(p.rgb, "125, 255, 178");
  assert.equal(p.strength, "0.850");
  assert.ok(luminance(p.base) > 225, "base must stay light: " + p.base);
  assert.ok(luminance(p.base2) > luminance(p.base), "gradient top must be lighter");
  assert.ok(luminance(p.ink) < 120, "ink must stay dark: " + p.ink);
  // 底色与字色都带有时钟色的色相倾向（绿通道占优）。
  const base = channels(p.base), ink = channels(p.ink);
  assert.ok(base[1] >= base[0] && base[1] >= base[2]);
  assert.ok(ink[1] > ink[0] && ink[1] > ink[2]);
});

test("base colour follows the configured clock colour", () => {
  const green = P.palette({ color: "#7dffb2", opacity: 85 });
  const blue = P.palette({ color: "#7fd8ff", opacity: 85 });
  const red = P.palette({ color: "#ff7a7a", opacity: 85 });
  assert.equal(green.rgb, "125, 255, 178");
  assert.equal(blue.rgb, "127, 216, 255");
  assert.equal(red.rgb, "255, 122, 122");
  const gb = channels(green.base), bb = channels(blue.base), rb = channels(red.base);
  assert.ok(bb[2] > gb[2], "ice-blue clock must cool the base");
  assert.ok(rb[0] > gb[0], "vermilion clock must warm the base");
  assert.notEqual(blue.ink, green.ink);
  assert.notEqual(red.ink, green.ink);
});

test("brightness controls tint strength, base lightness and accent alpha", () => {
  const dim = P.palette({ color: "#7dffb2", opacity: 0 });
  const mid = P.palette({ color: "#7dffb2", opacity: 50 });
  const bright = P.palette({ color: "#7dffb2", opacity: 100 });
  assert.equal(dim.strength, "0.000");
  assert.equal(bright.strength, "1.000");
  assert.ok(Number(dim.mix) < Number(mid.mix) && Number(mid.mix) < Number(bright.mix));
  assert.ok(Number(dim.soft) < Number(bright.soft));
  assert.ok(luminance(bright.base) > luminance(dim.base), "higher brightness lifts the base");
  assert.ok(luminance(bright.ink) >= luminance(dim.ink));
  // 亮度不改变时钟色本身，只改变染色强度。
  assert.equal(dim.rgb, bright.rgb);
});

test("invalid or out-of-range values fall back safely", () => {
  assert.equal(P.readClockSkin(fakeStorage({ [P.COLOR_KEY]: "not-a-colour", [P.OPACITY_KEY]: "abc" })).color, P.DEFAULT_COLOR);
  assert.equal(P.readClockSkin(fakeStorage({ [P.OPACITY_KEY]: "abc" })).opacity, P.DEFAULT_OPACITY);
  assert.equal(P.readClockSkin(fakeStorage({ [P.OPACITY_KEY]: "500" })).opacity, 100);
  assert.equal(P.readClockSkin(fakeStorage({ [P.OPACITY_KEY]: "-20" })).opacity, 0);
  assert.equal(P.readClockSkin(fakeStorage({ [P.COLOR_KEY]: "#abc" })).color, "#abc");
  const p = P.palette({ color: "nope", opacity: "nope" });
  assert.equal(p.rgb, "125, 255, 178");
  assert.equal(p.strength, "0.000");
  assert.ok(/^#[0-9a-f]{6}$/i.test(p.base));
});

test("readClockSkin prefers PondClock.readSkin when available", () => {
  const previous = global.window;
  global.window = { PondClock: { readSkin: () => ({ color: "#ffb454", opacity: 40 }) } };
  try {
    assert.deepEqual(P.readClockSkin(fakeStorage()), { color: "#ffb454", opacity: 40 });
  } finally {
    global.window = previous;
  }
  assert.deepEqual(P.readClockSkin(fakeStorage({ [P.COLOR_KEY]: "#ff7a7a", [P.OPACITY_KEY]: "20" })),
    { color: "#ff7a7a", opacity: 20 });
});

test("apply writes every --tip-* variable used by the stylesheet", () => {
  const el = fakeEl();
  const p = P.apply(el, fakeStorage({ [P.COLOR_KEY]: "#7fd8ff", [P.OPACITY_KEY]: "30" }));
  assert.equal(el.vars.size, P.VARS.length);
  for (const name of P.VARS) assert.equal(el.vars.get("--tip-" + name), P.valueOf(p, name));
  assert.equal(p.rgb, "127, 216, 255");
});

test("CSS fallback variables match the default JS palette", () => {
  const css = fs.readFileSync(path.join(web, "style.css"), "utf8");
  const p = P.palette(P.readClockSkin(fakeStorage()));
  for (const name of P.VARS) {
    const m = new RegExp("--tip-" + name + ":\\s*([^;]+);").exec(css);
    assert.ok(m, "missing CSS fallback --tip-" + name);
    assert.equal(m[1].trim(), P.valueOf(p, name), "CSS fallback drift on --tip-" + name);
  }
});

test("renderer and page wiring use the palette module", () => {
  const tip = fs.readFileSync(path.join(web, "solar-term-tip.js"), "utf8");
  const html = fs.readFileSync(path.join(web, "index.html"), "utf8");
  assert.match(tip, /TipPalette\?\.apply\(el\)/);
  assert.ok(html.indexOf('src="tip-palette.js"') > html.indexOf('src="pond-clock.js"'));
  assert.ok(html.indexOf('src="tip-palette.js"') < html.indexOf('src="solar-term-tip.js'));
});
