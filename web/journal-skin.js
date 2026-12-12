(() => {
  "use strict";

  // Skin settings for the "池畔小记" (pond journal) panel.
  // Kept dependency-free and exposed both on `window` (browser) and via
  // CommonJS (unit tests). Values live in localStorage so they survive
  // restarts and sync across the main window / journal editor.

  const COLOR_KEY = "bitan.journal.skin.color";
  const OPACITY_KEY = "bitan.journal.skin.opacity";
  const DEFAULT_COLOR = "#f8f7ee";
  const DEFAULT_OPACITY = 81; // percent
  const MIN_OPACITY = 0;
  const MAX_OPACITY = 100;

  const PRESETS = [
    { name: "米白", value: "#f8f7ee" },
    { name: "竹青", value: "#dcece4" },
    { name: "藕粉", value: "#f6e4e6" },
    { name: "天青", value: "#dfeaf6" },
    { name: "杏黄", value: "#f7f0d8" },
    { name: "浅灰", value: "#ececec" },
  ];

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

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

  function read() {
    let color = DEFAULT_COLOR;
    let opacity = DEFAULT_OPACITY;
    try {
      const stored = globalThis.localStorage?.getItem(COLOR_KEY);
      if (stored && hexToRgb(stored)) color = stored;
    } catch (_) { /* storage may be unavailable */ }
    try {
      const raw = globalThis.localStorage?.getItem(OPACITY_KEY);
      const stored = Number(raw);
      if (raw !== null && raw !== undefined && raw !== "" &&
          Number.isFinite(stored) && stored >= MIN_OPACITY && stored <= MAX_OPACITY) opacity = stored;
    } catch (_) { /* storage may be unavailable */ }
    return { color, opacity };
  }

  function write(color, opacity) {
    const current = read();
    const nextColor = color && hexToRgb(color) ? color : current.color;
    const numeric = Number(opacity);
    const nextOpacity = opacity !== undefined && opacity !== null && Number.isFinite(numeric)
      ? clamp(Math.round(numeric), MIN_OPACITY, MAX_OPACITY)
      : current.opacity;
    try {
      globalThis.localStorage?.setItem(COLOR_KEY, nextColor);
      globalThis.localStorage?.setItem(OPACITY_KEY, String(nextOpacity));
      return { color: nextColor, opacity: nextOpacity };
    } catch (_) {
      return current;
    }
  }

  function reset() {
    try {
      globalThis.localStorage?.removeItem(COLOR_KEY);
      globalThis.localStorage?.removeItem(OPACITY_KEY);
    } catch (_) { /* storage may be unavailable */ }
    return read();
  }

  // Apply the chosen skin to a journal element by setting CSS custom
  // properties; style.css consumes them in `.journal`'s background rule.
  function apply(element) {
    const card = element || (typeof document !== "undefined" && document.getElementById("journal"));
    if (!card || !card.style || !card.style.setProperty) return false;
    const { color, opacity } = read();
    const rgb = hexToRgb(color) || hexToRgb(DEFAULT_COLOR);
    card.style.setProperty("--journal-bg-r", String(rgb.r));
    card.style.setProperty("--journal-bg-g", String(rgb.g));
    card.style.setProperty("--journal-bg-b", String(rgb.b));
    card.style.setProperty("--journal-bg-a", String(opacity / 100));
    return true;
  }

  const api = {
    COLOR_KEY, OPACITY_KEY, DEFAULT_COLOR, DEFAULT_OPACITY, MIN_OPACITY, MAX_OPACITY, PRESETS,
    hexToRgb, read, write, reset, apply,
  };
  if (typeof window !== "undefined") window.journalSkin = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
