"use strict";

// 校验三张本机「24 节气创意艺术字」切图与逐格映射：24 个节气各占唯一源格，
// 按真实行/格/字边界自动定位并以连通域整块归属，插画元素完整不截断，
// 竖排 128×256 / 横排 256×128 透明 PNG 与 WebP 清单齐备，四角与边缘干净透明。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const root = path.join(__dirname, "..");
const web = path.join(root, "web");
const C = require(path.join(web, "festival-calendar.js"));
const P = require(path.join(web, "festival-panel-content.js"));
const manifest = JSON.parse(fs.readFileSync(path.join(web, "image-manifest.json"), "utf8"));
const reportPath = path.join(root, "dist", "term-art.json");
const report = fs.existsSync(reportPath) ? JSON.parse(fs.readFileSync(reportPath, "utf8")) : null;

function decodeRGBA(buf) {
  assert.equal(buf.slice(1, 4).toString("ascii"), "PNG");
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  assert.equal(buf[24], 8);
  assert.equal(buf[25], 6);
  let off = 8;
  const idat = [];
  while (off + 12 <= buf.length) {
    const len = buf.readUInt32BE(off);
    if (buf.slice(off + 4, off + 8).toString("ascii") === "IDAT") idat.push(buf.slice(off + 8, off + 8 + len));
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
      } else assert.equal(filter, 0);
      out[y * stride + x] = v;
    }
  }
  return { w, h, data: out };
}

test("24 solar-term art names map bijectively to source cells in 1.jpg / 2.jpg / 3.jpg", (t) => {
  if (!report) { t.skip("local icon provenance report is local-only"); return; }
  assert.deepEqual(report.sizes.map((s) => s[0]), ["1.jpg", "2.jpg", "3.jpg"]);
  for (const size of report.sizes) assert.deepEqual(size.slice(1), [500, 666]);
  const stems = C.TERMS.map((t) => t.key.replace(/^term-/, ""));
  assert.deepEqual(Object.keys(report.mapping).sort(), stems.slice().sort());
  const used = new Set();
  for (const [stem, [file, row, col]] of Object.entries(report.mapping)) {
    assert.ok(["1.jpg", "2.jpg", "3.jpg"].includes(file));
    assert.ok(row >= 0 && row < 5 && col >= 0 && col < 2);
    const id = file + ":" + row + ":" + col;
    assert.ok(!used.has(id), "duplicate source cell " + id);
    used.add(id);
  }
  assert.equal(used.size, 24);
  // 1.jpg 三格曾按插画误配成循环错位，按字形与配图核定：
  //   [1,0] 荷叶莲花 + 处/暑 = 处暑；[1,1] 橙子枫叶 + 立/秋 = 立秋；[2,1] 玉米松鼠 + 秋/分 = 秋分
  assert.deepEqual(report.mapping.chushu, ["1.jpg", 1, 0]);
  assert.deepEqual(report.mapping.liqiu, ["1.jpg", 1, 1]);
  assert.deepEqual(report.mapping.qiufen, ["1.jpg", 2, 1]);
  assert.match(report.source, /RjDir/);
  assert.ok(fs.existsSync(path.join(report.source, "1.jpg")));
  assert.ok(fs.existsSync(path.join(report.source, "2.jpg")));
  assert.ok(fs.existsSync(path.join(report.source, "3.jpg")));
  assert.match(fs.readFileSync(path.join(root, "tools", "import-term-art.cjs"), "utf8"), /ART_CELLS/);
});

test("all 48 art name PNGs are transparent, sized, and mapped in the WebP manifest", () => {
  for (const t of C.TERMS) {
    for (const [vertical, w, h] of [[true, 128, 256], [false, 256, 128]]) {
      const rel = P.artNameFor(t.key, vertical);
      const img = decodeRGBA(fs.readFileSync(path.join(web, rel)));
      assert.equal(img.w, w, rel);
      assert.equal(img.h, h, rel);
      const alpha = (x, y) => img.data[(y * img.w + x) * 4 + 3];
      for (const [x, y] of [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]]) {
        assert.equal(alpha(x, y), 0, `${rel}: corner ${x},${y} must be transparent`);
      }
      let opaque = 0;
      for (let i = 3; i < img.data.length; i += 4) if (img.data[i] > 20) opaque++;
      const ratio = opaque / (w * h);
      assert.ok(ratio > 0.06 && ratio < 0.65, `${rel}: unexpected ink ratio ${ratio.toFixed(3)}`);
      const entry = manifest.files[rel];
      assert.ok(entry, "missing manifest entry: " + rel);
      assert.equal(entry.webp, rel.replace(/\.png$/, ".webp"));
      assert.ok(fs.existsSync(path.join(web, entry.webp)));
    }
  }
});

