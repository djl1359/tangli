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
  assert.deepEqual(s.marqueeConfig(), { repeats: 5, durationMs: 6000 });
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
  assert.deepEqual(s.marqueeConfig(slow), { repeats: 3, durationMs: 9000 });
  assert.deepEqual(s.marqueeConfig(fast), { repeats: 8, durationMs: 3500 });
  const model = mq.buildMarqueeModel({ text: "测试", config: s.marqueeConfig(fast) });
  assert.equal(model.repeats, 8);
  assert.equal(model.durationMs, 3500);
  assert.equal(model.totalMs, 28000);
});
