"use strict";

// 微信提醒的分层模型（纯函数，无副作用）。
// A 层：任务栏闪烁检测（RegisterShellHookWindow / HSHELL_FLASH），判断"有新消息"。
// B 层：UI Automation 读取会话列表，得到联系人名与未读数（可选，需启用 Qt accessibility）。
//
// PowerShell 辅助脚本 wechat-watch.ps1 通过 stdout 行协议输出：
//   flash|<hwnd>|<pid>                       微信任务栏请求关注（A 层命中）
//   summary|<name>|<unread>|<mention>|<muted> UIA 读到的会话行（B 层）
//   ready|a|b|ab                             监听通道就绪（a=闪烁, b=UIA）
//   gate|on|off|failed                       Qt accessibility 开关状态
//   unavailable                              全部通道不可用
//
// 设计原则：先由 A 层确认"有消息"，再用 B 层快照比对出变化的会话；
// 读不到摘要或 B 层关闭时，降级为纯提醒文案，绝不输出聊天正文原文之外的隐私内容。

const FLASH_COOLDOWN_MS = 4000;
const SUMMARY_MAX = 20;

function classifyFlash(line) {
  const raw = typeof line === "string" ? line.trim() : "";
  if (!raw) return null;
  const parts = raw.split("|");
  if (parts[0] === "flash") {
    return {
      channel: "flash",
      hwnd: /^\d+$/.test(parts[1] || "") ? parts[1] : "",
      pid: /^\d+$/.test(parts[2] || "") ? parts[2] : "",
    };
  }
  return null;
}

function normalizeSummary(line) {
  const raw = typeof line === "string" ? line.trim() : "";
  if (!raw) return null;
  const parts = raw.split("|");
  if (parts[0] !== "summary") return null;
  const name = String(parts[1] || "").trim().slice(0, 80);
  if (!name) return null;
  const unread = /^\d+$/.test(parts[2] || "") ? Number(parts[2]) : 0;
  const mention = parts[3] === "1";
  const muted = parts[4] === "1";
  return { channel: "summary", name, unread, mention, muted };
}

function parseWatchLine(line) {
  if (typeof line !== "string") return null;
  const flash = classifyFlash(line);
  if (flash) return flash;
  const summary = normalizeSummary(line);
  if (summary) return summary;
  const raw = line.trim();
  const parts = raw.split("|");
  if (parts[0] === "ready") return { channel: "ready", channels: parts[1] || "" };
  if (parts[0] === "gate") return { channel: "gate", state: parts[1] || "" };
  if (raw === "unavailable") return { channel: "unavailable" };
  return null;
}

// 会话行是否"值得提醒"：免打扰/折叠聊天只在有人 @我 时提醒（与 fly-island 本机实测一致）。
function actionable(row) {
  if (!row) return false;
  if (row.muted) return row.mention === true;
  return row.unread > 0 || row.mention === true;
}

// 未读数写在前缀的会话名（微信 4.1.9.35 实测："[28条] 张三: 好"）——提取时忽略，用结构化 unread。
function displayName(row) {
  if (!row) return "";
  return String(row.name || "").replace(/^\[\d+条\]\s*/, "").trim().slice(0, 40) || "微信联系人";
}

// 比对前后两份会话快照，找出未读增加或新增的会话（最多 SUMMARY_MAX 条）。
function diffSummaries(previous, current) {
  const prev = new Map();
  for (const row of previous || []) if (row && row.name) prev.set(row.name, row);
  const changed = [];
  for (const row of current || []) {
    if (!actionable(row)) continue;
    const before = prev.get(row.name);
    const grew = !before || row.unread > before.unread || (row.mention && !before.mention);
    if (grew) changed.push(row);
    if (changed.length >= SUMMARY_MAX) break;
  }
  return changed;
}

// 生成走马灯文案。B 层可读时用会话名与未读数；否则降级为纯提醒。
function wechatMessage(rows, options) {
  const o = options || {};
  const list = Array.isArray(rows) ? rows.filter(actionable) : [];
  if (!list.length || o.detail === false) return "微信有新消息";
  const unread = list.reduce((sum, r) => sum + (Number(r.unread) > 0 ? Number(r.unread) : 0), 0);
  const names = list.slice(0, 2).map(displayName).join("、");
  const more = list.length > 2 ? ` 等${list.length}个会话` : "";
  const count = unread > 0 ? ` 共${unread}条` : "";
  return `微信：${names}${more}${count}`;
}

// 连续闪烁合并：同一窗口在冷却期内的多次 flash 只算一次。
function createFlashGovernor(options) {
  const o = options || {};
  const cooldown = Number.isFinite(o.cooldownMs) ? o.cooldownMs : FLASH_COOLDOWN_MS;
  let lastAt = 0;
  let lastKey = "";
  return {
    accept(event, now) {
      if (!event || event.channel !== "flash") return false;
      const t = Number.isFinite(now) ? now : Date.now();
      const key = `${event.hwnd}:${event.pid}`;
      if (key === lastKey && t - lastAt < cooldown) return false;
      lastKey = key;
      lastAt = t;
      return true;
    },
    reset() { lastAt = 0; lastKey = ""; },
  };
}

module.exports = {
  FLASH_COOLDOWN_MS, SUMMARY_MAX,
  classifyFlash, normalizeSummary, parseWatchLine,
  actionable, displayName, diffSummaries, wechatMessage, createFlashGovernor,
};
