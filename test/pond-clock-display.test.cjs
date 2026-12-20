const test = require("node:test");
const assert = require("node:assert/strict");
const clock = require("../web/pond-clock.js");

function displayStorage() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
    raw: () => data,
  };
}

// 2026-12-20 18:11:13 in Shanghai, a Sunday, lunar 丙午年冬月十二.
const SHANGHAI = "Asia/Shanghai";
const DATE = new Date("2026-12-20T10:11:13Z");

test("display defaults enable all three rows with the legacy formats", () => {
  const state = clock.readDisplay(displayStorage());
  assert.deepEqual(state, {
    dateEnabled: true, dateFormat: "cn-week",
    timeEnabled: true, timeFormat: "hms",
    lunarEnabled: true, lunarFormat: "lunar",
  });
  assert.deepEqual(state, clock.DEFAULT_DISPLAY);
  for (const list of [clock.DATE_FORMATS, clock.TIME_FORMATS, clock.LUNAR_FORMATS]) {
    assert.ok(list.length >= 4, "each row needs several common formats");
    assert.equal(new Set(list.map((item) => item.value)).size, list.length, "format values must be unique");
  }
  assert.ok(clock.DATE_FORMATS.some((f) => f.value === clock.DEFAULT_DISPLAY.dateFormat));
  assert.ok(clock.TIME_FORMATS.some((f) => f.value === clock.DEFAULT_DISPLAY.timeFormat));
  assert.ok(clock.LUNAR_FORMATS.some((f) => f.value === clock.DEFAULT_DISPLAY.lunarFormat));
});

test("readDisplay ignores malformed JSON, wrong types and unknown formats", () => {
  const store = displayStorage();
  store.setItem(clock.DISPLAY_KEY, "{not json");
  assert.deepEqual(clock.readDisplay(store), clock.DEFAULT_DISPLAY);
  store.setItem(clock.DISPLAY_KEY, JSON.stringify({
    dateEnabled: "yes", dateFormat: "iso",
    timeEnabled: false, timeFormat: "made-up",
    lunarEnabled: true, lunarFormat: "lunar-full",
  }));
  assert.deepEqual(clock.readDisplay(store), {
    dateEnabled: true, dateFormat: "iso",
    timeEnabled: false, timeFormat: "hms",
    lunarEnabled: true, lunarFormat: "lunar-full",
  });
  store.setItem(clock.DISPLAY_KEY, "[1,2,3]");
  assert.deepEqual(clock.readDisplay(store), clock.DEFAULT_DISPLAY);
});

test("writeDisplay merges patches and resetDisplay restores defaults", () => {
  const store = displayStorage();
  assert.equal(store.getItem(clock.DISPLAY_KEY), null);
  let saved = clock.writeDisplay({ lunarEnabled: false, dateFormat: "iso" }, store);
  assert.equal(saved.lunarEnabled, false);
  assert.equal(saved.dateFormat, "iso");
  assert.equal(saved.timeFormat, "hms");
  saved = clock.writeDisplay({ timeFormat: "cn-hm", lunarFormat: "nope", extra: 1 }, store);
  assert.equal(saved.lunarEnabled, false, "later patches must not reset earlier rows");
  assert.equal(saved.dateFormat, "iso");
  assert.equal(saved.timeFormat, "cn-hm");
  assert.equal(saved.lunarFormat, "lunar", "unknown formats are ignored");
  assert.equal(saved.extra, undefined, "unknown keys are ignored");
  assert.deepEqual(clock.readDisplay(store), saved);
  assert.deepEqual(clock.resetDisplay(store), clock.DEFAULT_DISPLAY);
  assert.equal(store.getItem(clock.DISPLAY_KEY), null);
});

test("displayKey changes with every row setting", () => {
  const base = clock.DEFAULT_DISPLAY;
  const keys = new Set([clock.displayKey(base)]);
  for (const patch of [
    { dateEnabled: false }, { dateFormat: "iso" },
    { timeEnabled: false }, { timeFormat: "hm" },
    { lunarEnabled: false }, { lunarFormat: "lunar-full" },
  ]) keys.add(clock.displayKey({ ...base, ...patch }));
  assert.equal(keys.size, 7);
});

test("date formats follow the selected city time zone", () => {
  const parts = clock.format(DATE, SHANGHAI);
  assert.equal(parts.weekday, "星期日");
  const expected = {
    "cn-week": "2026年12月20日 星期日",
    cn: "2026年12月20日",
    iso: "2026-12-20",
    slash: "2026/12/20",
    dot: "2026.12.20",
    "md-week": "12月20日 星期日",
    md: "12月20日",
  };
  for (const fmt of clock.DATE_FORMATS) assert.equal(clock.formatDate(parts, fmt.value), expected[fmt.value]);
  const newYork = clock.format(new Date("2026-12-09T02:03:04Z"), "America/New_York");
  assert.equal(clock.formatDate(newYork, "iso"), "2026-12-08");
  assert.equal(clock.formatDate({ date: "legacy" }, "iso"), "legacy", "missing parts fall back to the composed date");
});

