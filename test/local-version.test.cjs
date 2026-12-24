"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const cp = require("node:child_process");

const root = path.resolve(__dirname, "..");
const { bump, versionAboveBaseline, chooseVersion } = require("../tools/local-version.cjs");

test("bump 与 versionAboveBaseline 遵循相同的 patch 进位规则", () => {
  assert.equal(bump("1.4.23"), "1.4.24");
  assert.equal(bump("1.4.99"), "1.5.0");
  assert.equal(bump("1.99.99"), "2.0.0");

  assert.equal(versionAboveBaseline("1.5.1"), "1.5.2");
  assert.equal(versionAboveBaseline("v1.5.1"), "1.5.2");
  assert.equal(versionAboveBaseline("1.5.99"), "1.6.0");
  assert.equal(versionAboveBaseline("1.99.99"), "2.0.0");
  assert.equal(versionAboveBaseline(""), "");
  assert.equal(versionAboveBaseline("bad"), "");
});

test("chooseVersion 保证定制版至少高于原版基线一个 patch", () => {
  // 基线升级后即使源码指纹未变，也要把旧系列版本抬到基线之上。
  const floorOnly = chooseVersion({ current: "1.4.23", baseline: "1.5.1" });
  assert.deepEqual(floorOnly, { next: "1.5.2", floor: "1.5.2", reason: "baseline-floor" });

  // 指纹变化 + 旧系列版本：直接对齐到基线 +1，不额外浪费一次跳号。
  const floorOnBump = chooseVersion({ current: "1.4.23", baseline: "1.5.1", fingerprintChanged: true });
  assert.deepEqual(floorOnBump, { next: "1.5.2", floor: "1.5.2", reason: "baseline-floor" });

  // 已经高于下限时按原指纹规则 +1。
  const normal = chooseVersion({ current: "1.5.10", baseline: "1.5.1", fingerprintChanged: true });
  assert.deepEqual(normal, { next: "1.5.11", floor: "1.5.2", reason: "bump" });

  // 强制 bump 且正好在下限上：正常 +1。
  const forced = chooseVersion({ current: "1.5.2", baseline: "1.5.1", force: true });
  assert.deepEqual(forced, { next: "1.5.3", floor: "1.5.2", reason: "bump" });

  // 官方跨大版本升级：直接抬到新基线 +1。
  const major = chooseVersion({ current: "1.5.10", baseline: "2.0.0", fingerprintChanged: true });
  assert.deepEqual(major, { next: "2.0.1", floor: "2.0.1", reason: "baseline-floor" });

  // 无有效基线时保持原有行为。
  assert.deepEqual(chooseVersion({ current: "1.4.23", baseline: "" }),
    { next: "1.4.23", floor: "", reason: "keep" });
  assert.deepEqual(chooseVersion({ current: "1.4.23", baseline: "", fingerprintChanged: true }),
    { next: "1.4.24", floor: "", reason: "bump" });
});

function makeWorkspace(baseline) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tangli-version-"));
  fs.mkdirSync(path.join(dir, "tools"), { recursive: true });
  fs.mkdirSync(path.join(dir, ".local-sync"), { recursive: true });
  for (const rel of ["tools/local-version.cjs", "upstream-baseline.js", "updater.js",
    "update-feed.js", "update-settings.js", "update-channel.json"]) {
    fs.copyFileSync(path.join(root, rel), path.join(dir, rel));
  }
  const pkg = { name: "tangli-test", version: "1.4.23" };
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify(pkg, null, 2));
  fs.writeFileSync(path.join(dir, "package-lock.json"), JSON.stringify({ ...pkg, lockfileVersion: 3 }, null, 2));
  fs.writeFileSync(path.join(dir, "main.js"), "// local customization\n");
  fs.writeFileSync(path.join(dir, ".local-sync", "state.json"), JSON.stringify({
    schema: 1, baseline: { version: baseline, tag: "v" + baseline }, history: [],
  }, null, 2));
  const manifest = path.join(dir, "upstream-baseline.js");
  fs.writeFileSync(manifest, fs.readFileSync(manifest, "utf8").replace(
    /const FALLBACK_BASELINE = Object\.freeze\(\{ version: "[^"]+", tag: "[^"]+" \}\);/,
    `const FALLBACK_BASELINE = Object.freeze({ version: "${baseline}", tag: "v${baseline}" });`
  ));
  return dir;
}

function runKeeper(dir, args = []) {
  const r = cp.spawnSync(process.execPath, [path.join(dir, "tools", "local-version.cjs"), ...args],
    { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  return r.stdout.trim();
}

function readVersion(dir, file = "package.json") {
  return JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")).version;
}

test("CLI 在原版基线升级后自动抬升版本，且不会重复跳号", (t) => {
  const dir = makeWorkspace("1.5.1");
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const first = runKeeper(dir);
  assert.match(first, /LOCAL_VERSION floor 1\.4\.23 -> 1\.5\.2 [0-9a-f]{12} \(baseline 1\.5\.1\)/);
  assert.equal(readVersion(dir), "1.5.2");
  assert.equal(readVersion(dir, "package-lock.json"), "1.5.2");
  const state = JSON.parse(fs.readFileSync(path.join(dir, "local-version.json"), "utf8"));
  assert.equal(state.version, "1.5.2");
  assert.equal(state.history[state.history.length - 1].reason, "baseline-floor");

  // 指纹未变、基线未变：稳定不重复跳号。
  assert.match(runKeeper(dir), /LOCAL_VERSION unchanged 1\.5\.2/);
  assert.equal(readVersion(dir), "1.5.2");

  // 源码指纹变化：按常规 +1。
  fs.appendFileSync(path.join(dir, "main.js"), "// change\n");
  assert.match(runKeeper(dir), /LOCAL_VERSION bump 1\.5\.2 -> 1\.5\.3/);
  assert.equal(readVersion(dir), "1.5.3");

  // 官方基线再次升级到 1.6.0：即使指纹未变也抬至 1.6.1。
  const baseline = "1.6.0";
  const statePath = path.join(dir, ".local-sync", "state.json");
  const syncState = JSON.parse(fs.readFileSync(statePath, "utf8"));
  syncState.baseline = { version: baseline, tag: "v" + baseline };
  fs.writeFileSync(statePath, JSON.stringify(syncState, null, 2));
  const manifest = path.join(dir, "upstream-baseline.js");
  fs.writeFileSync(manifest, fs.readFileSync(manifest, "utf8").replace(
    /const FALLBACK_BASELINE = Object\.freeze\(\{ version: "[^"]+", tag: "[^"]+" \}\);/,
    `const FALLBACK_BASELINE = Object.freeze({ version: "${baseline}", tag: "v${baseline}" });`
  ));
  assert.match(runKeeper(dir), /LOCAL_VERSION floor 1\.5\.3 -> 1\.6\.1 [0-9a-f]{12} \(baseline 1\.6\.0\)/);
  assert.equal(readVersion(dir), "1.6.1");
  assert.equal(readVersion(dir, "package-lock.json"), "1.6.1");
});

test("CLI --sync-fingerprint 不额外 bump，但仍保证高于基线", (t) => {
  const dir = makeWorkspace("1.5.1");
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  assert.match(runKeeper(dir, ["--sync-fingerprint"]), /LOCAL_VERSION floor 1\.4\.23 -> 1\.5\.2/);
  assert.equal(readVersion(dir), "1.5.2");
  assert.match(runKeeper(dir, ["--sync-fingerprint"]), /LOCAL_VERSION sync \(no bump\) 1\.5\.2/);
  assert.equal(readVersion(dir), "1.5.2");
});
