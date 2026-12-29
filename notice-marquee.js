"use strict";

// 通知走马灯提醒条带的布局与动画参数模型。
// 纯函数、无副作用，便于单元测试；渲染端（web/notice-marquee.js）消费此模型。
//
// 需求映射：
//   位置「屏幕第二行图标处」 → 垂直位置取视口高度的 topRatio（默认 0.14，约桌面图标第二行）
//   「占屏幕宽度的 1/3」     → 条带宽度 widthRatio = 1/3，水平居中
//   「两端透明度高，中间 0」 → CSS mask 线性渐变，两端透明、中段完全不透明
//   「从右向左走马灯 5 次」  → translateX(100%) → translateX(-100%)，animation-iteration-count = 5

const DEFAULTS = Object.freeze({
  widthRatio: 1 / 3,
  topRatio: 0.14,
  repeats: 5,
  durationMs: 6000,
  edgeFadeRatio: 0.24,
  heightPx: 44,
  fontSizePx: 18,
});

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function buildMarqueeModel(options) {
  const o = options || {};
  const cfg = Object.assign({}, DEFAULTS, o.config || {});
  const screenWidth = Number.isFinite(o.screenWidth) && o.screenWidth > 0 ? o.screenWidth : 1920;
  const screenHeight = Number.isFinite(o.screenHeight) && o.screenHeight > 0 ? o.screenHeight : 1080;
  const text = typeof o.text === "string" ? o.text.trim().slice(0, 200) : "";
  const widthRatio = clamp(cfg.widthRatio, 0.1, 1);
  const topRatio = clamp(cfg.topRatio, 0, 0.9);
  const width = Math.round(screenWidth * widthRatio);
  const leftRatio = cfg.leftRatio == null ? (1 - widthRatio) / 2 : clamp(cfg.leftRatio, 0, 1 - widthRatio);
  const left = Math.round(screenWidth * leftRatio);
  const top = Math.round(screenHeight * topRatio);
  const repeats = Math.max(1, Math.floor(cfg.repeats));
  const durationMs = Math.max(500, Math.floor(cfg.durationMs));
  const edge = clamp(cfg.edgeFadeRatio, 0.02, 0.49);
  const e1 = Math.round(edge * 100);
  const e2 = Math.round((1 - edge) * 100);

  return Object.freeze({
    text,
    screenWidth,
    screenHeight,
    width,
    left,
    top,
    height: cfg.heightPx,
    fontSize: cfg.fontSizePx,
    repeats,
    durationMs,
    totalMs: repeats * durationMs,
    direction: "right-to-left",
    edgeFadeRatio: edge,
    // 两端透明度高（alpha→0），中间透明度为 0（alpha=1，完全不透明）
    maskImage: `linear-gradient(90deg, transparent 0%, #000 ${e1}%, #000 ${e2}%, transparent 100%)`,
  });
}

// 由纯函数给出 mask，避免渲染端硬编码主题色/渐变。
function maskImageFor(config) {
  return buildMarqueeModel({ config }).maskImage;
}

module.exports = { DEFAULTS, buildMarqueeModel, maskImageFor, clamp };
