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
  });
}

function checksumFor(text, name) {
  const target = String(name || "");
  for (const line of String(text || "").split(/\r?\n/)) {
    const match = /^\s*([a-fA-F0-9]{64})\s+\*?(.+?)\s*$/.exec(line);
    if (match && match[2].replace(/^\.\//, "").trim() === target) return match[1].toLowerCase();
  }
  return "";
}

function isTrustedSetupURL(url) {
  const text = String(url || "");
  if (!text.startsWith("https://")) return false;
  for (const repo of TRUSTED_REPOSITORIES) {
    if (!text.startsWith(`${repo}/releases/download/`)) continue;
    return SETUP_NAME.test(text.slice(text.lastIndexOf("/") + 1));
  }
  return false;
}

function downloadPaths(tempRoot, version, suffix) {
  const tag = strictVersion(version);
  if (!tag) return null;
  const dir = path.join(tempRoot, `tangli-silent-${tag}-${suffix}`);
  return Object.freeze({
    dir,
    setup: path.join(dir, "setup.exe"),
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
  normalizeVersion,
  strictVersion,
  trustedRepository,
  latestReleaseApiURL,
  setupDownload,
  checksumFor,
  isTrustedSetupURL,
  downloadPaths,
  writeStatus,
};
