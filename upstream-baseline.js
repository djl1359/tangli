"use strict";

// 官方原版基线版本的权威读取与回退逻辑。
//
// 背景：检查更新窗口与池塘设置面板都要展示「官方原版版本」。正确来源是
// .local-sync/state.json 的 baseline.version（本地已同步的官方基线）。
// 该文件是开发期工具产物，不在 electron-builder 的 files 白名单内——安装版
// 运行时读不到它。此前两处读取失败后都错误地回退到「定制版版本号」，导致
// 安装版显示「官方原版 1.4.16」这种明显错误。
//
// 本模块把回退策略收敛为一处：
//   1. 优先读取 state.json 的 baseline.version（源码运行、开发态）；
//   2. 读不到时使用随包发布的固定基线常量 FALLBACK_BASELINE（安装态）；
//   3. 绝不回退到定制版版本号——那是两条不同的版本线。
//
// 纯函数、无副作用，便于单元测试与 Electron 烟测。

const fs = require("node:fs");
const path = require("node:path");

// 随包发布的权威基线：与 .local-sync/state.json 的 baseline.version 保持一致。
// 标记行供 tools/local-sync.cjs 在 --apply / rebase 成功后自动改写，勿手动改动格式。
// BEGIN BASELINE MANIFEST
const FALLBACK_BASELINE = Object.freeze({ version: "1.4.1", tag: "v1.4.1" });
// END BASELINE MANIFEST

function normalizeVersion(value) {
  return String(value == null ? "" : value).trim().replace(/^v/i, "");
}

function strictVersion(value) {
  const text = normalizeVersion(value);
  return /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(text) ? text : "";
}

// 从 state.json 文本中解析基线版本；无效格式返回空串。
function parseBaseline(text) {
  try {
    const state = JSON.parse(text);
    return strictVersion(state && state.baseline && state.baseline.version);
  } catch (_) {
    return "";
  }
}

// 从磁盘读取基线；filePath 缺省为项目内的 .local-sync/state.json。
function readBaseline(filePath) {
  const target = filePath || path.join(__dirname, ".local-sync", "state.json");
  try {
    return parseBaseline(fs.readFileSync(target, "utf8")) || FALLBACK_BASELINE.version;
  } catch (_) {
    return FALLBACK_BASELINE.version;
  }
}

// 统一的回退：传入任何来源的候选值，只用严格版本号；否则用随包基线。
// 关键约束：localVersion（定制版号）永远不能作为官方原版基线。
function resolveBaseline(candidate, localVersion) {
  const clean = strictVersion(candidate);
  if (clean) return clean;
  return FALLBACK_BASELINE.version; // 显式忽略 localVersion，防止串线
}

module.exports = {
  FALLBACK_BASELINE,
  normalizeVersion,
  strictVersion,
  parseBaseline,
  readBaseline,
  resolveBaseline,
};
