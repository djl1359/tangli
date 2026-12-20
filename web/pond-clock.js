(() => {
  "use strict";

  // Underwater clock shown at the center of the pond while the pond journal
  // is hidden. Pure helpers live here so they can be unit-tested without the
  // canvas; Pond decides when and where to paint them.

  const HIDDEN_KEY = "bitan.journal.hidden";
  const DEFAULT_TZ = "Asia/Shanghai";
  const WEEKDAYS = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];

  // Appearance settings for the underwater LED-style clock. Stored in
  // localStorage so the chosen colour/opacity survive restarts and stay in
  // sync across the main window and any editor window.
  const COLOR_KEY = "bitan.clock.color";
  const OPACITY_KEY = "bitan.clock.opacity";
  const SIZE_KEY = "bitan.clock.size";
  const FONT_KEY = "bitan.clock.font";
  const DEFAULT_COLOR = "#7dffb2"; // transistor / LED green
  const DEFAULT_OPACITY = 85; // percent
  const MIN_SIZE = 60; // percent of the base digit size
  const MAX_SIZE = 180;
  const DEFAULT_SIZE = 100;
  const DEFAULT_FONT = "seg7"; // seven-segment LED; also the legacy default
  // Selectable time typefaces. "seg7" uses the hand-drawn LED renderer; the
  // rest map to CSS font stacks used by pond.js for a plain text time.
  const FONTS = [
    { name: "七段数码管", value: "seg7" },
    { name: "粗体斜角 LCD", value: "lcd-bold" },
    { name: "空心线框", value: "lcd-outline" },
    { name: "细线七段", value: "lcd-thin" },
    { name: "倾斜宽段", value: "lcd-wide" },
    { name: "方点阵", value: "lcd-dot-square" },
    { name: "圆点阵", value: "lcd-dot-round" },
    { name: "等宽数字", value: "mono" },
    { name: "微软雅黑", value: "yahei" },
    { name: "宋体", value: "simsun" },
    { name: "黑体", value: "heiti" },
    { name: "无衬线", value: "sans" },
  ];
  // Faces drawn segment-by-segment (rather than with a system font).
  const GLYPH_FONTS = ["seg7", "lcd-bold", "lcd-outline", "lcd-thin", "lcd-wide", "lcd-dot-square", "lcd-dot-round"];
  const FONT_STACKS = {
    mono: "'Consolas', 'Courier New', monospace",
    yahei: "'Microsoft YaHei', 'PingFang SC', sans-serif",
    simsun: "'SimSun', 'Songti SC', serif",
    heiti: "'SimHei', 'Heiti SC', sans-serif",
    sans: "Arial, sans-serif",
  };
  function fontStack(font) { return FONT_STACKS[font] || FONT_STACKS.mono; }
  function isSeg7(font) { return !font || font === "seg7"; }
  function isGlyphFont(font) { return GLYPH_FONTS.indexOf(font || DEFAULT_FONT) !== -1; }
  const PRESETS = [
    { name: "晶体管绿", value: "#7dffb2" },
    { name: "琥珀橙", value: "#ffb454" },
    { name: "冰蓝", value: "#7fd8ff" },
    { name: "朱红", value: "#ff7a7a" },
    { name: "雪白", value: "#f4f8ff" },
    { name: "墨绿", value: "#5fe0a8" },
  ];

  // ---- Content settings: date / time / lunar rows -------------------------
  // Stored as one JSON object so the three rows can be switched and formatted
  // independently without touching the existing skin keys.
  const DISPLAY_KEY = "bitan.clock.display";
  const DATE_FORMATS = [
    { name: "2026年12月20日 星期日", value: "cn-week" },
    { name: "2026年12月20日", value: "cn" },
    { name: "2026-12-20", value: "iso" },
    { name: "2026/12/20", value: "slash" },
    { name: "2026.12.20", value: "dot" },
    { name: "12月20日 星期日", value: "md-week" },
    { name: "12月20日", value: "md" },
  ];
  const TIME_FORMATS = [
    { name: "18:11:13（含秒）", value: "hms" },
    { name: "18:11（不含秒）", value: "hm" },
    { name: "下午 06:11:13", value: "ampm-hms" },
    { name: "下午 06:11", value: "ampm-hm" },
    { name: "18时11分13秒", value: "cn-hms" },
    { name: "18时11分", value: "cn-hm" },
  ];
  const LUNAR_FORMATS = [
    { name: "农历冬月十二", value: "lunar" },
    { name: "冬月十二（简）", value: "lunar-short" },
    { name: "丙午年冬月十二", value: "lunar-ganzhi" },
    { name: "马年 · 农历冬月十二", value: "lunar-zodiac" },
    { name: "丙午马年 冬月十二", value: "lunar-full" },
  ];
  const DEFAULT_DISPLAY = {
    dateEnabled: true, dateFormat: "cn-week",
    timeEnabled: true, timeFormat: "hms",
    lunarEnabled: true, lunarFormat: "lunar",
  };
  // Traditional month names and the twelve earthly branches / zodiac animals.
  const LUNAR_MONTH_ALIAS = { "一月": "正月", "十一月": "冬月", "十二月": "腊月" };
  const LUNAR_DAY_DIGITS = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];
  const ZODIAC_BRANCH = {
    "子": "鼠", "丑": "牛", "寅": "虎", "卯": "兔", "辰": "龙", "巳": "蛇",
    "午": "马", "未": "羊", "申": "猴", "酉": "鸡", "戌": "狗", "亥": "猪",
  };
  function lunarDayName(day) {
    const d = Number(day);
    if (!Number.isInteger(d) || d < 1 || d > 30) return "";
    if (d === 10) return "初十";
    if (d === 20) return "二十";
    if (d === 30) return "三十";
    return (d < 10 ? "初" : d < 20 ? "十" : "廿") + LUNAR_DAY_DIGITS[d % 10];
  }
  function zodiacOf(ganzhi) { return ZODIAC_BRANCH[String(ganzhi || "").slice(-1)] || ""; }

  function hexToRgb(value) {
    const match = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(String(value || "").trim());
    if (!match) return null;
    let hex = match[1];
    if (hex.length === 3) hex = hex.split("").map((ch) => ch + ch).join("");
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16),
    };
  }

  function clampSize(size) {
    const numeric = Number(size);
    if (!Number.isFinite(numeric)) return DEFAULT_SIZE;
    return Math.round(Math.min(MAX_SIZE, Math.max(MIN_SIZE, numeric)));
  }

  function readSkin(storage) {
    const store = storage || globalThis.localStorage;
    let color = DEFAULT_COLOR;
    let opacity = DEFAULT_OPACITY;
    let size = DEFAULT_SIZE;
    let font = DEFAULT_FONT;
    try {
      const stored = store?.getItem(COLOR_KEY);
      if (stored && hexToRgb(stored)) color = stored;
    } catch (_) { /* storage may be unavailable */ }
    try {
      const raw = store?.getItem(OPACITY_KEY);
      const stored = Number(raw);
      if (raw !== null && raw !== undefined && raw !== "" &&
          Number.isFinite(stored) && stored >= 0 && stored <= 100) opacity = stored;
    } catch (_) { /* storage may be unavailable */ }
    try {
      const raw = store?.getItem(SIZE_KEY);
      const stored = Number(raw);
      if (raw !== null && raw !== undefined && raw !== "" &&
          Number.isFinite(stored) && stored >= MIN_SIZE && stored <= MAX_SIZE) size = Math.round(stored);
    } catch (_) { /* storage may be unavailable */ }
    try {
      const stored = store?.getItem(FONT_KEY);
      if (stored && FONTS.some((f) => f.value === stored)) font = stored;
    } catch (_) { /* storage may be unavailable */ }
    return { color, opacity, size, font };
  }

  // Persist the digit length (size) and time typeface without touching the
  // colour/opacity keys, so each control can be changed independently.
  function writeStyle(size, font, storage) {
    const store = storage || globalThis.localStorage;
    const current = readSkin(store);
    const nextSize = size === undefined || size === null ? current.size : clampSize(size);
    const nextFont = font && FONTS.some((f) => f.value === font) ? font : current.font;
    try {
      store?.setItem(SIZE_KEY, String(nextSize));
      store?.setItem(FONT_KEY, nextFont);
      return { ...current, size: nextSize, font: nextFont };
    } catch (_) {
      return current;
    }
  }

  function writeSkin(color, opacity, storage) {
    const store = storage || globalThis.localStorage;
    const current = readSkin(store);
    const nextColor = color && hexToRgb(color) ? color : current.color;
    const numeric = Number(opacity);
    const nextOpacity = opacity !== undefined && opacity !== null && Number.isFinite(numeric)
      ? Math.min(100, Math.max(0, Math.round(numeric)))
      : current.opacity;
    try {
      store?.setItem(COLOR_KEY, nextColor);
      store?.setItem(OPACITY_KEY, String(nextOpacity));
      return { color: nextColor, opacity: nextOpacity };
    } catch (_) {
      return current;
    }
  }

  function resetSkin(storage) {
    const store = storage || globalThis.localStorage;
    try {
      store?.removeItem(COLOR_KEY);
      store?.removeItem(OPACITY_KEY);
      store?.removeItem(SIZE_KEY);
      store?.removeItem(FONT_KEY);
    } catch (_) { /* storage may be unavailable */ }
    return readSkin(store);
  }

  function validFormat(list, value, fallback) {
    return list.some((item) => item.value === value) ? value : fallback;
  }

  function readDisplay(storage) {
    const store = storage || globalThis.localStorage;
    let saved = null;
    try {
      const raw = store?.getItem(DISPLAY_KEY);
      if (raw) saved = JSON.parse(raw);
    } catch (_) { /* malformed or unavailable storage falls back to defaults */ }
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) saved = {};
    const flag = (value, fallback) => typeof value === "boolean" ? value : fallback;
    return {
      dateEnabled: flag(saved.dateEnabled, DEFAULT_DISPLAY.dateEnabled),
      dateFormat: validFormat(DATE_FORMATS, saved.dateFormat, DEFAULT_DISPLAY.dateFormat),
      timeEnabled: flag(saved.timeEnabled, DEFAULT_DISPLAY.timeEnabled),
      timeFormat: validFormat(TIME_FORMATS, saved.timeFormat, DEFAULT_DISPLAY.timeFormat),
      lunarEnabled: flag(saved.lunarEnabled, DEFAULT_DISPLAY.lunarEnabled),
      lunarFormat: validFormat(LUNAR_FORMATS, saved.lunarFormat, DEFAULT_DISPLAY.lunarFormat),
    };
  }

  // Merge a partial patch into the stored display settings; unknown keys and
  // unknown format values are ignored so a stale UI can never corrupt them.
  function writeDisplay(patch, storage) {
    const store = storage || globalThis.localStorage;
    const current = readDisplay(store);
    const change = patch && typeof patch === "object" ? patch : {};
    const next = {
      dateEnabled: typeof change.dateEnabled === "boolean" ? change.dateEnabled : current.dateEnabled,
      dateFormat: validFormat(DATE_FORMATS, change.dateFormat, current.dateFormat),
      timeEnabled: typeof change.timeEnabled === "boolean" ? change.timeEnabled : current.timeEnabled,
      timeFormat: validFormat(TIME_FORMATS, change.timeFormat, current.timeFormat),
      lunarEnabled: typeof change.lunarEnabled === "boolean" ? change.lunarEnabled : current.lunarEnabled,
      lunarFormat: validFormat(LUNAR_FORMATS, change.lunarFormat, current.lunarFormat),
    };
    try { store?.setItem(DISPLAY_KEY, JSON.stringify(next)); } catch (_) { /* ignore */ }
    return readDisplay(store);
  }

  function resetDisplay(storage) {
    const store = storage || globalThis.localStorage;
    try { store?.removeItem(DISPLAY_KEY); } catch (_) { /* ignore */ }
    return readDisplay(store);
  }

  // Cache key used by the canvas renderer to refresh immediately on a change.
  function displayKey(display) {
    const d = display || DEFAULT_DISPLAY;
    return [d.dateEnabled, d.dateFormat, d.timeEnabled, d.timeFormat, d.lunarEnabled, d.lunarFormat].join("|");
  }

  function hiddenFromStorage(storage) {
    try {
      return JSON.parse(storage?.getItem(HIDDEN_KEY)) === true;
    } catch (_) {
      return false;
    }
  }

  function isHidden(win, storage) {
    // The live journal instance is authoritative; fall back to the persisted
    // flag when the journal script is not loaded yet (or in a bare window).
    try {
      const live = win?.pondJournal?.hidden?.();
      if (typeof live === "boolean") return live;
    } catch (_) { /* ignore */ }
    return hiddenFromStorage(storage || globalThis.localStorage);
  }

  const pad = (value) => String(value).padStart(2, "0");

  function format(date, tz) {
    const target = date instanceof Date ? date : new Date();
    const zone = tz || DEFAULT_TZ;
    let parts = {};
    try {
      new Intl.DateTimeFormat("zh-CN", {
        timeZone: zone,
        year: "numeric", month: "2-digit", day: "2-digit",
        weekday: "long", hour: "2-digit", minute: "2-digit", second: "2-digit",
        hourCycle: "h23",
      }).formatToParts(target).forEach((part) => { parts[part.type] = part.value; });
    } catch (_) {
      return null;
    }
    if (!parts.hour || !parts.minute || !parts.second) return null;
    return {
      year: parts.year || "", month: parts.month || "", day: parts.day || "",
      hour: parts.hour || "", minute: parts.minute || "", second: parts.second || "",
      weekday: parts.weekday || "",
      date: `${parts.year}年${Number(parts.month)}月${Number(parts.day)}日 ${parts.weekday || ""}`.trim(),
      time: `${parts.hour}:${parts.minute}:${parts.second}`,
    };
  }

  function localFallback(date) {
    const d = date instanceof Date ? date : new Date();
    return {
      year: String(d.getFullYear()), month: pad(d.getMonth() + 1), day: pad(d.getDate()),
      hour: pad(d.getHours()), minute: pad(d.getMinutes()), second: pad(d.getSeconds()),
      weekday: WEEKDAYS[d.getDay()],
      date: `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${WEEKDAYS[d.getDay()]}`,
      time: `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`,
    };
  }

  function formatDate(parts, fmt) {
    const p = parts || {};
    if (!p.year || !p.month || !p.day) return p.date || "";
    const y = p.year, m = Number(p.month), d = Number(p.day), w = p.weekday || "";
    const mm = pad(m), dd = pad(d);
    switch (fmt) {
      case "cn": return `${y}年${m}月${d}日`;
      case "iso": return `${y}-${mm}-${dd}`;
      case "slash": return `${y}/${mm}/${dd}`;
      case "dot": return `${y}.${mm}.${dd}`;
      case "md-week": return `${m}月${d}日${w ? " " + w : ""}`;
      case "md": return `${m}月${d}日`;
      case "cn-week":
      default: return `${y}年${m}月${d}日${w ? " " + w : ""}`;
    }
  }

  function formatTime(parts, fmt) {
    const p = parts || {};
    if (p.hour === undefined || p.minute === undefined || p.second === undefined) return p.time || "";
    const h = Number(p.hour), m = Number(p.minute), s = Number(p.second);
    if (![h, m, s].every(Number.isFinite)) return p.time || "";
    const hh = pad(h), mm = pad(m), ss = pad(s);
    const ampm = h < 12 ? "上午" : "下午";
    const h12 = pad(h % 12 === 0 ? 12 : h % 12);
    switch (fmt) {
      case "hm": return `${hh}:${mm}`;
      case "ampm-hms": return `${ampm} ${h12}:${mm}:${ss}`;
      case "ampm-hm": return `${ampm} ${h12}:${mm}`;
      case "cn-hms": return `${h}时${m}分${s}秒`;
      case "cn-hm": return `${h}时${m}分`;
      case "hms":
      default: return `${hh}:${mm}:${ss}`;
    }
  }

  // Chinese lunar calendar via ICU's built-in `chinese` calendar. This avoids
  // shipping a year table and stays correct (including leap months) for every
  // date the runtime supports; `zh-CN` supplies the month names and ganzhi.
  function lunarParts(date, tz) {
    const target = date instanceof Date ? date : new Date();
    try {
      const parts = {};
      new Intl.DateTimeFormat("zh-CN-u-ca-chinese", {
        timeZone: tz || DEFAULT_TZ, year: "numeric", month: "long", day: "numeric",
      }).formatToParts(target).forEach((part) => { parts[part.type] = part.value; });
      const rawMonth = parts.month || "";
      const month = rawMonth.replace(/^闰/, "");
      const day = Number(parts.day);
      if (!month || !Number.isInteger(day) || day < 1 || day > 30) return null;
      const ganzhi = parts.yearName || "";
      return {
        month, leap: rawMonth.startsWith("闰"), day,
        monthName: LUNAR_MONTH_ALIAS[month] || month,
        dayName: lunarDayName(day), ganzhi,
        zodiac: zodiacOf(ganzhi), relatedYear: parts.relatedYear || "",
      };
    } catch (_) {
      return null;
    }
  }

  function formatLunar(date, tz, fmt) {
    const p = lunarParts(date, tz);
    if (!p) return "";
    const md = (p.leap ? "闰" : "") + p.monthName + p.dayName;
    switch (fmt) {
      case "lunar-short": return md;
      case "lunar-ganzhi": return (p.ganzhi || p.relatedYear) + "年" + md;
      case "lunar-zodiac": return (p.zodiac ? p.zodiac + "年 · " : "") + "农历" + md;
      case "lunar-full": return p.ganzhi ? p.ganzhi + (p.zodiac || "") + "年 " + md : md;
      case "lunar":
      default: return "农历" + md;
    }
  }

  // Produce the three ready-to-paint rows. Disabled rows are empty strings so
  // the renderer can simply skip them.
  function formatDisplay(date, tz, display) {
    const target = date instanceof Date ? date : new Date();
    const cfg = display || DEFAULT_DISPLAY;
    const parts = format(target, tz) || localFallback(target);
    return {
      date: cfg.dateEnabled ? formatDate(parts, cfg.dateFormat) : "",
      time: cfg.timeEnabled ? formatTime(parts, cfg.timeFormat) : "",
      lunar: cfg.lunarEnabled
        ? (formatLunar(target, tz, cfg.lunarFormat) || formatLunar(target, undefined, cfg.lunarFormat))
        : "",
      weekday: parts.weekday || "",
      dateEnabled: cfg.dateEnabled !== false,
      timeEnabled: cfg.timeEnabled !== false,
      lunarEnabled: cfg.lunarEnabled === true,
    };
  }

  const api = {
    HIDDEN_KEY, DEFAULT_TZ, DEFAULT_COLOR, DEFAULT_OPACITY,
    SIZE_KEY, FONT_KEY, MIN_SIZE, MAX_SIZE, DEFAULT_SIZE, DEFAULT_FONT,
    PRESETS, FONTS, FONT_STACKS, GLYPH_FONTS,
    DISPLAY_KEY, DATE_FORMATS, TIME_FORMATS, LUNAR_FORMATS, DEFAULT_DISPLAY,
    LUNAR_MONTH_ALIAS, ZODIAC_BRANCH,
    hiddenFromStorage, isHidden, format, localFallback,
    hexToRgb, fontStack, isSeg7, isGlyphFont, readSkin, writeSkin, writeStyle, resetSkin,
    readDisplay, writeDisplay, resetDisplay, displayKey,
    lunarDayName, zodiacOf, lunarParts, formatDate, formatTime, formatLunar, formatDisplay,
  };
  if (typeof window !== "undefined") window.PondClock = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
