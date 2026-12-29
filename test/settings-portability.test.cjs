"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const sp = require("../settings-portability");

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tangli-settings-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("导出仅包含白名单设置，剔除凭据字段并带 schema", () => {
  const envelope = sp.buildExport({
    "wallpaper.json": '{"on":true}',
    "notice-settings.json": JSON.stringify({ enabled: true, token: "secret", nested: { apiKey: "abc", speed: "fast" } }),
    "wechat-settings.json": '{"enabled":false}',
    "unrelated.json": '{"password":"x"}',
    "bad.json": "{not json",
  }, { appVersion: "1.5.3" });
  assert.equal(envelope.format, sp.FORMAT);
  assert.equal(envelope.schema, sp.SCHEMA);
  assert.equal(envelope.appVersion, "1.5.3");
  assert.deepEqual(Object.keys(envelope.files).sort(), ["notice-settings.json", "wallpaper.json", "wechat-settings.json"]);
  assert.equal(envelope.files["notice-settings.json"].token, undefined);
  assert.equal(envelope.files["notice-settings.json"].nested.apiKey, undefined);
  assert.equal(envelope.files["notice-settings.json"].nested.speed, "fast");
});

test("导入校验拒绝非法格式、未知文件与过大内容", () => {
  assert.throws(() => sp.parseImport(""), /为空/);
  assert.throws(() => sp.parseImport("{invalid"), /格式不正确/);
  assert.throws(() => sp.parseImport(JSON.stringify({ format: "other", schema: 1, files: {} })), /不是有效的/);
  assert.throws(() => sp.parseImport(JSON.stringify({ format: sp.FORMAT, schema: 99, files: {} })), /不是有效的/);
  assert.throws(() => sp.parseImport(JSON.stringify({ format: sp.FORMAT, schema: sp.SCHEMA, files: { "../evil.json": {} } })), /不支持/);
  assert.throws(() => sp.parseImport(JSON.stringify({ format: sp.FORMAT, schema: sp.SCHEMA, files: { "wallpaper.json": [] } })), /内容无效/);
  assert.throws(() => sp.parseImport(JSON.stringify({ format: sp.FORMAT, schema: sp.SCHEMA, files: { "wallpaper.json": { on: true } } }), { maxBytes: 10 }), /过大/);
});

test("导出 → 导入往返备份现有配置并原子写入", async (t) => {
  const dir = tempDir(t);
  fs.writeFileSync(path.join(dir, "wallpaper.json"), '{"on":false}');
  fs.writeFileSync(path.join(dir, "notice-settings.json"), '{"enabled":false,"speed":"slow"}');
  fs.writeFileSync(path.join(dir, "secret.txt"), "do not touch");
  const exported = await sp.exportSettings(dir, "1.5.3");
  assert.deepEqual(exported.files.sort(), ["notice-settings.json", "wallpaper.json"]);

  // 修改本地配置后再导入旧导出，确认旧值被恢复且备份保留修改前状态。
  fs.writeFileSync(path.join(dir, "notice-settings.json"), '{"enabled":true,"speed":"fast"}');
  const backup = path.join(dir, "backup-test");
  const result = await sp.importSettings(dir, exported.json, { backupDir: backup });
  assert.equal(result.ok, true);
  assert.deepEqual(result.files.sort(), ["notice-settings.json", "wallpaper.json"]);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, "wallpaper.json"), "utf8")), { on: false });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, "notice-settings.json"), "utf8")), { enabled: false, speed: "slow" });
  assert.equal(JSON.parse(fs.readFileSync(path.join(backup, "notice-settings.json"), "utf8")).speed, "fast");
  assert.equal(fs.readFileSync(path.join(dir, "secret.txt"), "utf8"), "do not touch");
  assert.equal(fs.readdirSync(dir).some((name) => name.endsWith(".tmp")), false);
});

test("导入空设置集合时拒绝操作且不改动现有文件", async (t) => {
  const dir = tempDir(t);
  fs.writeFileSync(path.join(dir, "wallpaper.json"), '{"on":true}');
  const empty = JSON.stringify({ format: sp.FORMAT, schema: sp.SCHEMA, files: {} });
  const result = await sp.importSettings(dir, empty);
  assert.equal(result.ok, false);
  assert.equal(fs.readFileSync(path.join(dir, "wallpaper.json"), "utf8"), '{"on":true}');
});
