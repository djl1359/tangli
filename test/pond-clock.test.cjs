const test = require("node:test");
const assert = require("node:assert/strict");
const clock = require("../web/pond-clock.js");

function storageWith(value) {
  const data = new Map();
  if (value !== undefined) data.set(clock.HIDDEN_KEY, value);
  return { getItem: (key) => (data.has(key) ? data.get(key) : null), setItem: (key, v) => data.set(key, v) };
}

test("journal hidden state comes from the live instance when present", () => {
  const storage = storageWith("false");
  assert.equal(clock.isHidden({ pondJournal: { hidden: () => true } }, storage), true);
  assert.equal(clock.isHidden({ pondJournal: { hidden: () => false } }, storageWith("true")), false);
});

test("journal hidden state falls back to the persisted flag", () => {
  assert.equal(clock.isHidden({}, storageWith("true")), true);
  assert.equal(clock.isHidden({}, storageWith("false")), false);
  assert.equal(clock.isHidden({}, storageWith()), false);
  assert.equal(clock.isHidden({}, storageWith("malformed")), false);
});

test("underwater clock uses the selected city's time zone", () => {
  const date = new Date("2026-12-09T02:03:04Z");
  const shanghai = clock.format(date, "Asia/Shanghai");
  assert.equal(shanghai.time, "10:03:04");
  assert.match(shanghai.date, /2026年12月9日/);
  const newYork = clock.format(date, "America/New_York");
  assert.equal(newYork.time, "21:03:04");
  assert.match(newYork.date, /2026年12月8日/);
});

test("underwater clock keeps seconds and weekday in the local fallback", () => {
  const date = new Date(2026, 11, 9, 7, 8, 9);
  const fallback = clock.localFallback(date);
  assert.equal(fallback.time, "07:08:09");
  assert.equal(fallback.weekday, "星期三");
  assert.match(fallback.date, /2026年12月9日/);
});

test("an unknown time zone returns null so the caller can fall back", () => {
  assert.equal(clock.format(new Date(), "Mars/Olympus"), null);
});

function skinStorage() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, v) => data.set(key, v),
    removeItem: (key) => data.delete(key),
  };
}

test("underwater clock skin has transistor-green defaults", () => {
  const skin = clock.readSkin(skinStorage());
  assert.equal(skin.color, clock.DEFAULT_COLOR);
  assert.equal(skin.opacity, clock.DEFAULT_OPACITY);
  assert.equal(skin.size, clock.DEFAULT_SIZE);
  assert.equal(skin.font, clock.DEFAULT_FONT);
  assert.ok(clock.PRESETS.some((p) => p.value === clock.DEFAULT_COLOR));
  assert.ok(clock.FONTS.some((f) => f.value === clock.DEFAULT_FONT));
});

test("underwater clock skin persists colour and clamps opacity", () => {
  const store = skinStorage();
  const saved = clock.writeSkin("#ffb454", 40, store);
  assert.equal(saved.color, "#ffb454");
  assert.equal(saved.opacity, 40);
  assert.deepEqual(clock.readSkin(store), {
    color: "#ffb454", opacity: 40, size: clock.DEFAULT_SIZE, font: clock.DEFAULT_FONT,
  });
  assert.equal(clock.writeSkin("not-a-color", 999, store).color, "#ffb454");
  assert.equal(clock.writeSkin("#ffb454", -10, store).opacity, 0);
});

test("underwater clock skin ignores an unset opacity instead of reading zero", () => {
  const store = skinStorage();
  store.setItem(clock.COLOR_KEY, "#7fd8ff");
  assert.equal(clock.readSkin(store).opacity, clock.DEFAULT_OPACITY);
});

test("clock digit size and font persist with clamping", () => {
  const store = skinStorage();
  const saved = clock.writeStyle(150, "mono", store);
  assert.equal(saved.size, 150);
  assert.equal(saved.font, "mono");
  assert.deepEqual(clock.readSkin(store), {
    color: clock.DEFAULT_COLOR, opacity: clock.DEFAULT_OPACITY, size: 150, font: "mono",
  });
  assert.equal(clock.writeStyle(999, "unknown-font", store).size, clock.MAX_SIZE);
  assert.equal(clock.readSkin(store).font, "mono", "an unknown font must be ignored");
  assert.equal(clock.writeStyle(-10, "sans", store).size, clock.MIN_SIZE);
  assert.equal(clock.readSkin(store).font, "sans");
});

test("clock font helpers expose the selectable typefaces", () => {
  const store = skinStorage();
  store.setItem(clock.COLOR_KEY, "#7fd8ff");
  assert.equal(clock.readSkin(store).size, clock.DEFAULT_SIZE, "unset size must not read as zero");
  assert.equal(clock.readSkin(store).font, clock.DEFAULT_FONT);
  const kept = clock.writeStyle(undefined, "not-a-font", store);
  assert.equal(kept.size, clock.DEFAULT_SIZE);
  assert.equal(kept.font, clock.DEFAULT_FONT);
  assert.equal(clock.isSeg7("seg7"), true);
  assert.equal(clock.isSeg7("mono"), false);
  assert.match(clock.fontStack("mono"), /monospace/);
  assert.match(clock.fontStack("yahei"), /YaHei/);
});

test("all LCD faces from the sample sheet are selectable and drawn as glyphs", () => {
  const lcd = ["seg7", "lcd-bold", "lcd-outline", "lcd-thin", "lcd-wide", "lcd-dot-square", "lcd-dot-round"];
  for (const value of lcd) {
    assert.ok(clock.FONTS.some((f) => f.value === value), value + " must be selectable");
    assert.equal(clock.isGlyphFont(value), true, value + " must use glyph rendering");
  }
  assert.equal(clock.GLYPH_FONTS.length, lcd.length);
  for (const value of ["mono", "yahei", "simsun", "heiti", "sans"]) {
    assert.equal(clock.isGlyphFont(value), false, value + " must use the system font");
  }
  const store = skinStorage();
  const saved = clock.writeStyle(100, "lcd-dot-round", store);
  assert.equal(saved.font, "lcd-dot-round");
  assert.equal(clock.readSkin(store).font, "lcd-dot-round");
});

test("underwater clock skin reset restores defaults including size and font", () => {
  const store = skinStorage();
  clock.writeSkin("#ff7a7a", 20, store);
  clock.writeStyle(140, "yahei", store);
  clock.resetSkin(store);
  assert.deepEqual(clock.readSkin(store), {
    color: clock.DEFAULT_COLOR, opacity: clock.DEFAULT_OPACITY,
    size: clock.DEFAULT_SIZE, font: clock.DEFAULT_FONT,
  });
});
