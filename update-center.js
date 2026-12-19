"use strict";

// 更新中心弹窗的纯函数模型构造器。
// 设计要点：
//   1. 同时展示四个版本：当前定制版 / 定制版最新版 / 当前原版基线 / 原版最新版；
//   2. 仅「定制版最新版」可点击 → 触发自动下载 + 静默安装（由主进程执行）；
//   3. 「原版最新版本」仅作参考，绝不可一键安装：安装原版会用原版 app.asar 覆盖本地定制功能；
//   4. 保留「原版完整说明」「定制版完整说明」两个纯跳转按钮；
//   5. 所有逻辑无副作用、不触碰网络与进程，便于单元测试。

const { parseVersion, compareVersions } = require("./updater");
const { assessUpgrade } = require("./baseline-upgrade");

const DEFAULT_CONFIG = Object.freeze({
  original: Object.freeze({
    version: "1.4.1",
    repository: "https://github.com/devin2255/tangli",
  }),
  custom: Object.freeze({
    repository: "https://github.com/djl1359/tangli",
  }),
});

function normalizeVersion(value) {
  return String(value == null ? "" : value).trim().replace(/^v/i, "");
}

function parseTag(release) {
  if (!release || typeof release !== "object") return "";
  const raw = release.tag_name ?? release.tag ?? release.name ?? "";
  return normalizeVersion(String(raw).trim().split(/\s+/)[0]);
}

// 比较是否 newer > current；版本号非法时返回 null（不触发更新）。
function isNewer(newer, current) {
  const a = parseVersion(newer), b = parseVersion(current);
  if (!a || !b) return null;
  try { return compareVersions(a.join("."), b.join(".")) > 0; }
  catch (_) { return null; }
}

function releaseTagURL(repository, version) {
  const base = String(repository || "").replace(/\/+$/, "");
  const tag = normalizeVersion(version);
  return tag ? `${base}/releases/tag/v${tag}` : `${base}/releases`;
}

// GitHub 的固定重定向路由，始终指向该仓库最新一个 Release 的说明页。
// 用于网络版本查询失败时兜底：即便读不到最新版本号，「完整说明」仍打开最新版说明。
function latestReleaseURL(repository) {
  const base = String(repository || "").replace(/\/+$/, "");
  return `${base}/releases/latest`;
}

function notesURL(repository, version, available) {
  return available && normalizeVersion(version) ? releaseTagURL(repository, version) : latestReleaseURL(repository);
}

// GitHub Release 中安装包资产名遵循 Tangli-v<version>-Setup.exe。
function setupAssetName(version, flavor = "custom") {
  const tag = normalizeVersion(version);
  if (!tag) return "";
  return flavor === "original" ? `Tangli-v${tag}-Setup.exe` : `Tangli-v${tag}-Setup.exe`;
}

function setupAssetURL(repository, version, flavor = "custom") {
  const base = String(repository || "").replace(/\/+$/, "");
  const name = setupAssetName(version, flavor);
  if (!base || !name) return "";
  return `${base}/releases/download/v${normalizeVersion(version)}/${name}`;
}

function findSetupAsset(release, version, flavor = "custom") {
  const name = setupAssetName(version, flavor);
  const assets = release && Array.isArray(release.assets) ? release.assets : [];
  return assets.find((asset) => asset && asset.name === name) || null;
}