// 提取字图（半张竖排图）中满足颜色条件的 8 连通域，用于验证插画元素是否完整。
function colorBlobs(img, half, predicate) {
  const W = img.w, H = 128, seen = new Uint8Array(W * H), blobs = [];
  const ok = (x, y) => {
    const p = ((y + half * 128) * W + x) * 4, d = img.data;
    return d[p + 3] > 60 && predicate(d[p], d[p + 1], d[p + 2]);
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const start = y * W + x;
    if (seen[start] || !ok(x, y)) continue;
    const stack = [[x, y]];
    seen[start] = 1;
    let size = 0, x0 = W, x1 = -1, y0 = H, y1 = -1;
    while (stack.length) {
      const [px, py] = stack.pop();
      size++;
      if (px < x0) x0 = px; if (px > x1) x1 = px;
      if (py < y0) y0 = py; if (py > y1) y1 = py;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = px + dx, ny = py + dy;
        if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
        const ni = ny * W + nx;
        if (!seen[ni] && ok(nx, ny)) { seen[ni] = 1; stack.push([nx, ny]); }
      }
    }
    blobs.push({ size, w: x1 - x0 + 1, h: y1 - y0 + 1 });
  }
  return blobs.sort((a, b) => b.size - a.size);
}

test("art cutters use detected real row/glyph boundaries instead of fixed halves", (t) => {
  if (!report) { t.skip("local icon provenance report is local-only"); return; }
  assert.ok(report.layout && report.geometry, "layout/geometry provenance required");
  for (const [file, lay] of Object.entries(report.layout)) {
    assert.ok(Array.isArray(lay.rowBounds) && lay.rowBounds.length >= 3, file);
    assert.ok(lay.rowBounds.every((v, i) => i === 0 || v > lay.rowBounds[i - 1]), file);
    // 原图 5 行并非 666/5 均分：相邻行边界间距不得全为 133.2
    assert.ok(lay.rowBounds.some((v, i) => i > 0 && Math.abs(v - lay.rowBounds[i - 1] - 666 / 5) > 2), file);
    assert.ok(lay.colMid > 200 && lay.colMid < 280, file + " colMid=" + lay.colMid);
  }
  let adaptive = 0;
  for (const [key, g] of Object.entries(report.geometry)) {
    assert.deepEqual(g.box, g.box.map(Number));
    const [x0, , x1] = g.box;
    const mid = (x0 + x1) / 2;
    assert.ok(g.split > x0 + (x1 - x0) * 0.25 && g.split < x0 + (x1 - x0) * 0.75,
      key + " split out of range: " + g.split);
    if (Math.abs(g.split - mid) > 4) adaptive++;
  }
  assert.ok(adaptive >= 18, "most glyph splits should be adaptive, got " + adaptive);
  assert.match(fs.readFileSync(path.join(root, "tools", "import-term-art.cjs"), "utf8"), /owner\[i\] = side/);
});

test("illustration elements stay whole instead of being sliced at half-cell boundaries", () => {
  const brown = (r, g, b) => r > 90 && r < 195 && g > 45 && g < 135 && b > 20 && b < 110 && r > g && g > b;
  const red = (r, g, b) => r > 165 && g < 125 && b < 115 && r > g + 70;
  const art = (key) => decodeRGBA(fs.readFileSync(path.join(web, "assets", "term-art-" + key + ".png")));

  // 惊蛰：蜗牛完整落在「蛰」字一侧，呈圆形大块而非被中线劈开的窄半壳
  const jingzhe = colorBlobs(art("jingzhe"), 1, brown)[0];
  assert.ok(jingzhe && jingzhe.size >= 1200 && jingzhe.w >= 45 && jingzhe.h >= 40,
    "jingzhe snail should be intact: " + JSON.stringify(jingzhe));

  // 小暑：两片西瓜分属「小」「暑」，各自完整而非各剩半片
  const xiaoshu = art("xiaoshu");
  for (const half of [0, 1]) {
    const melon = colorBlobs(xiaoshu, half, red)[0];
    assert.ok(melon && melon.size >= 180 && melon.w >= 18 && melon.h >= 18,
      `xiaoshu watermelon slice ${half} should be intact: ` + JSON.stringify(melon));
  }

  // 小满：南瓜完整落在「满」字一侧，麦穗归「小」字一侧
  const xiaoman = art("xiaoman");
  const pumpkin = colorBlobs(xiaoman, 1, brown)[0];
  assert.ok(pumpkin && pumpkin.size >= 600 && pumpkin.w >= 28 && pumpkin.h >= 35,
    "xiaoman pumpkin should be intact: " + JSON.stringify(pumpkin));
});
