"use strict";

// 安装版更新的下载与校验：定制版优先增量包（CustomUpgrade-Setup.exe，
// 校验见 SHA256SUMS-Upgrade-v<版本>.txt），缺失或校验失败时自动回退完整
// Setup.exe（SHA256SUMS.txt）。所有下载地址、文件名与校验和均由
// silent-installer.js 从受信任仓库与严格版本号重建，不接受外部完整 URL。

const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const { installerPlans, isTrustedInstallerURL, checksumFor, downloadPaths } = require("./silent-installer");

const MAX_INSTALLER_BYTES = 700 * 1024 * 1024;
const INSTALL_TIMEOUT_MS = 15 * 60 * 1000;

async function cleanupPaths(paths) {
  for (const file of [paths.installer, paths.checksum]) await fs.promises.unlink(file).catch(() => {});
  await fs.promises.rmdir(paths.dir).catch(() => {});
}

async function fetchVerifiedInstaller({
  fetch,
  repository,
  version,
  target = "custom",
  preferIncremental = true,
  tempRoot = os.tmpdir(),
  emit = () => {},
  onError = () => {},
  timeoutMs = INSTALL_TIMEOUT_MS,
}) {
  const plans = installerPlans(repository, version, { target, preferIncremental });
  if (!plans.length) throw new Error("更新地址不受信任，已停止");

  const errors = [];
  for (let index = 0; index < plans.length; index++) {
    const plan = plans[index];
    const label = plan.kind === "custom-upgrade" ? "增量更新包" : "完整安装包";
    if (!isTrustedInstallerURL(plan.url)) {
      errors.push(new Error("更新地址不受信任，已停止"));
      continue;
    }
    const suffix = crypto.randomBytes(6).toString("hex");
    const paths = downloadPaths(tempRoot, plan.version, suffix);
    await fs.promises.mkdir(paths.dir, { recursive: true });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    if (timer.unref) timer.unref();
    try {
      emit(0, `正在下载${label}…`);
      for (const [url, dest] of [[plan.url, paths.installer], [plan.checksumURL, paths.checksum]]) {
        const response = await fetch(url, { headers: { "User-Agent": "Tangli-UpdateCenter" }, signal: controller.signal });
        if (!response.ok) throw new Error(`下载${label}失败（HTTP ${response.status}）`);
        if (!response.body) throw new Error("下载内容为空");
        const file = await fs.promises.open(dest, "wx");
        const reader = response.body.getReader();
        let received = 0;
        const total = Number(response.headers.get("content-length") || 0);
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            received += value.length;
            if (received > MAX_INSTALLER_BYTES) throw new Error("安装包过大");
            await file.write(Buffer.from(value));
            if (dest === paths.installer && total) emit(Math.min(99, Math.floor(received * 100 / total)), `正在下载${label}…`);
          }
        } finally { await reader.cancel().catch(() => {}); await file.close(); }
      }
      const sums = await fs.promises.readFile(paths.checksum, "utf8");
      const expected = checksumFor(sums, plan.name);
      if (!/^[a-fA-F0-9]{64}$/.test(expected)) throw new Error(`校验文件缺少${label}哈希`);
      emit(100, `正在校验${label}…`);
      const hash = crypto.createHash("sha256");
      for await (const chunk of fs.createReadStream(paths.installer)) hash.update(chunk);
      if (hash.digest("hex") !== expected) throw new Error(`${label}校验失败，已停止安装`);
      const head = Buffer.alloc(2);
      const fd = fs.openSync(paths.installer, "r");
      try { fs.readSync(fd, head, 0, 2, 0); } finally { fs.closeSync(fd); }
      if (head.toString("ascii") !== "MZ") throw new Error(`${label}不是有效的 Windows 程序`);
      return { paths, plan, sha256: expected };
    } catch (error) {
      errors.push(error);
      onError(error);
      if (index + 1 < plans.length) emit(0, `${label}不可用，正在改用完整安装包…`);
      await cleanupPaths(paths);
    } finally { clearTimeout(timer); }
  }
  throw errors[errors.length - 1] || new Error("没有可用的更新安装包");
}

module.exports = { MAX_INSTALLER_BYTES, fetchVerifiedInstaller };
