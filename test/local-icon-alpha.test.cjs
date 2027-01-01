"use strict";

// 校验本地国风节气图标是干净的透明 PNG：印章素材原本自带 84×124 浅灰/白棋盘底，
// 旧切图会在面板里露出白底小方块；按朱红投影定位真实包围盒并按饱和度提取后，
// 只保留完整椭圆印面与外圈飞白弧，白文与棋盘底一并透明化，上下左右无裁切残缺。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const root = path.join(__dirname, "..");
const assets = path.join(root, "web", "assets");
const C = require(path.join(root, "web", "festival-calendar.js"));
const STEMS = C.TERMS.map((t) => t.key.replace(/^term-/, ""));

// 仅支持 Electron canvas 导出的 8-bit RGBA / 非隔行 PNG，足够覆盖本地图标。
function decodeRGBA(buf) {
  assert.equal(buf.slice(1, 4).toString("ascii"), "PNG");
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  assert.equal(buf[24], 8, "8-bit");
  assert.equal(buf[25], 6, "RGBA");
  assert.equal(buf[28], 0, "non-interlaced");
  let off = 8;
  const idat = [];
  while (off + 12 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.slice(off + 4, off + 8).toString("ascii");
    if (type === "IDAT") idat.push(buf.slice(off + 8, off + 8 + len));
    off += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * 4, out = Buffer.alloc(h * stride);
  let p = 0;
  for (let y = 0; y < h; y++) {
    const filter = raw[p++];
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? out[y * stride + x - 4] : 0;
      const b = y > 0 ? out[(y - 1) * stride + x] : 0;
      const c = x >= 4 && y > 0 ? out[(y - 1) * stride + x - 4] : 0;
      let v = raw[p++];
      if (filter === 1) v = (v + a) & 255;
      else if (filter === 2) v = (v + b) & 255;
      else if (filter === 3) v = (v + ((a + b) >> 1)) & 255;
      else if (filter === 4) {
        const pp = a + b - c;
        const pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c);
        v = (v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
      } else assert.equal(filter, 0, "unsupported PNG filter");
      out[y * stride + x] = v;
    }
  }
  return { w, h, data: out };
}

const alpha = (img, x, y) => img.data[(y * img.w + x) * 4 + 3];
function rowSpan(img, y) {
  let first = -1, last = -1, count = 0;
  for (let x = 0; x < img.w; x++) if (alpha(img, x, y) > 20) {
    if (first < 0) first = x;
    last = x; count++;
  }
  return { width: last - first + 1, count, first, last };
}

test("every solar-term seal is a clean transparent oval without the checkerboard backing", () => {
  for (const stem of STEMS) {
    const file = path.join(assets, "term-seal-" + stem + ".png");
    const img = decodeRGBA(fs.readFileSync(file));
    assert.equal(img.w, 128);
    assert.equal(img.h, 128);
    // 旧切图四角是浅灰棋盘底（alpha 255），重切后必须完全透明。
    for (const [x, y] of [[0, 0], [127, 0], [0, 127], [127, 127], [2, 64], [125, 64]]) {
      assert.equal(alpha(img, x, y), 0, `${stem}: corner/side pixel ${x},${y} must be transparent`);
    }
    let opaque = 0;
    for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) if (alpha(img, x, y) > 20) opaque++;
    const ratio = opaque / (img.w * img.h);
    assert.ok(ratio > 0.35 && ratio < 0.72, `${stem}: opaque ratio ${ratio.toFixed(3)}`);
    // 椭圆中部的行宽应显著大于顶部行宽；旧的矩形棋盘底各行列宽几乎一致。
    const top = rowSpan(img, 12), middle = rowSpan(img, 64);
    assert.ok(middle.width > top.width * 1.4,
      `${stem}: oval profile expected, got top=${top.width} middle=${middle.width}`);
    assert.ok(middle.first < 30 && middle.last > 94, `${stem}: seal should fill the canvas`);
    // 椭圆垂直方向必须抵近画布顶/底（旧均分格切图会切掉印章上沿与上部笔画）。
    let firstY = 128, lastY = -1;
    for (let y = 0; y < img.h; y++) if (rowSpan(img, y).count > 0) {
      if (y < firstY) firstY = y;
      lastY = y;
    }
    assert.ok(firstY <= 4 && lastY >= 123, `${stem}: oval vertically clipped (${firstY}..${lastY})`);
    // 外圈断续飞白弧上下完整且水平居中。
    const arcTop = rowSpan(img, 10), arcBottom = rowSpan(img, 117);
    assert.ok(arcTop.width >= 38 && arcBottom.width >= 38,
      `${stem}: top/bottom arc is missing (${arcTop.width}, ${arcBottom.width})`);
    assert.ok(Math.abs(arcTop.first + arcTop.last - 127) <= 6 &&
      Math.abs(middle.first + middle.last - 127) <= 6,
      `${stem}: oval is not horizontally centered`);
  }
});

test("lantern icons keep a transparent background", () => {
  for (const stem of STEMS) {
    const img = decodeRGBA(fs.readFileSync(path.join(assets, "term-lantern-" + stem + ".png")));
    for (const [x, y] of [[0, 0], [127, 0], [0, 127], [127, 127]]) {
      assert.equal(alpha(img, x, y), 0, `${stem}: corner ${x},${y} must be transparent`);
    }
    assert.ok(rowSpan(img, 64).width > 50, `${stem}: lantern body is missing`);
  }
});
