"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const {
  FALLBACK_BASELINE, normalizeVersion, strictVersion, parseBaseline, readBaseline, resolveBaseline,
} = require("../upstream-baseline");

test("FALLBACK_BASELINE 是官方基线而非定制版号", () => {
  assert.equal(FALLBACK_BASELINE.version, "1.4.0");
  assert.equal(FALLBACK_BASELINE.tag, "v1.4.0");
  assert.notEqual(FALLBACK_BASELINE.version, require("../package.json").version);
});

test("normalizeVersion 去除 v 前缀与空白", () => {
  assert.equal(normalizeVersion("v1.4.0"), "1.4.0");
  assert.equal(normalizeVersion("  V1.4.1  "), "1.4.1");
  assert.equal(normalizeVersion(null), "");
});

test("strictVersion 只接受严格 x.y.z", () => {
  assert.equal(strictVersion("1.4.0"), "1.4.0");
  assert.equal(strictVersion("v1.4.1"), "1.4.1");
  assert.equal(strictVersion("1.4"), "");
  assert.equal(strictVersion("1.4.x"), "");
  assert.equal(strictVersion(""), "");
});

test("parseBaseline 正确解析 state.json 文本", () => {
  assert.equal(parseBaseline(JSON.stringify({ baseline: { version: "1.4.0" } })), "1.4.0");
  assert.equal(parseBaseline(JSON.stringify({ baseline: { version: "v1.4.1" } })), "1.4.1");
});

test("parseBaseline 对损坏/缺失数据返回空串", () => {
  assert.equal(parseBaseline("{bad json"), "");
  assert.equal(parseBaseline("{}"), "");
  assert.equal(parseBaseline(JSON.stringify({ baseline: {} })), "");
});

test("readBaseline 读不到文件时使用随包基线（安装版场景）", () => {
  const missing = path.join(os.tmpdir(), "tangli-no-such-state-" + Date.now() + ".json");
  assert.equal(readBaseline(missing), FALLBACK_BASELINE.version);
});

test("readBaseline 从存在的 state.json 读取真实基线", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tangli-baseline-"));
  const file = path.join(dir, "state.json");
  fs.writeFileSync(file, JSON.stringify({ baseline: { version: "1.5.2" } }), "utf8");
  assert.equal(readBaseline(file), "1.5.2");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("resolveBaseline 关键回归：候选无效时绝不回退到定制版号", () => {
  // 这正是截图中的 bug：原版基线读不到时错误显示为 1.4.15/1.4.16。
  assert.equal(resolveBaseline("", "1.4.16"), "1.4.0");
  assert.equal(resolveBaseline(null, "1.4.15"), "1.4.0");
  assert.equal(resolveBaseline("bad", "1.4.16"), "1.4.0");
});

test("resolveBaseline 有合法候选时使用候选", () => {
  assert.equal(resolveBaseline("1.4.1", "1.4.16"), "1.4.1");
  assert.equal(resolveBaseline("v1.4.0", "1.4.16"), "1.4.0");
});