// 解析 SHA256SUMS.txt 中某一行的哈希（格式：<64hex>  <文件名>）。
function parseSha256Sums(text, fileName) {
  const target = String(fileName || "");
  const lines = String(text || "").split(/\r?\n/);
  for (const line of lines) {
    const match = /^\s*([a-fA-F0-9]{64})\s+\*?(.+?)\s*$/.exec(line);
    if (!match) continue;
    const name = match[2].replace(/^\.\//, "").trim();
    if (name === target || name.endsWith("/" + target)) return match[1].toLowerCase();
  }
  return "";
}

const ROWS = Object.freeze({
  current: "current",
  customLatest: "customLatest",
  originalCurrent: "originalCurrent",
  originalLatest: "originalLatest",
});

function buildUpdateCenterModel({
  customVersion,
  customLatest,
  originalBaseline,
  originalLatest,
  config = DEFAULT_CONFIG,
  customRelease = null,
  originalRelease = null,
  // 由主进程注入的本地源码工作区探测结果，用于判定能否升级原版基础。
  baselineEnvironment = {},
} = {}) {
  const custom = normalizeVersion(customVersion);
  if (!custom) throw new Error("缺少定制版当前版本号");

  const customRepo = (config.custom && config.custom.repository) || DEFAULT_CONFIG.custom.repository;
  const originalRepo = (config.original && config.original.repository) || DEFAULT_CONFIG.original.repository;
  const fallbackOriginal = normalizeVersion(config.original && config.original.version) || DEFAULT_CONFIG.original.version;

  // 两条「最新版」信息只来自网络（由主进程 fetchReleaseInfo 注入）。
  // 网络查询失败时传空值：显示「—」并标记不可用，绝不用本地版本号或配置常量伪装成最新版。
  const customLatestAvailable = normalizeVersion(customLatest) !== "";
  const originalLatestAvailable = normalizeVersion(originalLatest) !== "";
  const customLatestV = customLatestAvailable ? normalizeVersion(customLatest) : "—";
  const originalLatestV = originalLatestAvailable ? normalizeVersion(originalLatest) : "—";
  const originalCurrentV = normalizeVersion(originalBaseline) || fallbackOriginal;

  const customUpdatable = customLatestAvailable && isNewer(customLatestV, custom) === true;
  const originalUpdatable = originalLatestAvailable && isNewer(originalLatestV, originalCurrentV) === true;

  // 原版基础升级：源码工作区走「官方新版源码三方合并」；安装版走「下载并安装
  // 已合并新原版基础的定制版升级包」。两条路径都保留定制功能，且都绝不复用
  // 「安装原版 Setup.exe 覆盖」。
  // 最新定制版 Release 的说明里用 <!-- tangli-baseline: x.y.z --> 声明其包含的原版基础。
  const upgrade = assessUpgrade({
    baseline: originalCurrentV,
    latest: originalLatestAvailable ? originalLatestV : "",
    environment: baselineEnvironment,
    customVersion: custom,
    customLatest: customLatestAvailable ? customLatestV : "",
    customBaseline: (customRelease && customRelease.baseline) || "",
  });
  const baselineUpgradable = upgrade.eligible;
  const baselineUpgrade = Object.freeze({
    target: "baseline",
    version: upgrade.version,
    baseline: upgrade.baseline,
    eligible: upgrade.eligible,
    reason: upgrade.reason,
    label: upgrade.label,
    workspace: upgrade.workspace,
    baselineSource: upgrade.baselineSource,
    mode: upgrade.mode,
    packageVersion: upgrade.packageVersion,
  });

  const warnings = [];
  if (!customLatestAvailable) warnings.push("定制版版本查询失败");
  if (!originalLatestAvailable) warnings.push("原版版本查询失败");

  // 原版最新版本仅作信息展示，永不提供一键安装：安装原版 Setup.exe 会用原版
  // app.asar 覆盖定制版，造成本地定制功能全部丢失。只有定制版最新版可点击更新。
  const rows = [
    { key: ROWS.current, label: "当前版本（定制版）：", value: custom, clickable: false },
    { key: ROWS.customLatest, label: "当前最新版本（定制版）：", value: customLatestV,
      clickable: customUpdatable, target: customUpdatable ? "custom" : null,
      unavailable: !customLatestAvailable },
    { key: ROWS.originalCurrent, label: "当前原版版本：", value: originalCurrentV, clickable: false },
    { key: ROWS.originalLatest, label: "原版最新版本：", value: originalLatestV,
      clickable: false, target: null, referenceOnly: true, unavailable: !originalLatestAvailable,
      upgradeAvailable: baselineUpgradable },
  ];

  // 两个「完整说明」始终指向各自仓库的最新版说明：查询成功用精确 tag，失败用 /releases/latest。
  const buttons = [
    { label: "原版完整说明", url: notesURL(originalRepo, originalLatestV, originalLatestAvailable), target: "notes-original" },
    { label: "定制版完整说明", url: notesURL(customRepo, customLatestV, customLatestAvailable), target: "notes-custom" },
  ];

  // 可执行的动作：原版基础升级（源码工作区三方合并 / 安装版定制升级包），不是安装原版 Setup.exe。
  const actions = [Object.freeze({
    label: upgrade.label,
    target: "baseline",
    enabled: baselineUpgradable,
    reason: upgrade.reason,
    mode: upgrade.mode,
  })];

  // 仅生成定制版安装目标；原版永不进入安装目标，从源头阻断覆盖定制版。
  const installTargets = {};
  if (customUpdatable) {
    installTargets.custom = {
      version: customLatestV,
      name: setupAssetName(customLatestV, "custom"),
      url: setupAssetURL(customRepo, customLatestV, "custom"),
      releaseURL: releaseTagURL(customRepo, customLatestV),
      asset: findSetupAsset(customRelease, customLatestV, "custom"),
    };
  }

  return Object.freeze({
    upToDate: !customUpdatable,
    customUpdatable,
    // 原版是否更新仅用于提示文案，不驱动任何安装行为。
    originalUpdatable,
    // 原版基础升级（三方合并）与「安装原版覆盖」是两条不同路径。
    baselineUpgradable,
    baselineUpgrade,
    actions: Object.freeze(actions),
    // 原版一键安装已禁用：安装原版会覆盖本地定制功能。
    originalInstallDisabled: true,
    originalNotice: originalUpdatable ? upgrade.notice : "",
    versions: Object.freeze({
      custom, customLatest: customLatestV, originalCurrent: originalCurrentV, originalLatest: originalLatestV,
    }),
    rows: Object.freeze(rows.map((row) => Object.freeze(row))),
    buttons: Object.freeze(buttons.map((button) => Object.freeze(button))),
    customLatestAvailable,
    originalLatestAvailable,
    warnings: Object.freeze(warnings),
    installTargets: Object.freeze(installTargets),
    title: customUpdatable ? "发现新版本" : "当前已是最新版本",
  });
}

module.exports = {
  DEFAULT_CONFIG,
  ROWS,
  normalizeVersion,
  parseTag,
  isNewer,
  releaseTagURL,
  latestReleaseURL,
  notesURL,
  setupAssetName,
  setupAssetURL,
  findSetupAsset,
  parseSha256Sums,
  buildUpdateCenterModel,
};
