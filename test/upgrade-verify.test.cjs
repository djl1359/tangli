"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  CUSTOM_FEATURES, verifyMarkers, verifyFromHits, parseVerifyLine,
} = require("../upgrade-verify");

test("CUSTOM_FEATURES 覆盖关键定制功能且指纹非空", () => {
  assert.ok(CUSTOM_FEATURES.length >= 5);
  for (const f of CUSTOM_FEATURES) {
    assert.ok(f.key && f.label && f.marker, "feature fields complete: " + f.key);
  }
  const keys = CUSTOM_FEATURES.map((f) => f.key);
  assert.equal(new Set(keys).size, keys.length, "no duplicate keys");
});

test("verifyMarkers 全部命中时 ok", () => {
  const content = CUSTOM_FEATURES.map((f) => f.marker).join("\n");
  const result = verifyMarkers(content);
  assert.equal(result.ok, true);
  assert.deepEqual([...result.missing], []);
});

test("verifyMarkers 缺失指纹时列出功能名", () => {
  const content = CUSTOM_FEATURES.slice(1).map((f) => f.marker).join("\n");
  const result = verifyMarkers(content);
  assert.equal(result.ok, false);
  assert.deepEqual([...result.missing], [CUSTOM_FEATURES[0].label]);
});

test("verifyMarkers 对空内容返回全部缺失", () => {
  const result = verifyMarkers("");
  assert.equal(result.ok, false);
  assert.equal(result.missing.length, CUSTOM_FEATURES.length);
});

test("verifyFromHits 按 key 判定", () => {
  const hits = {};
  for (const f of CUSTOM_FEATURES) hits[f.key] = true;
  assert.equal(verifyFromHits(hits).ok, true);
  hits["wechat-notify"] = false;
  const result = verifyFromHits(hits);
  assert.equal(result.ok, false);
  assert.deepEqual([...result.missing], ["微信消息分层检测"]);
});

test("parseVerifyLine 解析 ok 行", () => {
  const result = parseVerifyLine("verify|ok");
  assert.equal(result.ok, true);
  assert.deepEqual([...result.missing], []);
});

test("parseVerifyLine 解析 missing 行并映射为功能名", () => {
  const result = parseVerifyLine("verify|missing|wechat-notify,notice-marquee");
  assert.equal(result.ok, false);
  assert.deepEqual([...result.missing], ["微信消息分层检测", "消息走马灯"]);
});

test("parseVerifyLine 未知 key 原样保留", () => {
  const result = parseVerifyLine("verify|missing|unknown-feature");
  assert.equal(result.ok, false);
  assert.deepEqual([...result.missing], ["unknown-feature"]);
});

test("parseVerifyLine 对无效行返回 null", () => {
  assert.equal(parseVerifyLine("garbage"), null);
  assert.equal(parseVerifyLine(""), null);
});
