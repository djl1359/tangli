"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const bu = require("../baseline-upgrade");
const uc = require("../update-center");
const CONFIG = require("../release-notes.json");
const { CUSTOM_FEATURES } = require("../upgrade-verify");

test("isNewerVersion 严格比较，非法版本不误判为可升级", () => {
  assert.equal(bu.isNewerVersion("1.4.1", "1.4.0"), true);
  assert.equal(bu.isNewerVersion("1.4.0", "1.4.1"), false);
  assert.equal(bu.isNewerVersion("1.4.1", "1.4.1"), false);
  assert.equal(bu.isNewerVersion("bad", "1.4.0"), false);
  assert.equal(bu.isNewerVersion("1.4.1", ""), false);
});

test("assessUpgrade 仅在「官方更新 + 源码工作区」时允许升级", () => {
  const env = { hasLocalSync: true, hasState: true, baselineSource: "state" };
  const ok = bu.assessUpgrade({ baseline: "1.4.0", latest: "1.4.1", environment: env });
  assert.equal(ok.eligible, true);
  assert.equal(ok.version, "1.4.1");
  assert.equal(ok.label, "升级原版基础到 v1.4.1");
  assert.match(ok.notice, /三方合并/);
  assert.match(ok.notice, /本地定制功能将全部丢失/);

  assert.equal(bu.assessUpgrade({ baseline: "1.4.1", latest: "1.4.1", environment: env }).eligible, false);
  assert.equal(bu.assessUpgrade({ baseline: "1.4.2", latest: "1.4.1", environment: env }).eligible, false);
  assert.equal(bu.assessUpgrade({ baseline: "1.4.0", latest: "", environment: env }).eligible, false);
  assert.equal(bu.assessUpgrade({ baseline: "", latest: "1.4.1", environment: env }).eligible, false);
  assert.equal(bu.assessUpgrade({ baseline: "1.4.0", latest: "1.4;evil", environment: env }).eligible, false);

  const installed = bu.assessUpgrade({ baseline: "1.4.0", latest: "1.4.1",
    environment: { hasLocalSync: false, hasState: false, baselineSource: "manifest" } });
  assert.equal(installed.eligible, false);
  assert.equal(installed.workspace, false);
  assert.match(installed.notice, /请在源码版工作区执行/);
  assert.match(installed.reason, /安装版/);
});

test("syncArgs 只接受严格版本号，且明确区分 dry-run 与 --apply", () => {
  assert.deepEqual(bu.syncArgs("1.4.1", false), ["sync", "--version", "1.4.1", "--json"]);
  assert.deepEqual(bu.syncArgs("v1.4.1", true), ["sync", "--version", "1.4.1", "--json", "--apply"]);
  assert.equal(bu.syncArgs("1.4;drop", true), null);
  assert.equal(bu.syncArgs("../evil", false), null);
  assert.equal(bu.syncArgs("", false), null);
});

test("parseSyncResult 解析最后一行结构化结果，忽略普通日志", () => {
  const payload = { command: "sync", version: "1.4.1", applied: true, conflicts: 0, backup: "b" };
  const stdout = "正在下载...\n合并冲突：0\n" + bu.RESULT_PREFIX + JSON.stringify(payload) + "\n";
  assert.deepEqual(bu.parseSyncResult(stdout), payload);
  assert.equal(bu.parseSyncResult("没有结果行"), null);
  assert.equal(bu.parseSyncResult(bu.RESULT_PREFIX + "{bad json"), null);
  // 日志里出现更早的结果行时，取最后一条。
  assert.deepEqual(bu.parseSyncResult(bu.RESULT_PREFIX + '{"applied":false}\n' + stdout), payload);
});

test("verifyCustomFeatures 必须命中全部 6 个定制功能指纹", () => {
  const all = CUSTOM_FEATURES.map((f) => f.marker).join("\n");
  assert.equal(bu.verifyCustomFeatures([all]).ok, true);
  const partial = CUSTOM_FEATURES.slice(0, 4).map((f) => f.marker).join("\n");
  const result = bu.verifyCustomFeatures(partial);
  assert.equal(result.ok, false);
  assert.equal(result.missing.length, 2);
});

test("buildUpgradeResult 成功与回退文案明确区分", () => {
  const ok = bu.buildUpgradeResult({ version: "1.4.1", baseline: "1.4.0", backup: "b", report: "r",
    verified: { ok: true, missing: [] } });
  assert.equal(ok.ok, true);
  assert.match(ok.headline, /升级完成/);
  assert.match(ok.message, /定制功能完整保留/);

  const failed = bu.buildUpgradeResult({ version: "1.4.1", baseline: "1.4.0", backup: "b", report: "r",
    verified: { ok: false, missing: ["更新中心"] } });
  assert.equal(failed.ok, false);
  assert.match(failed.message, /已自动从升级前备份回退/);
  assert.deepEqual(failed.missing, ["更新中心"]);
});

test("更新中心模型：可升级原版基础但绝不生成原版安装目标", () => {
  const base = { customVersion: "1.4.19", customLatest: "1.4.19",
    originalBaseline: "1.4.0", originalLatest: "1.4.1", config: CONFIG };
  const model = uc.buildUpdateCenterModel({
    ...base, baselineEnvironment: { hasLocalSync: true, hasState: true, baselineSource: "state" },
  });
  assert.equal(model.baselineUpgradable, true);
  assert.equal(model.baselineUpgrade.version, "1.4.1");
  assert.equal(model.baselineUpgrade.target, "baseline");
  assert.equal(model.actions.length, 1);
  assert.equal(model.actions[0].enabled, true);
  assert.equal(model.actions[0].label, "升级原版基础到 v1.4.1");
  assert.equal(model.rows[3].upgradeAvailable, true);
  assert.equal(model.rows[3].clickable, false, "原版版本行仍不可点击安装原版");
  assert.equal(model.originalInstallDisabled, true);
  assert.equal(Object.prototype.hasOwnProperty.call(model.installTargets, "original"), false);
  assert.deepEqual(model.installTargets, {});
  assert.match(model.originalNotice, /三方合并/);

  const installed = uc.buildUpdateCenterModel({
    ...base, baselineEnvironment: { hasLocalSync: false, hasState: false, baselineSource: "manifest" },
  });
  assert.equal(installed.baselineUpgradable, false);
  assert.equal(installed.actions[0].enabled, false);
  assert.equal(installed.rows[3].upgradeAvailable, false);
  assert.match(installed.originalNotice, /请在源码版工作区执行/);

  // 网络查询失败时不得出现升级动作。
  const offline = uc.buildUpdateCenterModel({
    ...base, originalLatest: "", baselineEnvironment: { hasLocalSync: true, hasState: true },
  });
  assert.equal(offline.baselineUpgradable, false);
  assert.equal(offline.actions[0].enabled, false);
  assert.equal(offline.originalNotice, "");
});
