"use strict";

// 微信提醒设置（纯函数）。独立于通知走马灯的通用设置：
//   enabled: 是否启用微信任务栏提醒（A 层，默认开）
//   detail:  是否读取会话名与未读数（B 层 UIA，默认关——需临时改微信进程内存，有风险）
// 即使 enabled 为 true，也受 noticeSettings.sources.wechat 总开关约束。

const DEFAULT_SETTINGS = Object.freeze({ enabled: true, detail: false });

function normalizeSettings(input) {
  const raw = input && typeof input === "object" ? input : {};
  return Object.freeze({
    enabled: raw.enabled !== false,
    detail: raw.detail === true,
  });
}

function publicSettings(settings) {
  const cfg = normalizeSettings(settings);
  return { enabled: cfg.enabled, detail: cfg.detail };
}

module.exports = { DEFAULT_SETTINGS, normalizeSettings, publicSettings };
