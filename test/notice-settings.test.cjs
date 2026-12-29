"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const s = require("../notice-settings");
const mq = require("../notice-marquee");

test("默认设置：总开关开启、四类消息均启用、normal 速度、5 次", () => {
  const cfg = s.normalizeSettings();
  assert.equal(cfg.enabled, true);
  assert.deepEqual({ ...cfg.sources }, { wechat: true, qq: true, system: true, desktop: true });
  assert.equal(cfg.speed, "normal");
  assert.equal(cfg.repeats, 5);
  assert.equal(s.marqueeConfig().repeats, 5);
  assert.equal(s.marqueeConfig().durationMs, 6000);
});

test("归一化：非法速度/次数/来源被钳制或回退", () => {
  const cfg = s.normalizeSettings({ speed: "turbo", repeats: 99, sources: { qq: false, wechat: 0 } });
  assert.equal(cfg.speed, "normal");
  assert.equal(cfg.repeats, 10);
  assert.equal(cfg.sources.qq, false);
  assert.equal(cfg.sources.wechat, true);
  assert.equal(s.normalizeSettings({ repeats: 0 }).repeats, 1);
  assert.equal(s.normalizeSettings({ repeats: "abc" }).repeats, 5);
  assert.equal(s.normalizeSettings({ enabled: false }).enabled, false);
});

test("总开关与来源开关：关闭后不提醒，未知来源按 system", () => {
  const cfg = s.normalizeSettings({ sources: { qq: false } });
  assert.equal(s.isSourceEnabled(cfg, "qq"), false);
  assert.equal(s.isSourceEnabled(cfg, "wechat"), true);
  assert.equal(s.isSourceEnabled(cfg, "winrt"), true); // 未知名 → system（仍开启）
  assert.equal(s.isSourceEnabled({ ...cfg, enabled: false }, "wechat"), false);
  assert.equal(s.normalizeSource("db"), "system");
  assert.equal(s.normalizeSource("DESKTOP"), "desktop");
});

test("速度档位映射并驱动走马灯动画参数", () => {
  const slow = s.normalizeSettings({ speed: "slow", repeats: 3 });
  const fast = s.normalizeSettings({ speed: "fast", repeats: 8 });
  assert.equal(s.marqueeConfig(slow).durationMs, 9000);
  assert.equal(s.marqueeConfig(fast).durationMs, 3500);
  assert.equal(s.marqueeConfig(slow).repeats, 3);
  assert.equal(s.marqueeConfig(fast).repeats, 8);
  const model = mq.buildMarqueeModel({ text: "测试", config: s.marqueeConfig(fast) });
  assert.equal(model.repeats, 8);
  assert.equal(model.durationMs, 3500);
  assert.equal(model.totalMs, 28000);
});

test("定位与尺寸校准：按分辨率独立保存并驱动走马灯布局", () => {
  const cfg = s.normalizeSettings({
    layout: { leftRatio: 0.2, topRatio: 0.1, widthRatio: 0.4, heightPx: 50, fontSizePx: 22 },
    countdownMs: 3 * 60000,
    calibrations: {
      "2560x1440": { leftRatio: 0.1, topRatio: 0.25, widthRatio: 0.5, heightPx: 60, fontSizePx: 28 },
    },
  });
  assert.equal(s.calibrationKey(2560, 1440), "2560x1440");
  assert.equal(s.calibrationKey(0, 1080), "");
  assert.equal(s.layoutFor(cfg, 1920, 1080).fontSizePx, 22);
  assert.equal(s.layoutFor(cfg, 2560, 1440).topRatio, 0.25);
  assert.equal(cfg.countdownMs, 3 * 60000);
  const model = mq.buildMarqueeModel({ text: "定位校准", screenWidth: 1920, screenHeight: 1080,
    config: s.marqueeConfig(cfg, 1920, 1080) });
  assert.equal(model.left, 384);
  assert.equal(model.top, 108);
  assert.equal(model.width, 768);
  assert.equal(model.fontSize, 22);
  assert.equal(model.height, 50);
  const hiDpi = mq.buildMarqueeModel({ text: "定位校准", screenWidth: 2560, screenHeight: 1440,
    config: s.marqueeConfig(cfg, 2560, 1440) });
  assert.equal(hiDpi.left, 256);
  assert.equal(hiDpi.top, 360);
  assert.equal(hiDpi.width, 1280);
  assert.equal(hiDpi.fontSize, 28);
});

test("校准与倒计时非法输入被钳制，publicSettings 保留校准表", () => {
  const cfg = s.normalizeSettings({
    layout: { leftRatio: 9, topRatio: -1, widthRatio: 0.01, heightPx: 999, fontSizePx: 2 },
    countdownMs: 1,
    calibrations: { "bad/key": { fontSizePx: 20 }, "1920x1080": { leftRatio: 0.6, widthRatio: 0.5 } },
  });
  assert.equal(cfg.layout.widthRatio, 0.1);
  assert.equal(cfg.layout.leftRatio, 0.9);
  assert.equal(cfg.layout.topRatio, 0);
  assert.equal(cfg.layout.heightPx, 80);
  assert.equal(cfg.layout.fontSizePx, 12);
  assert.equal(cfg.countdownMs, 30000);
  assert.equal(cfg.calibrations["bad/key"], undefined);
  assert.equal(cfg.calibrations["1920x1080"].leftRatio, 0.5); // 左边缘不超过 1 - widthRatio
  const pub = s.publicSettings(cfg);
  assert.equal(pub.calibrations["1920x1080"].leftRatio, 0.5);
  assert.equal(typeof pub.layout.leftRatio, "number");
});
