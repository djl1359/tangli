"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  SOURCE_ORDER, normalizeSources, totalUnreadCount, aggregateUnread,
  composeBadgeBitmap, badgeForCount,
} = require("../unread-aggregation");

function blankBitmap(w = 32, h = 32) {
  return Buffer.alloc(w * h * 4, 180);
}

test("多来源并发聚合成「微信 2 · QQ 1」，单一来源保留原语义", () => {
  assert.deepEqual(normalizeSources(["qq", "wechat", "wechat"]), ["wechat", "qq"]);
  assert.deepEqual(SOURCE_ORDER, ["wechat", "qq", "system"]);
  const a = aggregateUnread(["wechat", "qq"], { wechat: 2, qq: 1 });
  assert.equal(a.count, 3);
  assert.equal(a.text, "微信 2 · QQ 1有新消息 · 点击忽略");
  const b = aggregateUnread(["wechat"], { wechat: 1 });
  assert.equal(b.text, "微信 1 · 点击忽略");
  const c = aggregateUnread(["wechat", "system"], {});
  assert.equal(c.count, 0);
  assert.equal(c.text, "微信 · 系统通知有新消息 · 点击忽略");
  assert.equal(totalUnreadCount(["wechat", "qq", "system"], { wechat: 2, qq: -1, system: "x" }), 2);
  assert.deepEqual(aggregateUnread([]), { sources: [], count: 0, text: "" });
});

test("托盘角标仅在有未读时改动位图，并保留原位图不变", () => {
  const base = blankBitmap();
  assert.equal(composeBadgeBitmap(base, 32, 32, 0), base);
  const one = composeBadgeBitmap(base, 32, 32, 1);
  assert.notEqual(one, base);
  assert.equal(base.every((v) => v === 180), true, "不得修改输入位图");
  // 角标右下角出现红色，中心白色数字
  const px = (buf, x, y) => Array.from(buf.slice((y * 32 + x) * 4, (y * 32 + x) * 4 + 4));
  const red = px(one, 17, 23);
  assert.ok(red[0] > 200 && red[1] < 100 && red[2] < 100, "角标应为红色底");
  const white = px(one, 23, 23);
  assert.ok(white[0] > 240 && white[1] > 240 && white[2] > 240, "数字应为白色");
  const two = composeBadgeBitmap(base, 32, 32, 12);
  assert.notDeepEqual(two, one, "不同数量应生成不同角标");
  assert.equal(composeBadgeBitmap(Buffer.alloc(7), 32, 32, 3).length, 7);
});

test("badgeForCount 借助 Electron nativeImage 生成新图标", () => {
  const base = { getSize: () => ({ width: 32, height: 32 }), toBitmap: () => blankBitmap() };
  const fakeElectron = {
    nativeImage: {
      createFromBitmap: (buf, meta) => ({ buf, meta }),
    },
  };
  assert.equal(badgeForCount(base, 0, fakeElectron), base);
  const badged = badgeForCount(base, 5, fakeElectron);
  assert.equal(badged.meta.width, 32);
  assert.equal(badged.buf.length, 32 * 32 * 4);
  assert.equal(badgeForCount(null, 5, fakeElectron), null);
});
