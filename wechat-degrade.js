"use strict";

// 通知来源识别与微信检测降级策略（纯函数，无副作用）。
// 来源优先依据 Windows 通知的 AppInfo.PackageFamilyName，不解析消息正文；
// 降级通道（通知数据库变更）结合微信托盘图标状态判断来源。
// 微信 B 层（Patch + UIA 详细摘要）失败时自动降级到 A 层（任务栏闪烁 + 托盘图标），
// 并通过一次性状态提示告知用户，避免静默失效。

const APP_ID_MAP = Object.freeze([
  [/tencent\.wechat|weixin|wechat|微信/i, "wechat"],
  [/tencent\.qq|qqdesktop|qq\.exe|tim\.exe|(^|[^a-z])qq([^a-z]|$)|腾讯qq/i, "qq"],
]);

const DEGRADE_NOTICE = "微信详细提醒暂不可用，已自动降级为图标闪烁与任务栏检测；基础消息提醒不受影响。";
const RECOVER_NOTICE = "微信详细提醒已恢复。";
const FAILURE_THRESHOLD = 2;

function classifyByAppId(appId) {
  const value = String(appId || "").trim();
  if (!value) return "";
  for (const [pattern, source] of APP_ID_MAP) {
    if (pattern.test(value)) return source;
  }
  return "system";
}

// 融合降级通道与微信托盘信号；不会读取任何通知正文。
function resolveNotificationSource(notice, { wechatTrayActive = false } = {}) {
  const item = notice || {};
  const byApp = classifyByAppId(item.app);
  if (byApp) return byApp;
  const text = `${item.title || ""} ${item.body || ""}`.toLowerCase();
  if (/wechat|weixin|微信/.test(text)) return "wechat";
  if (/(^|[^a-z])qq([^a-z]|$)|tencent\.qq|腾讯qq/.test(text)) return "qq";
  if (item.channel === "db" && wechatTrayActive) return "wechat";
  if (item.title) return "system";
  return "unknown";
}

function createWechatDegradeGovernor({ onNotice = () => {}, failureThreshold = FAILURE_THRESHOLD } = {}) {
  let layer = "A";
  let degraded = false;
  let reason = "";
  let failures = 0;
  let lastPatchVersion = "";
  return {
    // gate|on / gate|failed / gate|restored，来自 wechat-watch.ps1。
    gate(status, version = "") {
      if (version) lastPatchVersion = String(version);
      const text = String(status || "");
      if (text === "on") {
        failures = 0;
        const wasDegraded = degraded;
        layer = "AB"; degraded = false; reason = "";
        if (wasDegraded) onNotice(RECOVER_NOTICE, "recovered");
        return this.state();
      }
      if (text === "failed" || text === "restored") {
        failures = failureThreshold;
        layer = "A";
        const wasDegraded = degraded;
        degraded = true;
        reason = text === "restored" ? "补丁已恢复，等待重启生效" : "微信版本变化或补丁失败";
        if (!wasDegraded) onNotice(DEGRADE_NOTICE, "degraded");
        return this.state();
      }
      return this.state();
    },
    // UIA 详细读取成功/失败；连续失败达阈值则降级到 A 层。
    uiaResult(ok, reasonText = "") {
      if (ok) {
        failures = 0;
        if (degraded) { layer = "AB"; degraded = false; reason = ""; onNotice(RECOVER_NOTICE, "recovered"); }
        return this.state();
      }
      failures += 1;
      if (failures >= failureThreshold && !degraded) {
        layer = "A"; degraded = true;
        reason = reasonText || "详细摘要读取失败";
        onNotice(DEGRADE_NOTICE, "degraded");
      }
      return this.state();
    },
    state() {
      return Object.freeze({ layer, degraded, reason, failures, lastPatchVersion });
    },
    reset() { layer = "A"; degraded = false; reason = ""; failures = 0; lastPatchVersion = ""; },
  };
}

module.exports = {
  APP_ID_MAP, DEGRADE_NOTICE, RECOVER_NOTICE, FAILURE_THRESHOLD,
  classifyByAppId, resolveNotificationSource, createWechatDegradeGovernor,
};
