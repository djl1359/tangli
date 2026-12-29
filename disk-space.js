"use strict";

// 更新前磁盘空间预检：安装包下载 + 解压/替换所需的临时空间。
// 便携版单文件自解压程序每次启动会向 %TEMP% 解压约 600 MB，因此必须预留更大余量。

const fs = require("node:fs");
const path = require("node:path");
const MB = 1024 * 1024;

const MODE_ESTIMATES = Object.freeze({
  "custom-upgrade": Object.freeze({ download: 120 * MB, expand: 300 * MB }),
  "full-setup": Object.freeze({ download: 190 * MB, expand: 400 * MB }),
  "portable-delta": Object.freeze({ download: 60 * MB, expand: 700 * MB }),
  "portable-full": Object.freeze({ download: 180 * MB, expand: 700 * MB }),
});

function estimateUpdateBytes(mode = "full-setup", downloadBytes = 0) {
  const base = MODE_ESTIMATES[mode] || MODE_ESTIMATES["full-setup"];
  const download = Math.max(base.download, Math.max(0, Number(downloadBytes) || 0));
  const expand = base.expand;
  return Object.freeze({ download, expand, total: download + expand });
}

function nearestExisting(file, fsApi = fs) {
  let dir = String(file || "");
  if (!dir) return "";
  try {   if (fsApi.statSync(dir).isFile()) dir = path.dirname(dir); } catch (_) { /* continue upward */ }
  while (dir) {
    try { if (fsApi.statSync(dir).isDirectory()) return dir; } catch (_) { /* continue upward */ }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return "";
}

// 返回每个目标所在卷的可用空间与所需空间；任一卷不足即 ok=false。
// 无法探测的路径（例如未安装时不存在的应用目录）会被跳过，不阻断更新。
async function checkDiskSpace(targets, requiredBytes, statfs = fs.promises.statfs) {
  const required = Math.max(0, Number(requiredBytes) || 0);
  const seen = new Set();
  const checks = [];
  for (const target of Array.isArray(targets) ? targets : [targets]) {
    const dir = nearestExisting(target);
    if (!dir || seen.has(dir)) continue;
    seen.add(dir);
    try {
      const stat = await statfs(dir);
      const free = Number(stat.bavail ?? stat.bfree) * Number(stat.bsize);
      if (!Number.isFinite(free) || free < 0) continue;
      checks.push({ path: dir, free, required });
    } catch (_) { /* 无法探测的卷不阻断更新 */ }
  }
  return Object.freeze({ ok: checks.every((item) => item.free >= item.required), required, checks: Object.freeze(checks) });
}

function formatShortSize(bytes) {
  return `${(Number(bytes) / 1024 ** 3).toFixed(1)} GB`;
}

function diskSpaceErrorMessage(result) {
  const worst = result.checks.filter((item) => item.free < item.required)
    .sort((a, b) => a.free - b.free)[0];
  if (!worst) return "磁盘可用空间不足，请清理磁盘后重试。";
  return `磁盘可用空间不足（${worst.path} 剩余 ${formatShortSize(worst.free)}，本次更新至少需要 ${formatShortSize(worst.required)}），请清理磁盘后重试。`;
}

module.exports = {
  MODE_ESTIMATES,
  estimateUpdateBytes,
  nearestExisting,
  checkDiskSpace,
  formatShortSize,
  diskSpaceErrorMessage,
};
