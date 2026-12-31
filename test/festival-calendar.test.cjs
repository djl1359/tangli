"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const F = require("../web/festival-calendar.js");
const ST = require("../web/solar-term.js");

// 固定用 UTC 04:00（北京 12:00）采样，避免时区分界影响日历日。
const at = (day) => new Date(day + "T04:00:00Z");
const resolve = (day, options) => F.resolve(at(day), options);

test("festival table is complete, unique and well formed", () => {
  assert.equal(F.FESTIVALS.length, 17);
  assert.equal(new Set(F.KEYS).size, 17);
  assert.equal(F.FESTIVALS.filter((f) => f.optional).length, 3);
  for (const f of F.FESTIVALS) {
    assert.ok(f.key && f.name && f.color && f.greeting && f.particle, "missing field on " + f.key);
    assert.ok(Number.isFinite(f.days) && f.days >= 1, "bad days on " + f.key);
    assert.ok(Number.isFinite(f.priority), "bad priority on " + f.key);
    assert.ok(["lunar", "lunar-last", "term", "gregorian"].includes(f.kind), "bad kind on " + f.key);
  }
  assert.equal(F.FESTIVALS.find((f) => f.key === "zhongyuan").solemn, true);
});

test("themeFor exposes the tip sprite path used by the floating tooltip", () => {
  const theme = F.themeFor("spring");
  assert.equal(theme.sprite, "assets/festival-tip-spring.png");
  assert.equal(theme.pondSprite, undefined, "pond decoration assets must not be referenced");
  assert.equal(theme.color, "#C4382E");
  assert.equal(F.themeFor("not-a-festival"), null);
  const live = F.resolve("2026-02-17");
  assert.equal(live.sprite, "assets/festival-tip-spring.png");
  assert.equal(live.pondSprite, undefined);
});

test("localDayKey and shiftDayKey handle month and year boundaries", () => {
  assert.equal(F.localDayKey(at("2026-02-17"), "Asia/Shanghai"), "2026-02-17");
  assert.equal(F.shiftDayKey("2026-03-01", -1), "2026-02-28");
  assert.equal(F.shiftDayKey("2026-12-31", 1), "2027-01-01");
  assert.equal(F.shiftDayKey("2026-01-01", -1), "2025-12-31");
  assert.equal(F.shiftDayKey("bad", 1), null);
});

test("lunarNumeric reads ICU chinese calendar and marks leap months", () => {
  assert.deepEqual(F.lunarNumeric(at("2026-02-17"), "Asia/Shanghai"), { month: 1, day: 1, leap: false });
  assert.deepEqual(F.lunarNumeric(at("2025-07-25"), "Asia/Shanghai"), { month: 6, day: 1, leap: true });
});

test("spring festival window is eve + seven festival days", () => {
  assert.equal(resolve("2026-02-14"), null);
  assert.equal(resolve("2026-02-15").key, "chuxi");
  assert.equal(resolve("2026-02-16").key, "spring");
  assert.equal(resolve("2026-02-16").phase, "eve");
  assert.equal(resolve("2026-02-16").dayIndex, -1);
  assert.equal(resolve("2026-02-17").phase, "festival");
  assert.equal(resolve("2026-02-17").dayIndex, 0);
  assert.equal(resolve("2026-02-23").dayIndex, 6);
  assert.equal(resolve("2026-02-24"), null);
});

test("overlapping windows resolve by priority", () => {
  // 2026-02-16 is both 除夕 itself and 春节's eve; 春节 (100) wins.
  assert.equal(resolve("2026-02-16").key, "spring");
  assert.equal(resolve("2026-02-15").key, "chuxi");
  const q = resolve("2026-04-05");
  assert.equal(q.key, "qingming");
  assert.equal(q.priority, 85);
});

test("solar-term festivals use the computed term date", () => {
  assert.equal(resolve("2026-04-04").key, "qingming");
  assert.equal(resolve("2026-04-04").phase, "eve");
  assert.equal(resolve("2026-04-07").dayIndex, 2);
  assert.equal(resolve("2026-04-08"), null);
  assert.equal(resolve("2026-12-21").key, "dongzhi");
  assert.equal(resolve("2026-12-21").phase, "eve");
  assert.equal(resolve("2026-12-22").key, "dongzhi");
  assert.equal(resolve("2026-12-23"), null);
});

test("lunar festivals land on their traditional dates", () => {
  assert.equal(resolve("2026-06-19").key, "duanwu");
  assert.equal(resolve("2026-09-25").key, "midautumn");
  assert.equal(resolve("2026-03-04").key, "lantern");
});

