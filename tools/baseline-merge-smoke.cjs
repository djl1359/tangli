"use strict";

// Real end-to-end check of the "upgrade local upstream baseline" merge in an
// isolated copy of the source workspace. Verifies that tools/local-sync.cjs can
// apply the official v1.4.1 three-way merge, keep every customized feature,
// sync the shipped baseline constant, and roll back via restore on demand.

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { verifyCustomFeatures } = require("../baseline-upgrade");
const { compareVersions } = require("../updater");

const root = path.resolve(__dirname, "..");
const work = path.join(fs.realpathSync(os.tmpdir()), "tangli-baseline-merge-smoke");
const resultFile = path.join(root, "dist", "baseline-merge-smoke.json");
const PREFIX = "TANGLI_SYNC_RESULT:";
const SKIP_TOP = new Set(["node_modules", ".git", "dist", ".local-sync", ".workbuddy", ".multiscreen-review"]);
const FEATURE_FILES = ["main.js", "update-center.js", "web/index.html", "web/ui.js", "notice-settings.js", "wechat-notify.js"];

function prepare() {
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  fs.mkdirSync(work, { recursive: true });
  fs.cpSync(root, work, {
    recursive: true,
    filter: (src) => {
      const rel = path.relative(root, src);
      if (!rel) return true;
      return !SKIP_TOP.has(rel.split(path.sep)[0]);
    },
  });
  fs.mkdirSync(path.join(work, ".local-sync"), { recursive: true });
  // 隔离工作区模拟「源码仍是旧基线 v1.4.0 的 1.4.20 定制版」状态：
  //   1. 把 state.json 与随包常量重置回 1.4.0；
  //   2. 官方 v1.4.1 改动的文件从最近一次真实升级备份回滚（没有备份时回滚到基线快照），
  //      并删除 v1.4.1 才新增的文件，避免「本地已是 1.4.1」造成假冲突。
  const state = JSON.parse(fs.readFileSync(path.join(root, ".local-sync", "state.json"), "utf8"));
  state.baseline = { version: "1.4.0", tag: "v1.4.0", path: ".local-sync/baseline-v1.4.0",
    source: "https://github.com/devin2255/tangli", capturedAt: new Date().toISOString() };
  state.history = [];
  fs.writeFileSync(path.join(work, ".local-sync", "state.json"), JSON.stringify(state, null, 2) + "\n", "utf8");
  const manifestPath = path.join(work, "upstream-baseline.js");
  fs.writeFileSync(manifestPath, fs.readFileSync(manifestPath, "utf8").replace(
    /(const FALLBACK_BASELINE = Object\.freeze\(\{ version: ")[^"]+(", tag: ")[^"]+(" \}\);)/,
    '$11.4.0$2v1.4.0$3'), "utf8");
  const baseDir = path.join(root, ".local-sync", "baseline-v1.4.0");
  fs.cpSync(baseDir, path.join(work, ".local-sync", "baseline-v1.4.0"), { recursive: true });
  const backupsRoot = path.join(root, ".local-sync", "backups");
  const backupName = fs.existsSync(backupsRoot)
    ? fs.readdirSync(backupsRoot).filter((n) => n.startsWith("pre-sync-")).sort().pop() : "";
  const backupDir = backupName ? path.join(backupsRoot, backupName) : "";
  const OFFICIAL_CHANGED = ["README.md", "dock/native/preview.cs", "docs/downloads/chart.svg",
    "docs/downloads/history.json", "gift-site/README.md", "gift-site/index.html",
    "gift-worker/pages-gateway.mjs", "package-lock.json", "package.json", "tools/gift-preview.cjs",
    "web/gift-link.js"];
  for (const rel of OFFICIAL_CHANGED) {
    const from = backupDir && fs.existsSync(path.join(backupDir, rel))
      ? path.join(backupDir, rel) : path.join(baseDir, rel);
    if (fs.existsSync(from)) fs.copyFileSync(from, path.join(work, rel));
  }
  for (const rel of ["docs/releases/v1.4.1.md", "gift-site/download.html"]) {
    fs.rmSync(path.join(work, rel), { force: true });
  }
  // 优先复用本机已下载的官方源码包，避免烟测重复下载 80MB。
  const candidates = [
    process.env.TANGLI_OFFICIAL_ARCHIVE,
    path.join(os.tmpdir(), "tangli-official-1.4.1-full.zip"),
    path.join(os.tmpdir(), "tangli-official-1.4.1.zip"),
  ].filter(Boolean);
  archive = candidates.find((p) => fs.existsSync(p) && fs.statSync(p).size > 1024 * 1024) || "";
}

let archive = "";

