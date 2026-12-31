(() => {
  "use strict";

  // 节气/节日提醒浮层的底色联动：把「水底时钟」的数字颜色与亮度
  // (bitan.clock.color / bitan.clock.opacity) 换算成一组 CSS 变量，
  // 让日常浮层与节日主题卡片共用同一套底色，和池塘里的时钟观感一致。
  // 纯函数 + UMD，便于在无 DOM 的单测里直接调用。

  const COLOR_KEY = "bitan.clock.color";
  const OPACITY_KEY = "bitan.clock.opacity";
  const DEFAULT_COLOR = "#7dffb2"; // 与 PondClock.DEFAULT_COLOR 保持一致
  const DEFAULT_OPACITY = 85;      // 与 PondClock.DEFAULT_OPACITY 保持一致

  // 宣纸白基底与深墨基底：时钟色只做「染色」，保证浅底深字始终可读。
  const PAPER = [252, 251, 247];
  const INK_BASE = [30, 50, 45];

  function hexToRgb(value) {
    const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(String(value || "").trim());
    if (!m) return null;
    let hex = m[1];
    if (hex.length === 3) hex = hex.split("").map((ch) => ch + ch).join("");
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16),
    };
  }

  function clamp01(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return 0;
    return Math.min(1, Math.max(0, n));
  }

  function validOpacity(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return DEFAULT_OPACITY;
    return Math.min(100, Math.max(0, Math.round(n)));
  }

  function mix(a, b, t) {
    return [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t);
  }

  function channel(v) { return Math.min(255, Math.max(0, Math.round(v))); }
  function toHex(rgb) {
    return "#" + rgb.map((v) => channel(v).toString(16).padStart(2, "0")).join("");
  }

  // PondClock 可用时复用它的读取与校验逻辑；否则（如烟测页面）自己读
  // localStorage，保证行为一致。任何异常都回退到默认皮肤。
  function readClockSkin(storage) {
    let store = storage;
    if (!store) {
      try { store = globalThis.localStorage; } catch (_) { store = null; }
    }
    const Clock = typeof window !== "undefined" ? window.PondClock : null;
    if (Clock && typeof Clock.readSkin === "function") {
      try {
        const skin = Clock.readSkin(store);
        if (skin && hexToRgb(skin.color)) {
          return { color: skin.color, opacity: validOpacity(skin.opacity) };
        }
      } catch (_) { /* 落到本地读取 */ }
    }
    let color = DEFAULT_COLOR;
    let opacity = DEFAULT_OPACITY;
    try {
      const stored = store?.getItem(COLOR_KEY);
      if (stored && hexToRgb(stored)) color = stored;
      const raw = store?.getItem(OPACITY_KEY);
      if (raw !== null && raw !== undefined && raw !== "") opacity = validOpacity(raw);
    } catch (_) { /* localStorage 不可用时用默认皮肤 */ }
    return { color, opacity };
  }

  // 亮度 b 同时控制三件事：底色里时钟色的浓度、底色整体明暗、
  // 以及装饰带/圆点/边框的鲜明度。b=0 时接近素白，b=1 时染色最明显。
  function palette(skin) {
    const src = skin || {};
    const rgb = hexToRgb(src.color) || hexToRgb(DEFAULT_COLOR);
    const b = clamp01(Number(src.opacity) / 100);
    const clock = [rgb.r, rgb.g, rgb.b];
    const tint = 0.06 + 0.14 * b;
    const shade = 0.93 + 0.07 * b;
    const base = mix(PAPER, clock, tint).map((v) => channel(v * shade));
    const base2 = mix(PAPER, clock, tint * 0.45).map((v) => channel(v * Math.min(1, shade + 0.02)));
    const ink = mix(INK_BASE, clock, 0.26 + 0.06 * b).map(channel);
    return {
      color: "#" + clock.map((v) => v.toString(16).padStart(2, "0")).join(""),
      opacity: Math.round(b * 100),
      rgb: clock.join(", "),
      ink: toHex(ink),
      base: toHex(base),
      base2: toHex(base2),
      mix: (0.30 + 0.34 * b).toFixed(3),
      soft: (0.07 + 0.12 * b).toFixed(3),
      strength: b.toFixed(3),
    };
  }

  const VARS = ["rgb", "ink", "base", "base-2", "mix", "soft", "strength"];
  // CSS 变量名用 --tip-base-2，palette 字段用 base2，保留各自的惯用写法。
  const valueOf = (p, name) => p[name === "base-2" ? "base2" : name];

  function apply(el, storage) {
    const p = palette(readClockSkin(storage));
    if (el && el.style && typeof el.style.setProperty === "function") {
      VARS.forEach((name) => el.style.setProperty("--tip-" + name, valueOf(p, name)));
    }
    return p;
  }

  const api = {
    COLOR_KEY, OPACITY_KEY, DEFAULT_COLOR, DEFAULT_OPACITY, VARS, valueOf,
    hexToRgb, clamp01, validOpacity, mix, toHex, readClockSkin, palette, apply,
  };
  if (typeof window !== "undefined") window.TipPalette = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