test("optional gregorian festivals are off by default", () => {
  assert.equal(resolve("2026-10-01"), null);
  const on = resolve("2026-10-01", { includeOptional: true });
  assert.equal(on.key, "nationalday");
  assert.equal(on.phase, "festival");
  assert.equal(resolve("2026-01-01", { includeOptional: true }).key, "newyear");
});

test("solemn festival keeps its quiet theme", () => {
  const z = resolve("2026-08-27");
  assert.equal(z.key, "zhongyuan");
  assert.equal(z.solemn, true);
  assert.equal(F.themeFor("zhongyuan").solemn, true);
});

test("resolve rejects invalid dates and honours time zone", () => {
  assert.equal(F.resolve(new Date("invalid")), null);
  const utc = F.resolve(new Date("2026-02-16T20:00:00Z"), { tz: "UTC" });
  assert.equal(utc.dayKey, "2026-02-16");
});

test("24 solar terms have their own theme table", () => {
  assert.equal(F.TERMS.length, 24);
  assert.equal(new Set(F.TERM_KEYS).size, 24);
  assert.equal(F.ENTRIES.length, F.FESTIVALS.length + F.TERMS.length);
  assert.ok(F.TERM_KEYS.every((k) => !F.KEYS.includes(k)), "term keys must not clash with festival keys");
  assert.deepEqual(F.TERMS.map((t) => t.term), ST.NAMES, "term order must follow solar longitude index");
  for (const t of F.TERMS) {
    assert.equal(t.category, "term");
    assert.equal(t.days, 1);
    assert.equal(t.priority, 20);
    assert.ok(["春", "夏", "秋", "冬"].includes(t.season), "bad season on " + t.key);
    assert.ok(t.name && t.color && t.greeting, "missing theme field on " + t.key);
  }
  const theme = F.themeFor("term-lichun");
  assert.equal(theme.category, "term");
  assert.equal(theme.season, "春");
  assert.equal(theme.sprite, "assets/term-tip-lichun.png");
  assert.equal(F.themeFor("spring").category, "festival");
});

test("solar term windows are eve + term day, with lower priority than festivals", () => {
  const eve = resolve("2026-02-03");
  const day = resolve("2026-02-04");
  assert.equal(eve.key, "term-lichun");
  assert.equal(eve.phase, "eve");
  assert.equal(eve.category, "term");
  assert.equal(eve.sprite, "assets/term-tip-lichun.png");
  assert.equal(day.phase, "festival");
  assert.equal(day.totalDays, 1);
  assert.equal(resolve("2026-02-05"), null);
  // 清明节 (85) 与冬至 (65) 作为民俗节日，必须盖过同名节气主题 (20)。
  assert.equal(resolve("2026-04-05").key, "qingming");
  assert.equal(resolve("2026-04-05").category, "festival");
  assert.equal(resolve("2026-12-22").key, "dongzhi");
  assert.equal(resolve("2026-12-22").category, "festival");
});

test("includeTerms=false disables only the term themes", () => {
  assert.equal(resolve("2026-02-04", { includeTerms: false }), null);
  const spring = resolve("2026-02-17", { includeTerms: false });
  assert.equal(spring.key, "spring");
  assert.equal(spring.category, "festival");
});

test("term badge sprites exist for every solar term", () => {
  const web = path.resolve(__dirname, "..", "web");
  for (const t of F.TERMS) {
    const short = t.key.replace(/^term-/, "");
    const png = path.join(web, "assets", "term-tip-" + short + ".png");
    const webp = path.join(web, "assets", "term-tip-" + short + ".webp");
    assert.ok(fs.existsSync(png), "missing PNG source: " + png);
    assert.ok(fs.existsSync(webp), "missing WebP asset: " + webp);
    assert.equal(F.themeFor(t.key).sprite, "assets/term-tip-" + short + ".png");
  }
});

test("tip sprites exist for every festival; pond sprites are removed", () => {
  const web = path.resolve(__dirname, "..", "web");
  for (const key of F.KEYS) {
    const png = path.join(web, "assets", "festival-tip-" + key + ".png");
    const webp = path.join(web, "assets", "festival-tip-" + key + ".webp");
    assert.ok(fs.existsSync(png), "missing PNG source: " + png);
    assert.ok(fs.existsSync(webp), "missing WebP asset: " + webp);
    assert.equal(fs.existsSync(path.join(web, "assets", "festival-pond-" + key + ".png")), false);
    assert.equal(fs.existsSync(path.join(web, "assets", "festival-pond-" + key + ".webp")), false);
  }
});
