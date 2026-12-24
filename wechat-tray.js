"use strict";

// 微信托盘图标「有消息态」检测（纯函数，无副作用），配合 wechat-tray-watch.ps1。
//
// PowerShell 监听脚本通过 stdout 行协议输出：
//   tray|<name>|<hash>      托盘微信图标当前状态（name 为图标名，hash 为 16x16 图像哈希）
//   ready|tray              监听通道就绪
//   unavailable             找不到微信托盘图标
//
// 检测原理：脚本启动时记录图标「静默态」哈希作为基线。当图标哈希变化且保持
// （有未读红点/数字角标，图像与基线不同）时，判定为「有消息态」并输出 tray 事件；
// 图标恢复基线后重置，可再次触发。冷却期抑制抖动导致的重复提醒。

const TRAY_COOLDOWN_MS = 4000;

// 解析监听脚本的一行输出。
function parseTrayLine(line) {
  const raw = typeof line === "string" ? line.trim() : "";
  if (!raw) return null;
  const parts = raw.split("|");
  if (parts[0] === "tray") {
    return {
      channel: "tray",
      name: String(parts[1] || "").slice(0, 80),
      hash: String(parts[2] || "").slice(0, 40),
    };
  }
  if (parts[0] === "ready") return { channel: "ready", channels: parts[1] || "" };
  if (raw === "unavailable") return { channel: "unavailable" };
  return null;
}

// 状态机：比对每次采样，识别「静默 → 有消息」的跃迁。
// 用首次采样的 (name, hash) 作为静默态基线；任一变化即视为有消息态。
// 监听脚本已做多数投票稳定化，这里只负责闩锁与冷却，避免重复提醒。
function createTrayDetector(options) {
  const o = options || {};
  const cooldown = Number.isFinite(o.cooldownMs) ? o.cooldownMs : TRAY_COOLDOWN_MS;
  let baseline = null;
  let baselineName = "";
  let inMessageState = false;
  let lastTriggerAt = -Infinity;
  return {
    // 接收一次采样（parseTrayLine 的事件对象或哈希字符串），返回 true 表示
    // 发生了「新消息」跃迁（应触发走马灯）。
    sample(event, now) {
      const isObj = event && typeof event === "object";
      const h = isObj ? String(event.hash == null ? "" : event.hash) : String(event == null ? "" : event);
      if (!h) return false;
      const name = isObj ? String(event.name == null ? "" : event.name) : "";
      const t = Number.isFinite(now) ? now : Date.now();
      if (baseline === null) { baseline = h; baselineName = name; return false; }
      const messageState = h !== baseline || (!!name && name !== baselineName);
      if (!messageState) {
        // 图标恢复静默态：解除闩锁，允许下次再次提醒。
        inMessageState = false;
        return false;
      }
      if (inMessageState) return false;
      inMessageState = true;
      if (t - lastTriggerAt < cooldown) return false;
      lastTriggerAt = t;
      return true;
    },
    reset() { baseline = null; baselineName = ""; inMessageState = false; lastTriggerAt = -Infinity; },
    state() { return { baseline, baselineName, inMessageState, lastTriggerAt }; },
  };
}

module.exports = { TRAY_COOLDOWN_MS, parseTrayLine, createTrayDetector };
