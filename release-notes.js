"use strict";

// 托盘「检查更新 / 当前版本 · 更新说明」弹窗的内容构造器。
// 设计要点：
//   1. 同一弹窗同时展示「定制版版本」与「原版最新版本」；
//   2. 把原单一「查看完整说明」拆成「原版完整说明」「定制版完整说明」两个按钮，
//      分别跳转各自仓库对应 tag 的 Release 页，避免定制版再跳到原版仓库的 404 页；
//   3. 纯函数、无副作用，便于单元测试；不触碰更新签名 / 下载链路。

const DEFAULT_RELEASE_NOTES = Object.freeze({
  original: Object.freeze({
    version: "1.4.1",
    repository: "https://github.com/devin2255/tangli",
  }),
  custom: Object.freeze({
    repository: "https://github.com/djl1359/tangli",
  }),
});

function normalizeVersion(value) {
  return String(value == null ? "" : value).trim().replace(/^v/i, "");
}

function releaseTagURL(repository, version) {
  const base = String(repository || "").replace(/\/+$/, "");
  const tag = normalizeVersion(version);
  return tag ? `${base}/releases/tag/v${tag}` : `${base}/releases`;
}

// GitHub 的固定重定向路由，始终指向该仓库最新一个 Release 的说明页。
function latestReleaseURL(repository) {
  return `${String(repository || "").replace(/\/+$/, "")}/releases/latest`;
}

// 从 Markdown 发行说明里抽取要点，逻辑与 main.js 的 updatePromptDetail 保持一致。
function summarizeNotes(notes, max = 420, limit = 5) {
  const lines = String(notes || "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (/^#\s+塘里\s+v\d+\.\d+\.\d+$/i.test(lines[0] || "")) lines.shift();
  const bullets = lines.filter((line) => /^[-*+]\s+/.test(line));
  const changes = (bullets.length ? bullets : lines).map((line) => line
    .replace(/^#{1,6}\s+/, "")
    .replace(/^[-*+]\s+/, "• ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\*\*|`/g, "")
    .trim()).filter(Boolean);
  const excerpt = changes.slice(0, limit).join("\n");
  return excerpt.length > max || changes.length > limit ? excerpt.slice(0, max).trimEnd() + "…" : excerpt;
}

function buildReleaseNotesDialog({
  customVersion,
  originalVersion,
  upToDate = false,
  notes = "",
  config = DEFAULT_RELEASE_NOTES,
} = {}) {
  const custom = normalizeVersion(customVersion);
  const original = normalizeVersion(originalVersion);
  if (!custom) throw new Error("缺少定制版版本号");

  const originalRepo = (config.original && config.original.repository) || DEFAULT_RELEASE_NOTES.original.repository;
  const customRepo = (config.custom && config.custom.repository) || DEFAULT_RELEASE_NOTES.custom.repository;

  const versionLines = [
    `当前版本（定制版）：${custom}`,
    original ? `原版最新版本：v${original}` : "原版最新版本：—",
  ];
  const summary = summarizeNotes(notes);
  const detail = [versionLines.join("\n"), summary].filter(Boolean).join("\n\n");

  const buttons = ["知道了", "原版完整说明", "定制版完整说明"];
  // 两个「完整说明」分别打开各自仓库最新版的说明页，而不是写死版本或本机版本的 tag。
  const urls = Object.freeze({
    "原版完整说明": latestReleaseURL(originalRepo),
    "定制版完整说明": latestReleaseURL(customRepo),
  });

  return Object.freeze({
    message: upToDate ? "当前已是最新版本" : `塘里 v${custom} 更新说明`,
    detail,
    buttons,
    defaultId: 0,
    cancelId: 0,
    urls,
  });
}

// 把对话框返回的按钮序号映射为要打开的 URL；无效序号返回 null。
function urlForResponse(dialog, response) {
  if (!dialog || !Array.isArray(dialog.buttons) || !Number.isInteger(response)) return null;
  const label = dialog.buttons[response];
  return label && dialog.urls && dialog.urls[label] ? dialog.urls[label] : null;
}

module.exports = {
  DEFAULT_RELEASE_NOTES,
  normalizeVersion,
  releaseTagURL,
  latestReleaseURL,
  summarizeNotes,
  buildReleaseNotesDialog,
  urlForResponse,
};
