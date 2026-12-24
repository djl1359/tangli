"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { REMINDER_SOURCES, DEFAULT_TIMEOUT_MS, UNREAD_TEXT, unreadText, createUnreadReminder } = require("../unread-reminder");

test("REMINDER_SOURCES covers the three requested channels", () => {
  assert.deepEqual([...REMINDER_SOURCES], ["wechat", "qq", "system"]);
  assert.equal(DEFAULT_TIMEOUT_MS, 600000);
  for (const key of REMINDER_SOURCES) assert.match(UNREAD_TEXT[key], /未读|点击忽略/);
  assert.equal(unreadText("wechat"), "微信有未读消息 · 点击忽略");
  assert.equal(unreadText("unknown"), "有未读消息 · 点击忽略");
});

test("unread starts a reminder and repeated signals do not restart it", () => {
  const r = createUnreadReminder();
  assert.deepEqual(r.active(), []);
  assert.equal(r.observe("wechat", true, 1000).started, true);
  assert.equal(r.isActive("wechat"), true);
  assert.equal(r.observe("wechat", true, 2000).started, false);
  assert.equal(r.state().wechat.since, 1000);
  assert.equal(r.state().wechat.generation, 1);
});

test("ignore stops the reminder; a fresh unread round re-arms it", () => {
  const r = createUnreadReminder();
  r.observe("wechat", true, 1000);
  assert.deepEqual(r.ignore("wechat", 1500), { source: "wechat", stopped: true });
  assert.deepEqual(r.active(), []);
  // Still-unread signals must NOT re-show after an explicit ignore.
  assert.equal(r.observe("wechat", true, 2000).started, false);
  assert.equal(r.active().length, 0);
  // User reads the message, then a new one arrives.
  assert.equal(r.observe("wechat", false, 3000).stopped, false);
  const again = r.observe("wechat", true, 4000);
  assert.equal(again.started, true);
  assert.equal(again.generation, 2);
  assert.equal(r.isActive("wechat"), true);
});

test("a fresh message re-arms an ignored reminder without waiting for read", () => {
  const r = createUnreadReminder();
  r.observe("wechat", true, 1000);
  r.ignore("wechat", 1500);
  // 同一批未读的普通重复信号仍不重启。
  assert.equal(r.observe("wechat", true, 2000).started, false);
  assert.equal(r.isActive("wechat"), false);
  // 明确有新消息：无需先收到已读信号，立即重新提醒。
  const again = r.observe("wechat", true, 2100, { fresh: true });
  assert.equal(again.started, true);
  assert.equal(again.generation, 2);
  assert.equal(r.isActive("wechat"), true);
  assert.equal(r.state().wechat.ignored, false);
  assert.equal(r.state().wechat.since, 2100);
});

test("a fresh message restarts an already-active reminder generation", () => {
  const r = createUnreadReminder();
  r.observe("qq", true, 1000);
  assert.equal(r.state().qq.generation, 1);
  const again = r.observe("qq", true, 1500, { fresh: true });
  assert.equal(again.started, true);
  assert.equal(again.generation, 2);
  assert.equal(r.state().qq.since, 1500);
  // 新消息也取消待确认的已读，避免闪动误判为已读。
  assert.equal(r.state().qq.clearSince, 0);
});

test("read signal stops the reminder and clears the ignore latch", () => {
  const r = createUnreadReminder();
  r.observe("qq", true, 1000);
  r.ignore("qq", 1100);
  assert.equal(r.observe("qq", false, 1200).stopped, false); // already ignored
  assert.equal(r.state().qq.ignored, false);
  assert.equal(r.observe("qq", true, 1300).started, true);
});

test("sources are independent", () => {
  const r = createUnreadReminder();
  r.observe("wechat", true, 1000);
  r.observe("qq", true, 1100);
  r.ignore("wechat", 1200);
  assert.deepEqual(r.active(), ["qq"]);
  r.observe("system", true, 1300);
  assert.deepEqual(r.active(), ["qq", "system"]);
  assert.equal(r.observe("qq", false, 1400).stopped, true);
  assert.deepEqual(r.active(), ["system"]);
});

test("unknown / db fallback source folds into system", () => {
  const r = createUnreadReminder();
  assert.equal(r.observe("unknown", true, 1000).source, "system");
  assert.equal(r.isActive("system"), true);
  assert.equal(r.observe(null, false, 1100).source, "system");
  assert.equal(r.isActive("system"), false);
});

test("expire ends stale reminders but never ignored ones", () => {
  const r = createUnreadReminder({ timeoutMs: 5000 });
  r.observe("wechat", true, 1000);
  assert.deepEqual(r.expire(5999), []);
  assert.deepEqual(r.expire(6000), ["wechat"]);
  assert.deepEqual(r.active(), []);
  r.observe("qq", true, 7000);
  r.ignore("qq", 7100);
  assert.deepEqual(r.expire(999999), []);
});

test("clearDelay debounces read signals so icon flashing does not stop the reminder", () => {
  const r = createUnreadReminder({ clearDelayMs: 2500 });
  r.observe("wechat", true, 1000);
  assert.equal(r.observe("wechat", false, 1500).stopped, false);
  assert.equal(r.isActive("wechat"), true);
  // A flash back to "unread" cancels the pending read confirmation.
  assert.equal(r.observe("wechat", true, 1800).started, false);
  assert.equal(r.state().wechat.clearSince, 0);
  assert.equal(r.observe("wechat", false, 2000).stopped, false);
  assert.equal(r.observe("wechat", false, 4500).stopped, true);
  assert.deepEqual(r.active(), []);
  assert.equal(r.state().wechat.clearSince, 0);
});

test("fresh message cancels a pending read debounce", () => {
  const r = createUnreadReminder({ clearDelayMs: 2500 });
  r.observe("system", true, 1000);
  r.observe("system", false, 1100);
  assert.equal(r.state().system.clearSince, 1100);
  const again = r.observe("system", true, 1200, { fresh: true });
  assert.equal(again.started, true);
  assert.equal(r.state().system.clearSince, 0);
  assert.equal(r.isActive("system"), true);
});

test("ignore cancels a pending read debounce", () => {
  const r = createUnreadReminder({ clearDelayMs: 2500 });
  r.observe("qq", true, 1000);
  r.observe("qq", false, 1200);
  assert.equal(r.ignore("qq", 1300).stopped, true);
  assert.equal(r.state().qq.clearSince, 0);
  assert.equal(r.observe("qq", false, 9000).stopped, false);
});

test("reset returns to a clean state", () => {
  const r = createUnreadReminder();
  r.observe("wechat", true, 1000);
  r.reset();
  assert.deepEqual(r.active(), []);
  assert.equal(r.state().wechat.generation, 0);
  assert.equal(r.observe("wechat", true, 2000).generation, 1);
});
