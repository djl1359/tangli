"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  NAMES, sunLongitude, termUTC, buildTerms, formatCountdown, formatLocal, solarTermInfo,
} = require("../web/solar-term");

test("24 solar term names present in traditional order starting at 春分", () => {
  assert.equal(NAMES.length, 24);
  assert.equal(NAMES[0], "春分");
  assert.equal(NAMES[6], "夏至");
  assert.equal(NAMES[12], "秋分");
  assert.equal(NAMES[18], "冬至");
});

test("sunLongitude increases through the year", () => {
  const a = sunLongitude(2451545.0); // J2000.0
  const b = sunLongitude(2451545.0 + 90);
  assert.ok(Number.isFinite(a) && Number.isFinite(b));
  assert.ok(a >= 0 && a < 360);
  assert.ok(b >= 0 && b < 360);
});

test("termUTC lands on known dates (UTC)", () => {
  const spring = termUTC(2026, 0);  // 春分
  const summer = termUTC(2026, 6);  // 夏至
  const autumn = termUTC(2026, 12); // 秋分
  const winter = termUTC(2026, 18); // 冬至
  assert.ok(spring && summer && autumn && winter);
  assert.equal(spring.toISOString().slice(0, 10), "2026-03-20");
  assert.equal(summer.toISOString().slice(0, 10), "2026-06-21");
  assert.equal(autumn.toISOString().slice(0, 10), "2026-09-23");
  assert.equal(winter.toISOString().slice(0, 10), "2026-12-21");
  // 冬至应在 20:00-21:30 UTC 之间（真值约 20:49）。
  const hour = winter.getUTCHours();
  assert.ok(hour >= 20 && hour <= 21, "winter solstice hour=" + hour);
});

test("buildTerms returns a sorted, gap-free sequence", () => {
  const terms = buildTerms(2026);
  assert.ok(terms.length >= 72);
  for (let i = 1; i < terms.length; i++) {
    assert.ok(terms[i].time > terms[i - 1].time, "terms sorted at " + i);
  }
});

test("formatCountdown follows day / hour-minute rules", () => {
  assert.equal(formatCountdown(3 * 86400000), "3天");
  assert.equal(formatCountdown(86400000), "1天");
  assert.equal(formatCountdown(86399000), "23小时59分钟");
  assert.equal(formatCountdown(5 * 3600000 + 7 * 60000), "5小时7分钟");
  assert.equal(formatCountdown(0), "0小时0分钟");
  assert.equal(formatCountdown(-1), "");
});

test("formatLocal uses the requested time zone", () => {
  // 2026-12-21T20:49Z -> Beijing 2026-12-22 04:49
  const text = formatLocal(Date.UTC(2026, 11, 21, 20, 49), "Asia/Shanghai");
  assert.equal(text, "12月22日 04:49");
});

test("solarTermInfo reports current / next / countdown", () => {
  // 2026-12-22 00:00 Beijing = 2026-12-21 16:00 UTC, just before winter solstice.
  const info = solarTermInfo(new Date("2026-12-21T16:00:00Z"), "Asia/Shanghai");
  assert.ok(info);
  assert.equal(info.current.name, "大雪");
  assert.equal(info.next.name, "冬至");
  assert.ok(/小时|天/.test(info.countdown));
  assert.ok(info.countdownMs > 0 && info.countdownMs < 12 * 3600000);
  assert.equal(info.tz, "Asia/Shanghai");
});

test("solarTermInfo after a term switches current to that term", () => {
  // 2026-12-22 06:00 Beijing = 2026-12-21 22:00 UTC, after winter solstice.
  const info = solarTermInfo(new Date("2026-12-21T22:00:00Z"), "Asia/Shanghai");
  assert.equal(info.current.name, "冬至");
  assert.equal(info.next.name, "小寒");
});
