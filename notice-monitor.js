"use strict";

// 通知监听辅助脚本（notice-watch.ps1）输出的解析与限流。
// 纯函数、无副作用；主进程消费处理后的提醒文案并广播给渲染层。
//
// stdout 行协议（每行一条）：
//   winrt|<appId>|<title>|<body>   WinRT 通知监听器读到的具体通知
//   unread|<appId>|<count>        通知中心当前未读快照（count=0 表示该应用已读清空）
//   db|<lastWriteTicks>            通知数据库发生变更（降级模式，仅知"有新通知"）
//   unavailable                    监听器不可用

const SOURCES = Object.freeze({ wechat: "微信", qq: "QQ", system: "系统通知", unknown: "新通知" });

function classify(notice) {
  const app = String((notice && notice.app) || "");
  const title = String((notice && notice.title) || "");
  const body = String((notice && notice.body) || "");
  const hay = (app + " " + title + " " + body).toLowerCase();
  if (/wechat|weixin|微信|tencent\.wechat|mm\.exe/.test(hay)) return "wechat";
  if (/(^|[^a-z])qq([^a-z]|$)|tencent\.qq|qq\.exe|tim\.exe|腾讯qq/.test(hay)) return "qq";
  if (app || title) return "system";
  return "unknown";
}

function parseNoticeLine(line) {
  const raw = typeof line === "string" ? line.trim() : "";
  if (!raw || raw === "unavailable") return null;
  const parts = raw.split("|");
  if (parts[0] === "winrt") {
    const notice = {
      channel: "winrt",
      app: (parts[1] || "").slice(0, 160),
      title: (parts[2] || "").slice(0, 160),
      body: (parts[3] || "").slice(0, 160),
    };
    notice.source = classify(notice);
    return notice;
  }
  if (parts[0] === "unread") {
    // 通知中心当前未读数快照；count 归零即代表该来源的消息已完成已读。
    const app = (parts[1] || "").slice(0, 160);
    const raw = Number.parseInt(parts[2] || "0", 10);
    const count = Number.isFinite(raw) && raw > 0 ? Math.min(raw, 9999) : 0;
    return { channel: "unread", app, count, source: classify({ app }) };
  }
  if (parts[0] === "db") {
    return { channel: "db", app: "", title: "", body: "", stamp: parts[1] || "", source: "unknown" };
  }
  return null;
}

function noticeMessage(notice) {
  if (!notice) return "";
  const label = SOURCES[notice.source] || SOURCES.unknown;
  if (notice.channel === "db") return "收到新通知，请查看消息";
  if (notice.source === "system" && notice.title) return `${label}：${notice.title}`;
  if (notice.source === "system") return "收到新的系统通知";
  return `${label}有新消息`;
}

// 同源限流：避免通知风暴导致走马灯反复重启。
function createNoticeGovernor(options) {
  const o = options || {};
  const cooldown = Number.isFinite(o.cooldownMs) ? o.cooldownMs : 4000;
  const dbCooldown = Number.isFinite(o.dbCooldownMs) ? o.dbCooldownMs : 9000;
  const last = new Map();
  return {
    accept(notice, now) {
      if (!notice) return false;
      const time = Number.isFinite(now) ? now : Date.now();
      const gap = notice.channel === "db" ? dbCooldown : cooldown;
      const key = `${notice.channel}:${notice.source}:${notice.app}:${notice.title}`;
      const prev = last.get(key);
      if (prev !== undefined && time - prev < gap) return false;
      last.set(key, time);
      if (last.size > 64) {
        for (const [k, t] of last) if (time - t > Math.max(cooldown, dbCooldown) * 4) last.delete(k);
      }
      return true;
    },
    reset() { last.clear(); },
  };
}

module.exports = { SOURCES, classify, parseNoticeLine, noticeMessage, createNoticeGovernor };