function cli(args) {
  const full = args[0] === "sync" && archive ? [...args, "--archive", archive] : args;
  const r = spawnSync(process.execPath, [path.join(work, "tools", "local-sync.cjs"), ...full], {
    cwd: work, encoding: "utf8", timeout: 600000, maxBuffer: 64 * 1024 * 1024, windowsHide: true,
  });
  assert.equal(r.error, undefined, "local-sync 启动失败：" + (r.error && r.error.message));
  const line = String(r.stdout || "").split(/\r?\n/).map((s) => s.trim()).filter((s) => s.startsWith(PREFIX)).pop();
  const parsed = line ? JSON.parse(line.slice(PREFIX.length)) : null;
  return { parsed, status: r.status, stdout: r.stdout || "", stderr: r.stderr || "" };
}

function readFeatures() {
  return verifyCustomFeatures(FEATURE_FILES.map((rel) => {
    try { return fs.readFileSync(path.join(work, rel), "utf8"); } catch (_) { return ""; }
  }));
}

function baselineState() {
  return JSON.parse(fs.readFileSync(path.join(work, ".local-sync", "state.json"), "utf8"));
}

function manifestVersion() {
  const text = fs.readFileSync(path.join(work, "upstream-baseline.js"), "utf8");
  const m = /const FALLBACK_BASELINE = Object\.freeze\(\{ version: "([^"]+)", tag: "([^"]+)" \}\);/.exec(text);
  return m ? { version: m[1], tag: m[2] } : null;
}

try {
  prepare();
  assert.equal(baselineState().baseline.version, "1.4.0");
  assert.equal(manifestVersion().version, "1.4.0");
  assert.equal(readFeatures().ok, true, "隔离工作区应包含全部定制功能指纹");
  const beforeLocal = JSON.parse(fs.readFileSync(path.join(work, "package.json"), "utf8")).version;

  // dry-run：官方 v1.4.1 的 3 处非功能性冲突按策略解算，核心冲突为 0。
  const dry = cli(["sync", "--version", "1.4.1", "--json"]);
  assert.equal(dry.status, 0, dry.stderr || dry.stdout);
  assert.equal(dry.parsed.applied, false);
  assert.equal(dry.parsed.conflicts, 0);
  assert.equal(dry.parsed.resolvedConflicts, 3);
  assert.equal(baselineState().baseline.version, "1.4.0", "dry-run 不得改动项目");

  // apply：三方合并 + 备份 + 基线状态/常量同步 + 版本脚本。
  const applied = cli(["sync", "--version", "1.4.1", "--json", "--apply"]);
  assert.equal(applied.status, 0, applied.stderr || applied.stdout);
  assert.equal(applied.parsed.applied, true);
  assert.equal(applied.parsed.version, "1.4.1");
  assert.equal(applied.parsed.conflicts, 0);
  assert.ok(applied.parsed.backup, "必须生成升级前备份");
  assert.ok(fs.existsSync(path.join(work, applied.parsed.backup)), "备份目录必须落盘");
  assert.ok(fs.existsSync(path.join(work, applied.parsed.report)), "升级报告必须落盘");

  const after = baselineState();
  assert.equal(after.baseline.version, "1.4.1");
  assert.equal(after.baseline.tag, "v1.4.1");
  assert.equal(after.history.at(-1).from, "1.4.0");
  assert.equal(after.history.at(-1).to, "1.4.1");
  const appliedManifest = manifestVersion().version;
  assert.equal(appliedManifest, "1.4.1", "随包基线常量必须同步");
  const appliedFeatures = readFeatures().ok;
  assert.equal(appliedFeatures, true, "升级后 6 项定制功能必须全部保留");
  const localVersion = JSON.parse(fs.readFileSync(path.join(work, "package.json"), "utf8")).version;
  assert.ok(compareVersions(localVersion, beforeLocal) >= 0,
    `定制版版本号不得倒退：升级前 ${beforeLocal}，升级后 ${localVersion}`);

  // restore：模拟指纹校验失败后的自动回退，项目与基线应回到升级前。
  const restored = cli(["restore", "--backup", applied.parsed.backup, "--json"]);
  assert.equal(restored.status, 0, restored.stderr || restored.stdout);
  assert.equal(restored.parsed.ok, true);
  assert.equal(baselineState().baseline.version, "1.4.0");
  assert.equal(manifestVersion().version, "1.4.0");
  assert.equal(readFeatures().ok, true, "回退后定制功能仍须完整");

  fs.writeFileSync(resultFile, JSON.stringify({
    ok: true,
    dry: { conflicts: dry.parsed.conflicts, resolvedConflicts: dry.parsed.resolvedConflicts, officialChanges: dry.parsed.officialChanges },
    applied: { version: applied.parsed.version, backup: applied.parsed.backup, report: applied.parsed.report,
      baseline: after.baseline.version, manifest: appliedManifest, localVersion, localVersionBefore: beforeLocal,
      features: appliedFeatures },
    restored: { baseline: baselineState().baseline.version, manifest: manifestVersion().version, features: readFeatures().ok },
  }, null, 2));
  console.log("baseline merge smoke: ok");
} catch (error) {
  fs.writeFileSync(resultFile, JSON.stringify({ ok: false, error: String(error.stack || error) }));
  console.error("baseline merge smoke FAILED:", error.message);
  process.exitCode = 1;
} finally {
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
