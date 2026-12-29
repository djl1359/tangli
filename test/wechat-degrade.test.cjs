"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  classifyByAppId, resolveNotificationSource, createWechatDegradeGovernor,
  DEGRADE_NOTICE, RECOVER_NOTICE, FAILURE_THRESHOLD,
} = require("../wechat-degrade");
const { classify, parseNoticeLine, noticeMessage } = require("../notice-monitor");

test("优先按 Windows 通知 AppId 精准识别来源，不读取正文", () => {
  assert.equal(classifyByAppId("Microsoft.Windows.Notifications_8wekyb3d8bbwe"), "system");
  assert.equal(classifyByAppId("Tencent.WeChat_8wekyb3d8bbwe"), "wechat");
  assert.equal(classifyByAppId("Tencent.QQ_8wekyb3d8bbwe"), "qq");
  assert.equal(classifyByAppId(""), "");
  // AppId 优先于可能被误判的标题文本
  assert.equal(resolveNotificationSource({ app: "Tencent.WeChat_8wekyb3d8bbwe", title: "QQ 邮箱" }), "wechat");
  assert.equal(resolveNotificationSource({ app: "MailApp", title: "微信" }), "system");
  assert.equal(resolveNotificationSource({ app: "", title: "微信" }), "wechat");
  assert.equal(resolveNotificationSource({ app: "", title: "QQ 消息" }), "qq");
  assert.equal(resolveNotificationSource({}, { wechatTrayActive: true }), "unknown");
  assert.equal(resolveNotificationSource({ channel: "db" }, { wechatTrayActive: true }), "wechat");
});

test("parseNoticeLine 在降级通道结合微信托盘状态判断来源", () => {
  assert.equal(classify({ app: "Tencent.WeChat_8wekyb3d8bbwe" }), "wechat");
  assert.equal(parseNoticeLine("winrt|Tencent.QQ_8wekyb3d8bbwe|x|y").source, "qq");
  assert.equal(parseNoticeLine("unread|Tencent.WeChat_8wekyb3d8bbwe|2").source, "wechat");
  assert.equal(parseNoticeLine("db|123").source, "unknown");
  assert.equal(noticeMessage(parseNoticeLine("db|123")), "收到新通知，请查看消息");
  assert.equal(parseNoticeLine("db|123", { wechatTrayActive: true }).source, "wechat");
  assert.equal(noticeMessage(parseNoticeLine("db|123", { wechatTrayActive: true })), "微信有新消息");
});

test("微信补丁失败或版本变化自动降级到 A 层，并一次性提示", () => {
  const notices = [];
  const g = createWechatDegradeGovernor({ onNotice: (text, kind) => notices.push([text, kind]) });
  assert.equal(g.state().layer, "A");
  g.gate("on", "4.0.1");
  assert.equal(g.state().layer, "AB");
  assert.equal(g.state().lastPatchVersion, "4.0.1");
  g.gate("failed");
  assert.equal(g.state().layer, "A");
  assert.equal(g.state().degraded, true);
  assert.equal(notices.length, 1);
  assert.equal(notices[0][0], DEGRADE_NOTICE);
  assert.equal(notices[0][1], "degraded");
  // 重复失败不重复提示
  g.gate("failed");
  assert.equal(notices.length, 1);
  // 恢复后一次性提示恢复
  g.gate("on", "4.0.2");
  assert.equal(g.state().layer, "AB");
  assert.equal(g.state().degraded, false);
  assert.equal(g.state().lastPatchVersion, "4.0.2");
  assert.equal(notices[1][0], RECOVER_NOTICE);
  assert.equal(notices[1][1], "recovered");
  g.gate("restored");
  assert.equal(g.state().degraded, true);
  assert.match(g.state().reason, /补丁已恢复/);
});

test("UIA 连续失败达到阈值才降级，成功一次即恢复", () => {
  const notices = [];
  const g = createWechatDegradeGovernor({ onNotice: (text) => notices.push(text) });
  g.gate("on");
  for (let i = 0; i < FAILURE_THRESHOLD - 1; i++) {
    g.uiaResult(false);
    assert.equal(g.state().degraded, false);
  }
  g.uiaResult(false, "UIA 超时");
  assert.equal(g.state().degraded, true);
  assert.equal(g.state().reason, "UIA 超时");
  assert.equal(notices.length, 1);
  g.uiaResult(true);
  assert.equal(g.state().degraded, false);
  assert.equal(g.state().layer, "AB");
  assert.equal(notices.length, 2);
  g.reset();
  assert.equal(g.state().layer, "A");
  assert.equal(g.state().lastPatchVersion, "");
});
