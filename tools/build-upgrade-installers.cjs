"use strict";

// 把「原版升级补丁」的 stage 内容编译为两类真正的 NSIS 安装版升级包：
//   Tangli-v<版本>-OriginalUpgrade-Setup.exe  官方原版安装版 → 定制版
//   Tangli-v<版本>-CustomUpgrade-Setup.exe    已有定制版 → 新版定制版（增量）
//
// 前置：node tools/build-original-patch.cjs [基线版本] 生成 dist/patch-base-<基线>-v<版本>
// 用法：node tools/build-upgrade-installers.cjs [基线版本，默认 1.4.0] [--force]
// 产物还会生成 dist/SHA256SUMS-Upgrade-v<版本>.txt 供 Release 上传。
//
// 从下一个版本起，这两个 exe 与完整安装版、便携版、zip 补丁一同发布。

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const { NsisTargetOptions, NSIS_PATH } = require("app-builder-lib/out/targets/nsis/nsisUtil");

const root = path.resolve(__dirname, "..");
const STRICT_VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function strictVersion(value) {
  const text = String(value == null ? "" : value).trim();
  return STRICT_VERSION.test(text) ? text : "";
}

// 纯函数：产物命名与路径规划，便于单测覆盖，不触碰磁盘。
function planUpgradeInstallers(version, baseVersion = "1.4.0", distDir = path.join(root, "dist")) {
  const v = strictVersion(version);
  const base = strictVersion(baseVersion);
  if (!v || !base) throw new Error("升级包版本无效");
  const stage = path.join(distDir, `patch-base-${base}-v${v}`);
  return Object.freeze({
    version: v,
    baseVersion: base,
    stage,
    outputs: Object.freeze([
      Object.freeze({ mode: "original", file: path.join(distDir, `Tangli-v${v}-OriginalUpgrade-Setup.exe`), name: `Tangli-v${v}-OriginalUpgrade-Setup.exe` }),
      Object.freeze({ mode: "custom", file: path.join(distDir, `Tangli-v${v}-CustomUpgrade-Setup.exe`), name: `Tangli-v${v}-CustomUpgrade-Setup.exe` }),
    ]),
    sumsFile: path.join(distDir, `SHA256SUMS-Upgrade-v${v}.txt`),
  });
}

function sha256(file) {
  const hash = crypto.createHash("sha256");
  hash.update(fs.readFileSync(file));
  return hash.digest("hex");
}

async function buildUpgradeInstallers({ baseVersion = "1.4.0", force = false } = {}) {
  if (process.platform !== "win32") throw new Error("安装版升级包必须在 Windows 上构建");
  const version = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version;
  const plan = planUpgradeInstallers(version, baseVersion);
  for (const file of [path.join(plan.stage, "payload", "app.asar"),
    path.join(plan.stage, "payload", "app.asar.unpacked", "dock", "index-worker.js"),
    path.join(plan.stage, "payload", "app.asar.unpacked", "dock", "native.js")]) {
    if (!fs.existsSync(file)) throw new Error(`缺少补丁 stage 文件：${file}，请先运行 tools/build-original-patch.cjs`);
  }
  for (const out of plan.outputs) {
    if (fs.existsSync(out.file)) {
      if (!force) throw new Error(`升级包已存在：${out.file}（如需重建请加 --force）`);
      fs.rmSync(out.file, { force: true });
    }
  }

  const script = path.join(root, "installer", "tangli-upgrade.nsi");
  const icon = path.join(root, "assets", "tangli-icon.ico");
  NsisTargetOptions.resolve({});
  const nsis = await NSIS_PATH();
  const compiler = path.join(nsis, "Bin", "makensis.exe");
  const built = [];
  for (const out of plan.outputs) {
    const args = ["/V2", "/WX", "/INPUTCHARSET", "UTF8", "/OUTPUTCHARSET", "UTF8",
      "/DTANGLI_SETUP=" + out.file,
      "/DTANGLI_VERSION=" + plan.version,
      "/DTANGLI_BASE_VERSION=" + plan.baseVersion,
      "/DTANGLI_PAYLOAD=" + plan.stage,
      "/DTANGLI_ICON=" + icon,
      ...(out.mode === "custom" ? ["/DTANGLI_MODE_CUSTOM"] : []),
      script];
    const result = spawnSync(compiler, args, {
      cwd: root, env: { ...process.env, NSISDIR: nsis },
      encoding: "utf8", windowsHide: true, maxBuffer: 4 * 1024 * 1024, timeout: 600000,
    });
    if (result.error || result.status !== 0) {
      throw new Error([`升级包构建失败（${out.mode}）`, result.stdout, result.stderr, result.error?.message]
        .filter(Boolean).join("\n").trim());
    }
    if (!fs.existsSync(out.file)) throw new Error(`升级包没有生成：${out.file}`);
    built.push({ mode: out.mode, name: out.name, size: fs.statSync(out.file).size, sha256: sha256(out.file) });
  }

  fs.writeFileSync(plan.sumsFile, built.map((b) => `${b.sha256}  ${b.name}\n`).join(""), "utf8");
  return { ok: true, version: plan.version, baseVersion: plan.baseVersion, stage: plan.stage,
    sums: path.relative(root, plan.sumsFile), installers: built };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const baseVersion = args.find((a) => !a.startsWith("--")) || "1.4.0";
  const force = args.includes("--force");
  buildUpgradeInstallers({ baseVersion, force })
    .then((result) => console.log(JSON.stringify(result, null, 2)))
    .catch((error) => { console.error(error.message); process.exitCode = 1; });
}

module.exports = { planUpgradeInstallers, buildUpgradeInstallers, strictVersion };
