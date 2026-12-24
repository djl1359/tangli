"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { classify, parseNoticeLine, noticeMessage, createNoticeGovernor } = require("../notice-monitor");

test("classify identifies wechat / qq / system", () => {
  assert.equal(classify({ app: "WeChat" }), "wechat");
  assert.equal(classify({ app: "QQ", title: "x" }), "qq");
  assert.equal(classify({ app: "MailApp", title: "邮件" }), "system");
  assert.equal(classify({}), "unknown");
});

test("parseNoticeLine parses winrt and db events", () => {
  assert.deepEqual(parseNoticeLine("winrt|WeChat|微信|张三"), {
    channel: "winrt", app: "WeChat", title: "微信", body: "张三", source: "wechat" });
  assert.equal(parseNoticeLine("db|123").channel, "db");
  assert.equal(parseNoticeLine("unavailable"), null);
  assert.equal(parseNoticeLine(""), null);
});

test("parseNoticeLine parses unread snapshots including cleared counts", () => {
  assert.deepEqual(parseNoticeLine("unread|WeChat|2"), { channel: "unread", app: "WeChat", count: 2, source: "wechat" });
  assert.deepEqual(parseNoticeLine("unread|QQ|1"), { channel: "unread", app: "QQ", count: 1, source: "qq" });
  assert.deepEqual(parseNoticeLine("unread|MailApp|0"), { channel: "unread", app: "MailApp", count: 0, source: "system" });
  assert.equal(parseNoticeLine("unread|WeChat|-3").count, 0);
  assert.equal(parseNoticeLine("unread|WeChat|99999").count, 9999);
  assert.equal(parseNoticeLine("unread|WeChat|").count, 0);
});

test("noticeMessage stays a short reminder without message bodies", () => {
  assert.equal(noticeMessage({ channel: "winrt", source: "wechat" }), "微信有新消息");
  assert.equal(noticeMessage({ channel: "winrt", source: "system", title: "邮件提醒" }), "系统通知：邮件提醒");
  assert.equal(noticeMessage({ channel: "db" }), "收到新通知，请查看消息");
});

test("notice governor still limits event storms", () => {
  const g = createNoticeGovernor({ cooldownMs: 4000 });
  const n = { channel: "winrt", source: "wechat", app: "WeChat", title: "微信" };
  assert.equal(g.accept(n, 1000), true);
  assert.equal(g.accept(n, 2000), false);
  assert.equal(g.accept(n, 5000), true);
  g.reset();
  assert.equal(g.accept(n, 5100), true);
});
