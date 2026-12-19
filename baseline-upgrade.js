"use strict";

// 原版基础升级（官方基线三方合并）的纯函数模型。
//
// 背景：更新中心原本只把「原版最新版本」当作参考信息，因为直接安装原版
// Setup.exe 会用原版 app.asar 覆盖定制版，导致本地定制功能全部丢失。
// 现在提供另一条安全路径：当官方发布新版本时，把官方新版源码作为新的
// 上游基线，与「官方基线 / 本机定制」做三方合并，从而吸收官方改动的同时
// 保留定制功能。执行体是 tools/local-sync.cjs（下载 → 合并 → 备份 → 应用），
// 本模块只负责条件判定、参数构造、输出解析与结果文案，不触碰网络与磁盘。
//
// 关键边界：
//   1. 升级目标永远是「本地原版基础（基线）」，绝不生成原版 Setup 安装目标；
//   2. 版本号只接收严格 x.y.z，并且必须严格高于当前基线；
//   3. 只有具备源码工作区（local-sync.cjs + .local-sync/state.json）时才允许执行；
//   4. 应用合并后必须校验定制功能指纹，缺失即从备份回退。

const { parseVersion, compareVersions } = require("./updater");
const { strictVersion } = require("./upstream-baseline");
const { verifyMarkers } = require("./upgrade-verify");

const RESULT_PREFIX = "TANGLI_SYNC_RESULT:";

// 比较 newer > current；任一版本号非法时返回 false（宁可不升级，也不误判）。
function isNewerVersion(newer, current) {
  const a = parseVersion(newer), b = parseVersion(current);
  if (!a || !b) return false;
  try { return compareVersions(a.join("."), b.join(".")) > 0; }
  catch (_) { return false; }
}

// 依据「当前基线 / 网络最新版 / 运行环境」判定能否升级原版基础。
// environment: { hasLocalSync, hasState, baselineSource }
function assessUpgrade({ baseline, latest, environment = {} } = {}) {
  const current = strictVersion(baseline);
  const target = strictVersion(latest);
  const workspace = environment && environment.hasLocalSync === true && environment.hasState === true;
  const newer = current && target ? isNewerVersion(target, current) : false;

  let eligible = false;
  let reason = "";
  if (!current) reason = "本地原版基线版本无法识别";
  else if (!target) reason = "原版最新版本暂不可用";
  else if (!newer) reason = "原版基础已是最新";
  else if (!workspace) reason = "当前为安装版，缺少本地源码工作区与基线快照";
  else { eligible = true; reason = "可升级原版基础"; }

  return Object.freeze({
    eligible,
    reason,
    version: target,
    baseline: current,
    workspace,
    baselineSource: (environment && environment.baselineSource) || "manifest",
    label: eligible ? `升级原版基础到 v${target}` : "",
    // 供窗口提示区展示的文案：明确「三方合并」而非「覆盖安装原版」。
    notice: !newer ? "" : eligible
      ? `原版基础有新版本 v${target}：可一键下载官方源码做三方合并，升级前自动备份，升级后校验并保留全部定制功能；请勿用原版覆盖安装，否则本地定制功能将全部丢失。`
      : `原版基础有新版本 v${target}：当前为安装版，请在源码版工作区执行「升级原版基础」；请勿用原版覆盖安装，否则本地定制功能将全部丢失。`,
  });
}

// 构造 local-sync.cjs 的命令行参数（严格版本，不接受任意字符串拼接）。
function syncArgs(version, apply = false) {
  const v = strictVersion(version);
  if (!v) return null;
  return Object.freeze(["sync", "--version", v, "--json", ...(apply ? ["--apply"] : [])]);
}

// 解析 local-sync.cjs --json 输出的结构化结果行。
function parseSyncResult(stdout) {
  const lines = String(stdout || "").split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (!line.startsWith(RESULT_PREFIX)) continue;
    try {
      const value = JSON.parse(line.slice(RESULT_PREFIX.length));
      return value && typeof value === "object" ? Object.freeze(value) : null;
    } catch (_) { return null; }
  }
  return null;
}

// 合并后校验定制功能指纹；contents 为若干关键源码文件的内容字符串数组。
function verifyCustomFeatures(contents) {
  const text = (Array.isArray(contents) ? contents : [contents]).join("\n");
  return verifyMarkers(text);
}

// 构造交给渲染层的升级结果（含可展示文案）。
function buildUpgradeResult({ version, baseline, backup, report, verified, conflicts = 0 }) {
  const v = strictVersion(version);
  const ok = !!v && !!verified && verified.ok === true;
  return Object.freeze({
    ok,
    version: v,
    baseline: strictVersion(baseline),
    backup: String(backup || ""),
    report: String(report || ""),
    conflicts: Number(conflicts) || 0,
    missing: verified && Array.isArray(verified.missing) ? verified.missing.slice() : [],
    headline: ok ? "原版基础升级完成" : "原版基础升级未完成",
    message: ok
      ? `已把官方基线从 v${strictVersion(baseline)} 合并升级到 v${v}；6 项定制功能校验全部通过，本地定制功能完整保留。`
      : "升级后定制功能校验未通过，已自动从升级前备份回退，本地定制功能未受影响。",
  });
}

module.exports = {
  RESULT_PREFIX,
  isNewerVersion,
  assessUpgrade,
  syncArgs,
  parseSyncResult,
  verifyCustomFeatures,
  buildUpgradeResult,
};
