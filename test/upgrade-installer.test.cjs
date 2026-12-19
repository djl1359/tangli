"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { planUpgradeInstallers, strictVersion } = require("../tools/build-upgrade-installers.cjs");
const installer = require("../silent-installer");

test("strictVersion 只接受严格 x.y.z 版本号", () => {
  assert.equal(strictVersion("1.4.18"), "1.4.18");
  assert.equal(strictVersion(" v1.4.18 "), "");
  assert.equal(strictVersion("1.4"), "");
  assert.equal(strictVersion("1.4.18;drop"), "");
  assert.equal(strictVersion(""), "");
});

test("planUpgradeInstallers 规划两类安装版升级包与校验文件", () => {
  const plan = planUpgradeInstallers("1.4.18", "1.4.0", path.join("D:", "dist"));
  assert.equal(plan.version, "1.4.18");
  assert.equal(plan.baseVersion, "1.4.0");
  assert.equal(plan.stage, path.join("D:", "dist", "patch-base-1.4.0-v1.4.18"));
  assert.deepEqual(plan.outputs.map((o) => o.mode), ["original", "custom"]);
  assert.deepEqual(plan.outputs.map((o) => o.name), [
    "Tangli-v1.4.18-OriginalUpgrade-Setup.exe",
    "Tangli-v1.4.18-CustomUpgrade-Setup.exe",
  ]);
  assert.equal(plan.sumsFile, path.join("D:", "dist", "SHA256SUMS-Upgrade-v1.4.18.txt"));
});

test("升级包命名不会被误认为完整安装版 Setup.exe", () => {
  const plan = planUpgradeInstallers("1.4.18", "1.4.0", path.join("D:", "dist"));
  for (const out of plan.outputs) {
    assert.equal(installer.SETUP_NAME.test(out.name), false);
    assert.equal(installer.isTrustedSetupURL(`https://github.com/djl1359/tangli/releases/download/v1.4.18/${out.name}`), false);
  }
  assert.equal(installer.SETUP_NAME.test("Tangli-v1.4.18-Setup.exe"), true);
});

test("planUpgradeInstallers 拒绝非法版本与基线", () => {
  assert.throws(() => planUpgradeInstallers("bad", "1.4.0"), /升级包版本无效/);
  assert.throws(() => planUpgradeInstallers("1.4.18", "v1.4.0"), /升级包版本无效/);
});
