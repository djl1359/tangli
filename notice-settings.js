"use strict";

// 走马灯消息设置：总开关、可用消息类型、滚动速度与次数。
// 纯函数、无副作用，便于单元测试；主进程负责持久化并消费此配置。
//
// 速度档位映射到每轮滚动时长（毫秒）：越快的档位时长越短。
// 消息类型：wechat / qq / system / desktop（双击隐藏图标等桌面操作反馈）。
// 降级模式（通知数据库变更）无法识别来源，归入 system。

const DEFAULT_SETTINGS = Object.freeze({
  enabled: true,
  sources: Object.freeze({ wechat: true, qq: true, system: true, desktop: true }),
  speed: "normal",
  repeats: 5,
});

const SPEEDS = Object.freeze({ slow: 9000, normal: 6000, fast: 3500 });
const SOURCE_KEYS = Object.freeze(["wechat", "qq", "system", "desktop"]);
const REPEATS_RANGE = Object.freeze({ min: 1, max: 10 });

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

// 把来源标识归一化到可配置的四类；未知来源按 system 处理。
function normalizeSource(source) {
  const key = String(source || "").toLowerCase();
  if (key === "wechat" || key === "qq" || key === "desktop") return key;
  return "system";
}

function normalizeSettings(input) {
  const raw = input && typeof input === "object" ? input : {};
  const src = raw.sources && typeof raw.sources === "object" ? raw.sources : {};
  const sources = {};
  for (const key of SOURCE_KEYS) sources[key] = src[key] !== false;
  const speed = Object.prototype.hasOwnProperty.call(SPEEDS, raw.speed) ? raw.speed : DEFAULT_SETTINGS.speed;
  const repeatsValue = Number(raw.repeats);
  const repeats = Number.isFinite(repeatsValue) ? clamp(Math.floor(repeatsValue), REPEATS_RANGE.min, REPEATS_RANGE.max) : DEFAULT_SETTINGS.repeats;
  return Object.freeze({
    enabled: raw.enabled !== false,
    sources: Object.freeze(sources),
    speed,
    repeats,
  });
}

// 是否应提醒该来源；总开关关闭时任何来源都不提醒。
function isSourceEnabled(settings, source) {
  const cfg = normalizeSettings(settings);
  if (!cfg.enabled) return false;
  return cfg.sources[normalizeSource(source)] === true;
}

// 供 buildMarqueeModel 使用的动画参数。
function marqueeConfig(settings) {
  const cfg = normalizeSettings(settings);
  return Object.freeze({ repeats: cfg.repeats, durationMs: SPEEDS[cfg.speed] });
}

function publicSettings(settings) {
  const cfg = normalizeSettings(settings);
  return { enabled: cfg.enabled, sources: { ...cfg.sources }, speed: cfg.speed, repeats: cfg.repeats };
}

module.exports = {
  DEFAULT_SETTINGS, SPEEDS, SOURCE_KEYS, REPEATS_RANGE,
  clamp, normalizeSource, normalizeSettings, isSourceEnabled, marqueeConfig, publicSettings,
};
