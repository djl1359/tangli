"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  DEFAULT_RELEASE_NOTES,
  normalizeVersion,
  releaseTagURL,
  latestReleaseURL,
  summarizeNotes,
  buildReleaseNotesDialog,
  urlForResponse,
} = require("../release-notes");

const CONFIG = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "release-notes.json"), "utf8"));

test("normalizeVersion 去掉 v 前缀并裁剪空白", () => {
  assert.equal(normalizeVersion("v1.4.12"), "1.4.12");
  assert.equal(normalizeVersion(" 1.4.1 "), "1.4.1");
  assert.equal(normalizeVersion(null), "");
});

test("releaseTagURL 生成对应仓库的 tag 链接，空版本回退到 releases 列表", () => {
  assert.equal(releaseTagURL("https://github.com/devin2255/tangli/", "1.4.1"),
    "https://github.com/devin2255/tangli/releases/tag/v1.4.1");
  assert.equal(releaseTagURL("https://github.com/djl1359/tangli", "v1.4.12"),
    "https://github.com/djl1359/tangli/releases/tag/v1.4.12");
  assert.equal(releaseTagURL("https://github.com/djl1359/tangli", ""),
    "https://github.com/djl1359/tangli/releases");
});

test("summarizeNotes 抽取发行要点并去掉标题与 Markdown 标记", () => {
  const notes = "# 塘里 v1.4.1\n\n- **文件夹窗口预览。** 修复缩略图。\n- `滚动`浏览更稳定。\n";
  const summary = summarizeNotes(notes);
  assert.equal(summary.includes("塘里 v1.4.1"), false);
  assert.equal(summary.includes("文件夹窗口预览。"), true);
  assert.equal(summary.includes("**"), false);
  assert.equal(summary.includes("`"), false);
});

test("弹窗同时显示定制版与原版版本，按钮拆成两行完整说明", () => {
  const dialog = buildReleaseNotesDialog({
    customVersion: "1.4.12",
    originalVersion: CONFIG.original.version,
    upToDate: true,
    config: CONFIG,
  });
  assert.equal(dialog.message, "当前已是最新版本");
  assert.match(dialog.detail, /当前版本（定制版）：1\.4\.12/);
  assert.match(dialog.detail, /原版最新版本：v1\.4\.1/);
  assert.deepEqual(dialog.buttons, ["知道了", "原版完整说明", "定制版完整说明"]);
  assert.equal(dialog.cancelId, 0);
});

test("latestReleaseURL 始终指向仓库最新版说明，容忍结尾斜杠", () => {
  assert.equal(latestReleaseURL("https://github.com/djl1359/tangli"),
    "https://github.com/djl1359/tangli/releases/latest");
  assert.equal(latestReleaseURL("https://github.com/devin2255/tangli/"),
    "https://github.com/devin2255/tangli/releases/latest");
});

test("两个完整说明按钮分别打开原版与定制版的最新版说明", () => {
  const dialog = buildReleaseNotesDialog({
    customVersion: "1.4.12",
    originalVersion: "1.4.1",
    config: CONFIG,
  });
  assert.equal(urlForResponse(dialog, 1), "https://github.com/devin2255/tangli/releases/latest");
  assert.equal(urlForResponse(dialog, 2), "https://github.com/djl1359/tangli/releases/latest");
  assert.equal(urlForResponse(dialog, 0), null);
  assert.equal(urlForResponse(dialog, 99), null);
  assert.equal(urlForResponse(null, 1), null);
});

test("缺省配置回退到内置常量，避免配置文件缺失导致崩溃", () => {
  const dialog = buildReleaseNotesDialog({ customVersion: "1.4.12", originalVersion: "1.4.1" });
  assert.equal(urlForResponse(dialog, 1),
    `${DEFAULT_RELEASE_NOTES.original.repository}/releases/latest`);
  assert.equal(urlForResponse(dialog, 2),
    `${DEFAULT_RELEASE_NOTES.custom.repository}/releases/latest`);
});

test("缺少定制版版本号时抛出明确错误", () => {
  assert.throws(() => buildReleaseNotesDialog({ originalVersion: "1.4.1" }), /缺少定制版版本号/);
});
