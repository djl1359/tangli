"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  classifyFlash, normalizeSummary, parseWatchLine,
  actionable, displayName, diffSummaries, wechatMessage, createFlashGovernor,
} = require("../wechat-notify");

test("classifyFlash parses hwnd and pid", () => {
  assert.deepEqual(classifyFlash("flash|1050898|69216"), { channel: "flash", hwnd: "1050898", pid: "69216" });
  assert.equal(classifyFlash("flash|abc|69216").hwnd, "");
  assert.equal(classifyFlash("summary|x|1"), null);
  assert.equal(classifyFlash(""), null);
});

test("normalizeSummary parses structured fields", () => {
  const row = normalizeSummary("summary|张三|3|0|0");
  assert.deepEqual(row, { channel: "summary", name: "张三", unread: 3, mention: false, muted: false });
  assert.equal(normalizeSummary("summary|[28条] 李四: 好|28|1|0").mention, true);
  assert.equal(normalizeSummary("summary||1|0|0"), null);
  assert.equal(normalizeSummary("flash|1|2"), null);
});

test("parseWatchLine handles all protocol channels", () => {
  assert.equal(parseWatchLine("ready|ab").channels, "ab");
  assert.equal(parseWatchLine("gate|on").state, "on");
  assert.equal(parseWatchLine("unavailable").channel, "unavailable");
  assert.equal(parseWatchLine("garbage"), null);
  assert.equal(parseWatchLine(null), null);
});

test("actionable respects muted and mention", () => {
  assert.equal(actionable({ name: "A", unread: 3, muted: false, mention: false }), true);
  assert.equal(actionable({ name: "B", unread: 0, muted: false, mention: true }), true);
  assert.equal(actionable({ name: "C", unread: 5, muted: true, mention: false }), false);
  assert.equal(actionable({ name: "D", unread: 5, muted: true, mention: true }), true);
  assert.equal(actionable({ name: "E", unread: 0, muted: false, mention: false }), false);
});

test("displayName strips unread prefix", () => {
  assert.equal(displayName({ name: "[28条] 张三: 好" }), "张三: 好");
  assert.equal(displayName({ name: "文件传输助手" }), "文件传输助手");
});

test("diffSummaries detects new and grown unread", () => {
  const prev = [
    { name: "张三", unread: 2, muted: false, mention: false },
    { name: "免打扰群", unread: 9, muted: true, mention: false },
  ];
  const cur = [
    { name: "张三", unread: 5, muted: false, mention: false },
    { name: "免打扰群", unread: 12, muted: true, mention: false },
    { name: "李四", unread: 1, muted: false, mention: false },
  ];
  const changed = diffSummaries(prev, cur);
  assert.deepEqual(changed.map((r) => r.name), ["张三", "李四"]);
});

test("wechatMessage builds summary with unread count", () => {
  const rows = [
    { name: "张三", unread: 3, muted: false, mention: false },
    { name: "李四", unread: 2, muted: false, mention: false },
  ];
  const msg = wechatMessage(rows);
  assert.match(msg, /微信：/);
  assert.match(msg, /张三/);
  assert.match(msg, /共5条/);
});

test("wechatMessage degrades to plain notice when detail disabled", () => {
  assert.equal(wechatMessage([{ name: "张三", unread: 3, muted: false, mention: false }], { detail: false }), "微信有新消息");
  assert.equal(wechatMessage([]), "微信有新消息");
});

test("wechatMessage honors SUMMARY_MAX cap", () => {
  const rows = Array.from({ length: 30 }, (_, i) => ({ name: `会话${i}`, unread: 1, muted: false, mention: false }));
  const changed = diffSummaries([], rows);
  assert.equal(changed.length, 20);
});

test("createFlashGovernor merges repeated flashes within cooldown", () => {
  const gov = createFlashGovernor({ cooldownMs: 4000 });
  const event = { channel: "flash", hwnd: "1050898", pid: "69216" };
  assert.equal(gov.accept(event, 1000), true);
  assert.equal(gov.accept(event, 3000), false);
  assert.equal(gov.accept(event, 6000), true);
  gov.reset();
  assert.equal(gov.accept(event, 6001), true);
});
