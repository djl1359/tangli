"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const mq = require("../notice-marquee");
const mon = require("../notice-monitor");

test("buildMarqueeModel 默认布局：宽度 1/3 屏宽、居中、第二行图标位置", () => {
  const m = mq.buildMarqueeModel({ text: "微信有新消息", screenWidth: 1920, screenHeight: 1080 });
  assert.equal(m.width, 640);
  assert.equal(m.left, 640);
  assert.equal(m.top, Math.round(1080 * 0.14));
  assert.equal(m.repeats, 5);
  assert.equal(m.direction, "right-to-left");
  assert.equal(m.totalMs, 5 * m.durationMs);
});

test("两端渐隐、中间完全不透明的 mask", () => {
  const m = mq.buildMarqueeModel({ text: "x" });
  assert.match(m.maskImage, /^linear-gradient\(90deg, transparent 0%, #000 24%, #000 76%, transparent 100%\)$/);
  assert.equal(mq.maskImageFor(), m.maskImage);
  assert.ok(m.edgeFadeRatio > 0 && m.edgeFadeRatio < 0.5);
});

test("自定义比例与重复次数生效，异常输入被钳制", () => {
  const m = mq.buildMarqueeModel({ text: "y", screenWidth: 2560, screenHeight: 1440,
    config: { widthRatio: 0.5, topRatio: 0.2, repeats: 3, durationMs: 2000 } });
  assert.equal(m.width, 1280);
  assert.equal(m.left, 640);
  assert.equal(m.top, 288);
  assert.equal(m.repeats, 3);
  assert.equal(m.totalMs, 6000);
  const bad = mq.buildMarqueeModel({ text: "z", screenWidth: -1, screenHeight: 0, config: { widthRatio: 9, repeats: 0 } });
  assert.equal(bad.screenWidth, 1920);
  assert.equal(bad.width, 1920);
  assert.equal(bad.repeats, 1);
  assert.equal(mq.clamp(12, 0, 10), 10);
});

test("文本过长被截断且 trim", () => {
  const m = mq.buildMarqueeModel({ text: "  " + "a".repeat(500) + "  " });
  assert.equal(m.text.length, 200);
});

test("parseNoticeLine 解析 winrt / db / unavailable", () => {
  assert.equal(mon.parseNoticeLine("unavailable"), null);
  assert.equal(mon.parseNoticeLine("   "), null);
  assert.equal(mon.parseNoticeLine("ready|db"), null);
  const w = mon.parseNoticeLine("winrt|WeChat|张三|晚上一起吃饭");
  assert.equal(w.channel, "winrt");
  assert.equal(w.source, "wechat");
  assert.equal(mon.noticeMessage(w), "微信有新消息");
  const d = mon.parseNoticeLine("db|638700000000000000");
  assert.equal(d.channel, "db");
  assert.equal(mon.noticeMessage(d), "收到新通知，请查看消息");
});

test("来源识别：微信 / QQ / 系统通知", () => {
  assert.equal(mon.classify({ app: "Tencent.WeChat", title: "", body: "" }), "wechat");
  assert.equal(mon.classify({ app: "微信", title: "", body: "" }), "wechat");
  assert.equal(mon.classify({ app: "Tencent.QQ", title: "", body: "" }), "qq");
  assert.equal(mon.classify({ app: "QQ.exe", title: "", body: "" }), "qq");
  assert.equal(mon.classify({ app: "Microsoft.Windows.Shell" }), "system");
  assert.equal(mon.classify({ app: "" }), "unknown");
  assert.equal(mon.noticeMessage({ channel: "winrt", source: "system", title: "系统更新" }), "系统通知：系统更新");
  assert.equal(mon.noticeMessage({ channel: "winrt", source: "qq" }), "QQ有新消息");
});

test("createNoticeGovernor 同源限流且不同来源互不阻塞", () => {
  const g = mon.createNoticeGovernor({ cooldownMs: 4000, dbCooldownMs: 9000 });
  const a = mon.parseNoticeLine("winrt|WeChat|张三|hi");
  const b = mon.parseNoticeLine("winrt|Tencent.QQ|群|yo");
  const d = mon.parseNoticeLine("db|1");
  assert.equal(g.accept(a, 10000), true);
  assert.equal(g.accept(a, 12000), false);
  assert.equal(g.accept(a, 14000), true);
  assert.equal(g.accept(b, 14000), true);
  assert.equal(g.accept(d, 14000), true);
  assert.equal(g.accept(mon.parseNoticeLine("db|2"), 20000), false);
  assert.equal(g.accept(mon.parseNoticeLine("db|3"), 23001), true);
  g.reset();
  assert.equal(g.accept(a, 1000), true);
});
