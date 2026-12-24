(() => {
  "use strict";

  // 24 节气计算（纯函数，浏览器与 Node 共用）。
  // 采用 Jean Meeus 低精度太阳视黄经算法求太阳黄经过 15° 倍数的时刻，
  // 误差约几分钟，足以显示到分钟。24 个索引按黄经升序：0=春分(0°)、1=清明(15°)、
  // ...、12=秋分(180°)、...、23=大寒(345°)。节气时刻以 UTC 计算，再按给定时区显示。

  // 每个节气附近的公历日期种子（月, 日），用于限定二分查找窗口。
  const SEEDS = [
    [3, 20], [4, 5], [4, 20], [5, 5], [5, 21], [6, 6],
    [6, 21], [7, 7], [7, 23], [8, 7], [8, 23], [9, 7],
    [9, 23], [10, 8], [10, 23], [11, 7], [11, 22], [12, 7],
    [12, 22], [1, 6], [1, 20], [2, 4], [2, 19], [3, 6],
  ];
  // 索引 0=春分 对应的传统名称；索引即黄经/15°。
  const NAMES = [
    "春分", "清明", "谷雨", "立夏", "小满", "芒种",
    "夏至", "小暑", "大暑", "立秋", "处暑", "白露",
    "秋分", "寒露", "霜降", "立冬", "小雪", "大雪",
    "冬至", "小寒", "大寒", "立春", "雨水", "惊蛰",
  ];

  function sunLongitude(jd) {
    const T = (jd - 2451545.0) / 36525;
    const L0 = 280.46646 + 36000.76983 * T + 0.0003032 * T * T;
    const M = 357.52911 + 35999.05029 * T - 0.0001537 * T * T;
    const Mr = M * Math.PI / 180;
    const C = (1.914602 - 0.004817 * T - 0.000014 * T * T) * Math.sin(Mr)
      + (0.019993 - 0.000101 * T) * Math.sin(2 * Mr)
      + 0.000289 * Math.sin(3 * Mr);
    const omega = (125.04 - 1934.136 * T) * Math.PI / 180;
    const lambda = L0 + C - 0.00569 - 0.00478 * Math.sin(omega);
    return ((lambda % 360) + 360) % 360;
  }
  function jdToDate(jd) { return new Date((jd - 2440587.5) * 86400000); }
  function dateToJd(date) { return date.getTime() / 86400000 + 2440587.5; }
  function wrapDiff(value, target) {
    let v = value - target;
    while (v < -180) v += 360;
    while (v > 180) v -= 360;
    return v;
  }

  // 求某年某节气（索引）的 UTC 时刻。返回 Date 或 null。
  function termUTC(year, index) {
    const seed = SEEDS[index];
    if (!seed) return null;
    const target = index * 15;
    let jd = dateToJd(new Date(Date.UTC(year, seed[0] - 1, seed[1] - 6)));
    const end = jd + 20;
    let prev = sunLongitude(jd);
    while (jd < end) {
      const next = sunLongitude(jd + 0.25);
      if (wrapDiff(prev, target) <= 0 && wrapDiff(next, target) > 0) {
        let lo = jd, hi = jd + 0.25;
        for (let i = 0; i < 50; i++) {
          const mid = (lo + hi) / 2;
          if (wrapDiff(sunLongitude(mid), target) <= 0) lo = mid; else hi = mid;
        }
        return jdToDate((lo + hi) / 2);
      }
      prev = next;
      jd += 0.25;
    }
    return null;
  }

  // 生成按时间排序的节气表（东方年份跨年，取 year-1、year、year+1 三年覆盖）。
  function buildTerms(year) {
    const list = [];
    for (const y of [year - 1, year, year + 1]) {
      for (let i = 0; i < 24; i++) {
        const d = termUTC(y, i);
        if (d) list.push({ index: i, name: NAMES[i], time: d.getTime() });
      }
    }
    list.sort((a, b) => a.time - b.time);
    return list;
  }

  // 倒计时文案：≥1 天用「N天」，不足 1 天用「N小时M分钟」。
  function formatCountdown(ms) {
    if (!Number.isFinite(ms) || ms < 0) return "";
    const totalMinutes = Math.floor(ms / 60000);
    const days = Math.floor(totalMinutes / 1440);
    if (days >= 1) return days + "天";
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    return hours + "小时" + minutes + "分钟";
  }

  // 在给定时区把毫秒时间戳格式化为「M月D日 HH:MM」。
  function formatLocal(ms, tz) {
    try {
      const parts = {};
      new Intl.DateTimeFormat("zh-CN", {
        timeZone: tz || "Asia/Shanghai", month: "numeric", day: "numeric",
        hour: "2-digit", minute: "2-digit", hourCycle: "h23",
      }).formatToParts(new Date(ms)).forEach((p) => { parts[p.type] = p.value; });
      return Number(parts.month) + "月" + Number(parts.day) + "日 " + parts.hour + ":" + parts.minute;
    } catch (_) {
      const d = new Date(ms);
      return (d.getMonth() + 1) + "月" + d.getDate() + "日 " +
        String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
    }
  }

  // 主入口：返回当前节气、下一节气及倒计时。
  function solarTermInfo(date, tz) {
    const target = date instanceof Date ? date : new Date();
    const year = target.getUTCFullYear();
    const terms = buildTerms(year);
    if (!terms.length) return null;
    const now = target.getTime();
    let idx = -1;
    for (let i = 0; i < terms.length - 1; i++) {
      if (now >= terms[i].time && now < terms[i + 1].time) { idx = i; break; }
    }
    if (idx < 0) idx = now < terms[0].time ? 0 : terms.length - 1;
    const current = terms[idx];
    const next = terms[idx + 1];
    const remaining = next ? next.time - now : 0;
    return {
      current: { name: current.name, time: current.time, local: formatLocal(current.time, tz) },
      next: next ? { name: next.name, time: next.time, local: formatLocal(next.time, tz) } : null,
      countdown: formatCountdown(remaining),
      countdownMs: remaining,
      tz: tz || "Asia/Shanghai",
    };
  }

  const api = { SEEDS, NAMES, sunLongitude, jdToDate, dateToJd, termUTC, buildTerms, formatCountdown, formatLocal, solarTermInfo };
  if (typeof window !== "undefined") window.SolarTerm = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
