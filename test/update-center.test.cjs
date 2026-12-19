"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const uc = require("../update-center");
const installer = require("../silent-installer");
const CONFIG = require("../release-notes.json");

test("parseTag 兼容 tag_name / tag / name 并去除 v 前缀", () => {
  assert.equal(uc.parseTag({ tag_name: "v1.4.13" }), "1.4.13");
  assert.equal(uc.parseTag({ tag: "1.4.2" }), "1.4.2");
  assert.equal(uc.parseTag({ name: "v2.0.0 发布" }), "2.0.0");
  assert.equal(uc.parseTag({}), "");
});

test("isNewer 正确比较版本，非法版本返回 null", () => {
  assert.equal(uc.isNewer("1.4.13", "1.4.12"), true);
  assert.equal(uc.isNewer("1.4.12", "1.4.12"), false);
  assert.equal(uc.isNewer("1.4.11", "1.4.12"), false);
  assert.equal(uc.isNewer("1.5.0", "1.4.99"), true);
  assert.equal(uc.isNewer("bad", "1.4.12"), null);
});

test("buildUpdateCenterModel 展示四行版本，仅定制版最新版可点击", () => {
  const model = uc.buildUpdateCenterModel({
    customVersion: "1.4.12", customLatest: "1.4.13",
    originalBaseline: "1.4.0", originalLatest: "1.4.1", config: CONFIG,
  });
  assert.equal(model.rows.length, 4);
  assert.deepEqual(model.rows.map((r) => r.label), [
    "当前版本（定制版）：", "当前最新版本（定制版）：", "当前原版版本：", "原版最新版本：",
  ]);
  assert.equal(model.rows[0].value, "1.4.12");
  assert.equal(model.rows[0].clickable, false);
  assert.equal(model.rows[1].value, "1.4.13");
  assert.equal(model.rows[1].clickable, true);
  assert.equal(model.rows[1].target, "custom");
  assert.equal(model.rows[2].value, "1.4.0");
  assert.equal(model.rows[3].value, "1.4.1");
  assert.equal(model.rows[3].clickable, false);
  assert.equal(model.rows[3].target, null);
  assert.equal(model.rows[3].referenceOnly, true);
  assert.equal(model.upToDate, false);
  assert.equal(model.title, "发现新版本");
});