test("time formats cover 24-hour, 12-hour and Chinese text", () => {
  const parts = clock.format(DATE, SHANGHAI);
  const expected = {
    hms: "18:11:13",
    hm: "18:11",
    "ampm-hms": "下午 06:11:13",
    "ampm-hm": "下午 06:11",
    "cn-hms": "18时11分13秒",
    "cn-hm": "18时11分",
  };
  for (const fmt of clock.TIME_FORMATS) assert.equal(clock.formatTime(parts, fmt.value), expected[fmt.value]);
  assert.equal(clock.formatTime(clock.format(new Date("2026-12-20T00:05:06Z"), SHANGHAI), "ampm-hm"), "上午 08:05");
  // Only digit/colon times can use the seven-segment renderer.
  for (const fmt of clock.TIME_FORMATS) {
    const text = clock.formatTime(parts, fmt.value);
    assert.equal(/^[0-9:]+$/.test(text), ["hms", "hm"].includes(fmt.value));
  }
});

test("lunar calendar resolves Chinese new year, leap month and zodiac", () => {
  const spring = clock.lunarParts(new Date("2026-02-17T02:00:00Z"), SHANGHAI);
  assert.equal(spring.monthName, "正月");
  assert.equal(spring.dayName, "初一");
  assert.equal(spring.ganzhi, "丙午");
  assert.equal(spring.zodiac, "马");
  assert.equal(spring.leap, false);
  const day = clock.lunarParts(DATE, SHANGHAI);
  assert.equal(day.monthName, "冬月");
  assert.equal(day.dayName, "十二");
  assert.equal(day.leap, false);
  const leap = clock.lunarParts(new Date("2025-08-01T02:00:00Z"), SHANGHAI);
  assert.equal(leap.leap, true);
  assert.equal(leap.monthName, "六月");
  assert.equal(leap.dayName, "初八");
  assert.equal(clock.zodiacOf("乙巳"), "蛇");
  assert.equal(clock.zodiacOf(""), "");
});

test("lunar day names cover all ten stems and the 20/30 boundaries", () => {
  assert.equal(clock.lunarDayName(1), "初一");
  assert.equal(clock.lunarDayName(9), "初九");
  assert.equal(clock.lunarDayName(10), "初十");
  assert.equal(clock.lunarDayName(11), "十一");
  assert.equal(clock.lunarDayName(19), "十九");
  assert.equal(clock.lunarDayName(20), "二十");
  assert.equal(clock.lunarDayName(21), "廿一");
  assert.equal(clock.lunarDayName(29), "廿九");
  assert.equal(clock.lunarDayName(30), "三十");
  assert.equal(clock.lunarDayName(0), "");
  assert.equal(clock.lunarDayName(31), "");
});

test("all lunar formats are selectable and produce distinct text", () => {
  const texts = clock.LUNAR_FORMATS.map((fmt) => clock.formatLunar(DATE, SHANGHAI, fmt.value));
  assert.deepEqual(texts, [
    "农历冬月十二", "冬月十二", "丙午年冬月十二", "马年 · 农历冬月十二", "丙午马年 冬月十二",
  ]);
  assert.equal(new Set(texts).size, texts.length);
  assert.equal(clock.formatLunar(new Date("2025-08-01T02:00:00Z"), SHANGHAI, "lunar"), "农历闰六月初八");
  assert.equal(clock.formatLunar(DATE, "Mars/Olympus", "lunar"), "", "an invalid zone must not throw");
});

test("formatDisplay returns three ready-to-paint rows and hides disabled ones", () => {
  const all = clock.formatDisplay(DATE, SHANGHAI, clock.DEFAULT_DISPLAY);
  assert.equal(all.date, "2026年12月20日 星期日");
  assert.equal(all.time, "18:11:13");
  assert.equal(all.lunar, "农历冬月十二");
  assert.deepEqual([all.dateEnabled, all.timeEnabled, all.lunarEnabled], [true, true, true]);
  const cfg = {
    dateEnabled: false, dateFormat: "iso",
    timeEnabled: true, timeFormat: "cn-hm",
    lunarEnabled: true, lunarFormat: "lunar-full",
  };
  const mixed = clock.formatDisplay(DATE, SHANGHAI, cfg);
  assert.equal(mixed.date, "");
  assert.equal(mixed.time, "18时11分");
  assert.equal(mixed.lunar, "丙午马年 冬月十二");
  const none = clock.formatDisplay(DATE, SHANGHAI, {
    dateEnabled: false, dateFormat: "cn-week",
    timeEnabled: false, timeFormat: "hms",
    lunarEnabled: false, lunarFormat: "lunar",
  });
  assert.deepEqual({ date: none.date, time: none.time, lunar: none.lunar }, { date: "", time: "", lunar: "" });
});

test("formatDisplay still falls back for an unknown time zone", () => {
  const result = clock.formatDisplay(DATE, "Mars/Olympus", clock.DEFAULT_DISPLAY);
  assert.ok(result.date.length > 0);
  assert.match(result.time, /^\d{2}:\d{2}:\d{2}$/);
  assert.ok(result.lunar.startsWith("农历"), "lunar falls back to the default zone");
});
