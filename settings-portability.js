"use strict";

// 设置导出与导入：白名单罗列 userData 下的个人配置文件，带版本号 schema。
// 导入前先备份现有配置，逐文件原子替换；绝不导出凭据或未知文件。

const fs = require("node:fs");
const path = require("node:path");

const FORMAT = "tangli-settings";
const SCHEMA = 1;
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_ARCHIVE_BYTES = 4 * 1024 * 1024;
const SETTINGS_FILES = Object.freeze([
  "wallpaper.json",
  "notice-settings.json",
  "wechat-settings.json",
  "scene-preview.json",
]);
const SECRET_KEY = /(?:token|password|passwd|secret|apikey|api_key|credential|privatekey|private_key)/i;

function stripSecrets(value) {
  if (Array.isArray(value)) return value.map(stripSecrets);
  if (!value || typeof value !== "object") return value;
  const out = {};
  for (const [key, item] of Object.entries(value)) {
    if (SECRET_KEY.test(key)) continue;
    out[key] = stripSecrets(item);
  }
  return out;
}

function buildExport(files, { appVersion = "", exportedAt = new Date().toISOString() } = {}) {
  const allowed = new Set(SETTINGS_FILES);
  const entries = {};
  for (const [name, content] of Object.entries(files || {})) {
    if (!allowed.has(name)) continue;
    const text = typeof content === "string" ? content : JSON.stringify(content);
    if (Buffer.byteLength(text, "utf8") > MAX_FILE_BYTES) continue;
    try { entries[name] = stripSecrets(JSON.parse(text)); }
    catch (_) { /* 损坏的配置文件不导出 */ }
  }
  return { format: FORMAT, schema: SCHEMA, exportedAt, appVersion: String(appVersion || ""), files: entries };
}

function parseImport(text, { maxBytes = MAX_ARCHIVE_BYTES } = {}) {
  const raw = typeof text === "string" ? text : "";
  if (!raw || Buffer.byteLength(raw, "utf8") > maxBytes) throw new Error("设置文件过大或为空");
  let data;
  try { data = JSON.parse(raw); } catch (_) { throw new Error("设置文件格式不正确"); }
  if (!data || data.format !== FORMAT || data.schema !== SCHEMA ||
      !data.files || typeof data.files !== "object" || Array.isArray(data.files)) {
    throw new Error("不是有效的塘里设置导出文件");
  }
  const allowed = new Set(SETTINGS_FILES);
  const files = {};
  for (const [name, value] of Object.entries(data.files)) {
    if (!allowed.has(name)) throw new Error(`包含不支持的设置项：${name}`);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`设置项内容无效：${name}`);
    const text = JSON.stringify(stripSecrets(value));
    if (Buffer.byteLength(text, "utf8") > MAX_FILE_BYTES) throw new Error(`设置项过大：${name}`);
    files[name] = text;
  }
  return { format: FORMAT, schema: SCHEMA, appVersion: String(data.appVersion || ""), files };
}

async function exportSettings(userDataDir, appVersion = "") {
  const files = {};
  for (const name of SETTINGS_FILES) {
    try {
      const stat = await fs.promises.stat(path.join(userDataDir, name));
      if (stat.isFile() && stat.size <= MAX_FILE_BYTES) {
        files[name] = await fs.promises.readFile(path.join(userDataDir, name), "utf8");
      }
    } catch (_) { /* 尚未生成的设置文件跳过 */ }
  }
  const envelope = buildExport(files, { appVersion });
  return { json: JSON.stringify(envelope, null, 2) + "\n", files: Object.keys(envelope.files) };
}

async function importSettings(userDataDir, text, { backupDir = "" } = {}) {
  const parsed = parseImport(text);
  const names = Object.keys(parsed.files);
  if (!names.length) return { ok: false, error: "导出文件中没有可导入的设置" };
  const backup = backupDir || path.join(userDataDir, `settings-backup-${Date.now()}`);
  await fs.promises.mkdir(backup, { recursive: true });
  for (const name of SETTINGS_FILES) {
    const source = path.join(userDataDir, name);
    try {
      const stat = await fs.promises.stat(source);
      if (stat.isFile()) await fs.promises.copyFile(source, path.join(backup, name));
    } catch (_) { /* 缺失的文件无需备份 */ }
  }
  for (const name of names) {
    const target = path.join(userDataDir, name);
    const temp = `${target}.import-${process.pid}-${Date.now()}.tmp`;
    await fs.promises.writeFile(temp, parsed.files[name], "utf8");
    await fs.promises.rename(temp, target);
  }
  return { ok: true, files: names, backupDir: backup, appVersion: parsed.appVersion };
}

module.exports = {
  FORMAT, SCHEMA, SETTINGS_FILES, MAX_FILE_BYTES, MAX_ARCHIVE_BYTES,
  stripSecrets, buildExport, parseImport, exportSettings, importSettings,
};
