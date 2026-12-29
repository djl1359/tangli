"use strict";

// 走马灯消息设置：总开关、可用消息类型、滚动速度与次数，以及按分辨率保存的
// 定位/尺寸校准与未读持续提醒倒计时。纯函数、无副作用，便于单元测试；
// 主进程负责持久化并消费此配置。

const DEFAULT_SETTINGS = Object.freeze({
  enabled: true,
  sources: Object.freeze({ wechat: true, qq: true, system: true, desktop: true }),
  speed: "normal",
  repeats: 5,
  layout: Object.freeze({ leftRatio: 1 / 3, topRatio: 0.14, widthRatio: 1 / 3, heightPx: 44, fontSizePx: 18 }),
  countdownMs: 10 * 60 * 1000,
  calibrations: Object.freeze({}),
});

const SPEEDS = Object.freeze({ slow: 9000, normal: 6000, fast: 3500 });
const SOURCE_KEYS = Object.freeze(["wechat", "qq", "system", "desktop"]);
const REPEATS_RANGE = Object.freeze({ min: 1, max: 10 });
const LAYOUT_RANGES = Object.freeze({
  leftRatio: Object.freeze({ min: 0, max: 0.9 }),
  topRatio: Object.freeze({ min: 0, max: 0.9 }),
  widthRatio: Object.freeze({ min: 0.1, max: 1 }),
  heightPx: Object.freeze({ min: 28, max: 80 }),
  fontSizePx: Object.freeze({ min: 12, max: 36 }),
});
const COUNTDOWN_RANGE = Object.freeze({ min: 30 * 1000, max: 60 * 60 * 1000 });
const EDGE_FADE_RATIO = 0.24;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function normalizeSource(source) {
  const key = String(source || "").toLowerCase();
  if (key === "wechat" || key === "qq" || key === "desktop") return key;
  return "system";
}

function calibrationKey(width, height) {
  const w = Number(width), h = Number(height);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return "";
  return `${Math.round(w)}x${Math.round(h)}`;
}

function normalizeLayout(input) {
  const raw = input && typeof input === "object" ? input : {};
  const base = DEFAULT_SETTINGS.layout;
  const out = {};
  for (const [key, range] of Object.entries(LAYOUT_RANGES)) {
    const value = Number(raw[key]);
    out[key] = Number.isFinite(value) ? clamp(value, range.min, range.max) : base[key];
  }
  out.leftRatio = Math.min(out.leftRatio, 1 - out.widthRatio);
  return Object.freeze(out);
}

function normalizeSettings(input) {
  const raw = input && typeof input === "object" ? input : {};
  const src = raw.sources && typeof raw.sources === "object" ? raw.sources : {};
  const sources = {};
  for (const key of SOURCE_KEYS) sources[key] = src[key] !== false;
  const speed = Object.prototype.hasOwnProperty.call(SPEEDS, raw.speed) ? raw.speed : DEFAULT_SETTINGS.speed;
  const repeatsValue = Number(raw.repeats);
  const repeats = Number.isFinite(repeatsValue) ? clamp(Math.floor(repeatsValue), REPEATS_RANGE.min, REPEATS_RANGE.max) : DEFAULT_SETTINGS.repeats;
  const countdownValue = Number(raw.countdownMs);
  const countdownMs = Number.isFinite(countdownValue)
    ? clamp(Math.round(countdownValue), COUNTDOWN_RANGE.min, COUNTDOWN_RANGE.max)
    : DEFAULT_SETTINGS.countdownMs;
  const calibrations = {};
  if (raw.calibrations && typeof raw.calibrations === "object") {
    for (const [key, value] of Object.entries(raw.calibrations)) {
      if (/^\d{2,5}x\d{2,5}$/.test(key)) calibrations[key] = normalizeLayout(value);
    }
  }
  return Object.freeze({
    enabled: raw.enabled !== false,
    sources: Object.freeze(sources),
    speed,
    repeats,
    layout: normalizeLayout(raw.layout),
    countdownMs,
    calibrations: Object.freeze(calibrations),
  });
}

function isSourceEnabled(settings, source) {
  const cfg = normalizeSettings(settings);
  if (!cfg.enabled) return false;
  return cfg.sources[normalizeSource(source)] === true;
}

// 按主屏分辨率取校准值；没有该分辨率记录时使用通用布局。
function layoutFor(settings, width, height) {
  const cfg = normalizeSettings(settings);
  const key = calibrationKey(width, height);
  return key && cfg.calibrations[key] ? cfg.calibrations[key] : cfg.layout;
}

// 供 buildMarqueeModel 使用的完整动画与布局参数。
function marqueeConfig(settings, width, height) {
  const cfg = normalizeSettings(settings);
  return Object.freeze({
    ...layoutFor(cfg, width, height),
    repeats: cfg.repeats,
    durationMs: SPEEDS[cfg.speed],
    edgeFadeRatio: EDGE_FADE_RATIO,
  });
}

function publicSettings(settings) {
  const cfg = normalizeSettings(settings);
  return {
    enabled: cfg.enabled, sources: { ...cfg.sources }, speed: cfg.speed, repeats: cfg.repeats,
    layout: { ...cfg.layout }, countdownMs: cfg.countdownMs,
    calibrations: Object.fromEntries(Object.entries(cfg.calibrations).map(([k, v]) => [k, { ...v }])),
  };
}

module.exports = {
  DEFAULT_SETTINGS, SPEEDS, SOURCE_KEYS, REPEATS_RANGE, LAYOUT_RANGES, COUNTDOWN_RANGE,
  clamp, normalizeSource, normalizeLayout, normalizeSettings, calibrationKey,
  layoutFor, isSourceEnabled, marqueeConfig, publicSettings,
};
