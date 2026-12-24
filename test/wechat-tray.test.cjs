"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { TRAY_COOLDOWN_MS, parseTrayLine, createTrayDetector } = require("../wechat-tray");

test("parseTrayLine handles tray / ready / unavailable channels", () => {
  assert.deepEqual(parseTrayLine("tray|微信|abc123"), { channel: "tray", name: "微信", hash: "abc123" });
  assert.equal(parseTrayLine("tray|A|B|extra").hash, "B");
  assert.equal(parseTrayLine("ready|tray").channels, "tray");
  assert.equal(parseTrayLine("unavailable").channel, "unavailable");
  assert.equal(parseTrayLine("garbage"), null);
  assert.equal(parseTrayLine(null), null);
});

test("parseTrayLine sanitizes name and hash length", () => {
  const row = parseTrayLine("tray|" + "a".repeat(200) + "|" + "b".repeat(100));
  assert.equal(row.name.length, 80);
  assert.equal(row.hash.length, 40);
});

test("TrayDetector fires on silent -> message transition", () => {
  const d = createTrayDetector({ cooldownMs: 0 });
  assert.equal(d.sample("silent", 1000), false); // baseline
  assert.equal(d.sample("silent", 1100), false); // still silent
  assert.equal(d.sample("badge", 1200), true);   // became "has message"
  assert.equal(d.sample("badge", 1300), false);  // latched
  assert.equal(d.sample("badge2", 1400), false); // still in message state
});

test("TrayDetector rearms after icon returns to silent", () => {
  const d = createTrayDetector({ cooldownMs: 0 });
  d.sample("silent", 0);
  assert.equal(d.sample("badge", 100), true);
  assert.equal(d.sample("silent", 200), false); // back to silent
  assert.equal(d.sample("badge", 300), true);   // new message fires again
});

test("TrayDetector cooldown suppresses rapid flapping", () => {
  const d = createTrayDetector({ cooldownMs: 4000 });
  d.sample("silent", 0);
  assert.equal(d.sample("badge", 1000), true);   // first message fires
  d.sample("silent", 1100);                     // unlock
  assert.equal(d.sample("badge", 2000), false);  // within cooldown, suppressed
  d.sample("silent", 2100);                     // unlock again
  assert.equal(d.sample("badge", 5200), true);   // after cooldown, fires
});

test("TrayDetector ignores empty hashes and reset clears state", () => {
  const d = createTrayDetector({ cooldownMs: 0 });
  assert.equal(d.sample("", 0), false);
  assert.equal(d.sample("silent", 10), false); // baseline set despite earlier empty
  d.reset();
  assert.equal(d.sample("badge", 20), false); // new baseline after reset
  assert.equal(d.sample("other", 30), true);
});

test("TrayDetector fires on UIA name change with unchanged glyph hash", () => {
  const d = createTrayDetector({ cooldownMs: 0 });
  assert.equal(d.sample({ name: "微信", hash: "silent" }, 1000), false); // baseline
  assert.equal(d.sample({ name: "微信", hash: "silent" }, 1100), false);
  // Windows 11 exposes the unread badge via the icon name, not the glyph.
  assert.equal(d.sample({ name: "微信 - 1 条新消息", hash: "silent" }, 1200), true);
  assert.equal(d.sample({ name: "微信 - 1 条新消息", hash: "silent" }, 1300), false);
  assert.equal(d.sample({ name: "微信", hash: "silent" }, 1400), false); // back to silent
  assert.equal(d.sample({ name: "微信 - 2 条新消息", hash: "silent" }, 1500), true);
});

test("TrayDetector consumes stable-watch protocol events without false positives", () => {
  const d = createTrayDetector({ cooldownMs: 4000 });
  // The watcher only emits stable states; a long run of the silent baseline
  // must never fire, even when the glyph hash itself drifts slightly.
  assert.equal(d.sample(parseTrayLine("tray|微信|0ecdaab43811ff32c"), 0), false);
  for (let t = 700; t <= 14000; t += 700) {
    assert.equal(d.sample(parseTrayLine("tray|微信|0ecdaab43811ff32c"), t), false);
  }
  assert.equal(d.sample(parseTrayLine("tray|微信|41e445ad6106417f"), 14700), true);
});

test("default cooldown is exported", () => {
  assert.equal(TRAY_COOLDOWN_MS, 4000);
});
