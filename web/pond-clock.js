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
      date: `${parts.year}年${Number(parts.month)}月${Number(parts.day)}日 ${parts.weekday || ""}`.trim(),
      time: `${parts.hour}:${parts.minute}:${parts.second}`,
      weekday: parts.weekday || "",
    };
  }

  function localFallback(date) {
    const d = date instanceof Date ? date : new Date();
    return {
      date: `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${WEEKDAYS[d.getDay()]}`,
      time: `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`,
      weekday: WEEKDAYS[d.getDay()],
    };
  }

  const api = {
    HIDDEN_KEY, DEFAULT_TZ, DEFAULT_COLOR, DEFAULT_OPACITY,
    SIZE_KEY, FONT_KEY, MIN_SIZE, MAX_SIZE, DEFAULT_SIZE, DEFAULT_FONT,
    PRESETS, FONTS, FONT_STACKS, GLYPH_FONTS,
    hiddenFromStorage, isHidden, format, localFallback,
    hexToRgb, fontStack, isSeg7, isGlyphFont, readSkin, writeSkin, writeStyle, resetSkin,
  };
  if (typeof window !== "undefined") window.PondClock = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
