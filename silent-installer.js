"use strict";

// 静默安装流程的纯函数：下载 URL / 校验和 / 安装参数的白名单构造。
// 所有外部输入（版本号、仓库、文件名）都必须经过严格校验，
// 因为下载物是可执行安装包，任何拼接都必须锁定在受信任仓库内。

const path = require("node:path");

const TRUSTED_REPOSITORIES = Object.freeze([
  "https://github.com/djl1359/tangli",
  "https://github.com/devin2255/tangli",
]);

const SETUP_NAME = /^Tangli-v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)-Setup\.exe$/;
// 增量升级包：仅替换 app.asar 与 unpacked/dock，校验见 SHA256SUMS-Upgrade-v<版本>.txt。
const UPGRADE_NAME = /^Tangli-v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)-CustomUpgrade-Setup\.exe$/;

function normalizeVersion(value) {
  return String(value == null ? "" : value).trim().replace(/^v/i, "");
}

function strictVersion(value) {
  const text = normalizeVersion(value);
  return /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(text) ? text : "";
}

function trustedRepository(value, allowed = TRUSTED_REPOSITORIES) {
  const base = String(value || "").replace(/\/+$/, "");
  return allowed.includes(base) ? base : "";
}

// GitHub REST API 的 Release 路径是 /repos/{owner}/{repo}/releases/latest。
// 直接把 https://github.com 替换成 https://api.github.com 会得到 404，
// 因此这里从白名单仓库重建，绝不拼接任意输入。
function latestReleaseApiURL(repository, allowed = TRUSTED_REPOSITORIES) {
  const repo = trustedRepository(repository, allowed);
  const match = /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/.exec(repo);
  if (!match) return "";
  return `https://api.github.com/repos/${match[1]}/${match[2]}/releases/latest`;
}

// 由已校验的版本号与仓库重建 Setup.exe 下载地址；不信任传入的完整 URL。
function setupDownload(repository, version, flavor = "custom") {
  const repo = trustedRepository(repository);
  const tag = strictVersion(version);
  if (!repo || !tag) return null;
  const name = `Tangli-v${tag}-Setup.exe`;
  return Object.freeze({
    repository: repo,
    version: tag,
    name,
    url: `${repo}/releases/download/v${tag}/${name}`,
    checksumURL: `${repo}/releases/download/v${tag}/SHA256SUMS.txt`,
    releaseURL: `${repo}/releases/tag/v${tag}`,
    flavor: flavor === "original" ? "original" : "custom",
    kind: "full-setup",
  });
}

// 定制版增量升级包：同一受信任 Release 下的小体积 NSIS 升级包。
function customUpgradeDownload(repository, version) {
  const repo = trustedRepository(repository);
  const tag = strictVersion(version);
  if (!repo || !tag) return null;
  const name = `Tangli-v${tag}-CustomUpgrade-Setup.exe`;
  return Object.freeze({
    repository: repo,
    version: tag,
    name,
    url: `${repo}/releases/download/v${tag}/${name}`,
    checksumURL: `${repo}/releases/download/v${tag}/SHA256SUMS-Upgrade-v${tag}.txt`,
    releaseURL: `${repo}/releases/tag/v${tag}`,
    flavor: "custom",
    kind: "custom-upgrade",
  });
}

// 更新顺序：定制版优先增量包，缺失或校验失败再回退完整安装版；原版永不生成安装目标。
function installerPlans(repository, version, { target = "custom", preferIncremental = true } = {}) {
  const full = setupDownload(repository, version, target === "original" ? "original" : "custom");
  if (!full) return Object.freeze([]);
  const incremental = preferIncremental !== false && target !== "original"
    ? customUpgradeDownload(repository, version) : null;
  return Object.freeze(incremental ? [incremental, full] : [full]);
}

function checksumFor(text, name) {
  const target = String(name || "");
  for (const line of String(text || "").split(/\r?\n/)) {
    const match = /^\s*([a-fA-F0-9]{64})\s+\*?(.+?)\s*$/.exec(line);
    if (match && match[2].replace(/^\.\//, "").trim() === target) return match[1].toLowerCase();
  }
  return "";
}

function isTrustedAssetURL(url, namePattern) {
  const text = String(url || "");
  if (!text.startsWith("https://")) return false;
  for (const repo of TRUSTED_REPOSITORIES) {
    if (!text.startsWith(`${repo}/releases/download/`)) continue;
    return namePattern.test(text.slice(text.lastIndexOf("/") + 1));
  }
  return false;
}

function isTrustedSetupURL(url) {
  return isTrustedAssetURL(url, SETUP_NAME);
}

function isTrustedUpgradeURL(url) {
  return isTrustedAssetURL(url, UPGRADE_NAME);
}

function isTrustedInstallerURL(url) {
  return isTrustedSetupURL(url) || isTrustedUpgradeURL(url);
}

// 增量包由 NSIS 模板按 /TANGLI_INSTALL_DIR 定位安装目录，必须与助手探测的目录一致。
function silentInstallerArgs(sourceName, installDir) {
  const args = ["/S"];
  if (UPGRADE_NAME.test(String(sourceName || ""))) {
    const dir = String(installDir || "").trim();
    if (!dir) throw new Error("缺少安装目录");
    args.push(`/TANGLI_INSTALL_DIR="${dir}"`);
  }
  return Object.freeze(args);
}

function downloadPaths(tempRoot, version, suffix) {
  const tag = strictVersion(version);
  if (!tag) return null;
  const dir = path.join(tempRoot, `tangli-silent-${tag}-${suffix}`);
  const installer = path.join(dir, "setup.exe");
  return Object.freeze({
    dir,
    setup: installer,
    installer,
    checksum: path.join(dir, "SHA256SUMS.txt"),
    helper: path.join(dir, "silent-install.ps1"),
    status: path.join(dir, "install-status.json"),
    handoff: path.join(dir, `handoff-${suffix}.txt`),
    cancel: path.join(dir, `cancel-${suffix}.txt`),
    commit: path.join(dir, `commit-${suffix}.txt`),
  });
}

function writeStatus(file, status, extra = {}) {
  const payload = JSON.stringify({ status, at: new Date().toISOString(), ...extra });
  require("node:fs").writeFileSync(file, payload, "utf8");
}

module.exports = {
  TRUSTED_REPOSITORIES,
  SETUP_NAME,
  UPGRADE_NAME,
  normalizeVersion,
  strictVersion,
  trustedRepository,
  latestReleaseApiURL,
  setupDownload,
  customUpgradeDownload,
  installerPlans,
  checksumFor,
  isTrustedSetupURL,
  isTrustedUpgradeURL,
  isTrustedInstallerURL,
  silentInstallerArgs,
  downloadPaths,
  writeStatus,
};