test("原版一键安装被禁用：不生成 original 安装目标且给出防覆盖提示", () => {
  const model = uc.buildUpdateCenterModel({
    customVersion: "1.4.12", customLatest: "1.4.13",
    originalBaseline: "1.4.0", originalLatest: "1.4.1", config: CONFIG,
  });
  assert.equal(model.originalInstallDisabled, true);
  assert.equal(Object.prototype.hasOwnProperty.call(model.installTargets, "original"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(model.installTargets, "custom"), true);
  assert.match(model.originalNotice, /本地定制功能将全部丢失/);
  assert.equal(model.originalUpdatable, true);
});

test("仅原版更新、定制版已最新时不产生任何安装目标", () => {
  const model = uc.buildUpdateCenterModel({
    customVersion: "1.4.13", customLatest: "1.4.13",
    originalBaseline: "1.4.0", originalLatest: "1.4.1", config: CONFIG,
  });
  assert.equal(model.customUpdatable, false);
  assert.equal(model.originalUpdatable, true);
  assert.equal(model.upToDate, true);
  assert.equal(model.title, "当前已是最新版本");
  assert.deepEqual(model.installTargets, {});
  assert.equal(model.rows.every((r) => !r.clickable), true);
});

test("buildUpdateCenterModel 均为最新时无可点击版本", () => {
  const model = uc.buildUpdateCenterModel({
    customVersion: "1.4.13", customLatest: "1.4.13",
    originalBaseline: "1.4.1", originalLatest: "1.4.1", config: CONFIG,
  });
  assert.equal(model.upToDate, true);
  assert.equal(model.title, "当前已是最新版本");
  assert.equal(model.rows.every((r) => !r.clickable), true);
  assert.deepEqual(model.installTargets, {});
});

test("buildUpdateCenterModel 两个完整说明按钮指向各自仓库", () => {
  const model = uc.buildUpdateCenterModel({
    customVersion: "1.4.12", customLatest: "1.4.13",
    originalBaseline: "1.4.0", originalLatest: "1.4.1", config: CONFIG,
  });
  assert.deepEqual(model.buttons.map((b) => b.label), ["原版完整说明", "定制版完整说明"]);
  assert.equal(model.buttons[0].url, "https://github.com/devin2255/tangli/releases/tag/v1.4.1");
  assert.equal(model.buttons[1].url, "https://github.com/djl1359/tangli/releases/tag/v1.4.13");
});

test("latestReleaseURL 与 notesURL 保证完整说明始终指向最新版说明", () => {
  assert.equal(uc.latestReleaseURL("https://github.com/djl1359/tangli/"),
    "https://github.com/djl1359/tangli/releases/latest");
  assert.equal(uc.notesURL("https://github.com/djl1359/tangli", "1.4.17", true),
    "https://github.com/djl1359/tangli/releases/tag/v1.4.17");
  assert.equal(uc.notesURL("https://github.com/djl1359/tangli", "—", false),
    "https://github.com/djl1359/tangli/releases/latest");
});

test("网络版本查询失败时最新版显示 —，不拿本地版本号冒充，也不产生安装目标", () => {
  const model = uc.buildUpdateCenterModel({
    customVersion: "1.4.17", customLatest: "",
    originalBaseline: "1.4.0", originalLatest: "", config: CONFIG,
  });
  assert.equal(model.rows[1].value, "—");
  assert.equal(model.rows[1].unavailable, true);
  assert.equal(model.rows[1].clickable, false);
  assert.equal(model.rows[3].value, "—");
  assert.equal(model.rows[3].unavailable, true);
  assert.equal(model.rows[0].value, "1.4.17");   // 本地版本仍读本地
  assert.equal(model.rows[2].value, "1.4.0");    // 原版基线仍读本地
  assert.equal(model.customLatestAvailable, false);
  assert.equal(model.originalLatestAvailable, false);
  assert.deepEqual(model.warnings, ["定制版版本查询失败", "原版版本查询失败"]);
  assert.equal(model.customUpdatable, false);
  assert.equal(model.originalUpdatable, false);
  assert.deepEqual(model.installTargets, {});
});

test("查询失败时两个完整说明按钮仍分别打开各自仓库的最新版说明", () => {
  const model = uc.buildUpdateCenterModel({
    customVersion: "1.4.17", customLatest: "",
    originalBaseline: "1.4.0", originalLatest: "", config: CONFIG,
  });
  assert.equal(model.buttons[0].url, "https://github.com/devin2255/tangli/releases/latest");
  assert.equal(model.buttons[1].url, "https://github.com/djl1359/tangli/releases/latest");
});

test("仅定制版查询失败时不影响原版最新版展示与提示", () => {
  const model = uc.buildUpdateCenterModel({
    customVersion: "1.4.16", customLatest: "",
    originalBaseline: "1.4.0", originalLatest: "1.4.1", config: CONFIG,
  });
  assert.equal(model.rows[1].value, "—");
  assert.equal(model.rows[3].value, "1.4.1");
  assert.equal(model.originalUpdatable, true);
  assert.deepEqual(model.warnings, ["定制版版本查询失败"]);
  assert.equal(model.buttons[0].url, "https://github.com/devin2255/tangli/releases/tag/v1.4.1");
  assert.equal(model.buttons[1].url, "https://github.com/djl1359/tangli/releases/latest");
});

test("buildUpdateCenterModel 缺少当前版本时抛错", () => {
  assert.throws(() => uc.buildUpdateCenterModel({ customVersion: "" }), /缺少定制版当前版本号/);
});

test("latestReleaseApiURL 由白名单仓库重建带 /repos 的 API 地址", () => {
  assert.equal(installer.latestReleaseApiURL("https://github.com/djl1359/tangli"),
    "https://api.github.com/repos/djl1359/tangli/releases/latest");
  assert.equal(installer.latestReleaseApiURL("https://github.com/devin2255/tangli/"),
    "https://api.github.com/repos/devin2255/tangli/releases/latest");
  // 不能把 github.com 直接替换成 api.github.com，那样会缺少 /repos 而 404。
  for (const url of [installer.latestReleaseApiURL("https://github.com/djl1359/tangli"),
    installer.latestReleaseApiURL("https://github.com/devin2255/tangli")]) {
    assert.match(url, /^https:\/\/api\.github\.com\/repos\/[^/]+\/[^/]+\/releases\/latest$/);
  }
  assert.equal(installer.latestReleaseApiURL("https://evil.com/repo"), "");
  assert.equal(installer.latestReleaseApiURL("https://github.com/evil/repo"), "");
  assert.equal(installer.latestReleaseApiURL("https://github.com/djl1359/tangli/../evil"), "");
  assert.equal(installer.latestReleaseApiURL(""), "");
  // 注入自定义白名单时仍能正确构造，且不越过白名单。
  assert.equal(installer.latestReleaseApiURL("https://github.com/djl1359/tangli", ["https://github.com/devin2255/tangli"]), "");
});

test("setupDownload 仅接受受信任仓库与严格版本号", () => {
  const plan = installer.setupDownload("https://github.com/djl1359/tangli/", "v1.4.13", "custom");
  assert.equal(plan.version, "1.4.13");
  assert.equal(plan.name, "Tangli-v1.4.13-Setup.exe");
  assert.equal(plan.url, "https://github.com/djl1359/tangli/releases/download/v1.4.13/Tangli-v1.4.13-Setup.exe");
  assert.equal(installer.setupDownload("https://evil.com/repo", "1.4.13"), null);
  assert.equal(installer.setupDownload("https://github.com/djl1359/tangli", "1.4;drop"), null);
});

test("isTrustedSetupURL 拒绝非白名单或非 Setup.exe 地址", () => {
  assert.equal(installer.isTrustedSetupURL("https://github.com/djl1359/tangli/releases/download/v1.4.13/Tangli-v1.4.13-Setup.exe"), true);
  assert.equal(installer.isTrustedSetupURL("https://github.com/djl1359/tangli/releases/download/v1.4.13/SHA256SUMS.txt"), false);
  assert.equal(installer.isTrustedSetupURL("http://github.com/djl1359/tangli/releases/download/v1.4.13/Tangli-v1.4.13-Setup.exe"), false);
  assert.equal(installer.isTrustedSetupURL("https://evil.com/Tangli-v1.4.13-Setup.exe"), false);
});

test("checksumFor 解析 SHA256SUMS 中指定文件", () => {
  const text = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  Tangli-v1.4.13-Setup.exe\n" +
    "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb  Tangli-v1.4.13-Windows-x64.exe\n";
  assert.equal(installer.checksumFor(text, "Tangli-v1.4.13-Setup.exe"), "a".repeat(64));
  assert.equal(installer.checksumFor(text, "Tangli-v1.4.13-Windows-x64.exe"), "b".repeat(64));
  assert.equal(installer.checksumFor(text, "missing.exe"), "");
});

test("downloadPaths 为不同版本生成隔离目录", () => {
  const a = installer.downloadPaths("/tmp", "1.4.13", "abc123");
  const b = installer.downloadPaths("/tmp", "1.4.13", "def456");
  assert.notEqual(a.dir, b.dir);
  assert.equal(a.setup, require("node:path").join(a.dir, "setup.exe"));
  assert.ok(a.handoff.includes("handoff-abc123"));
});
