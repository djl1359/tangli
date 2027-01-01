"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const web = path.join(root, "web");
const C = require(path.join(web, "festival-calendar.js"));
const P = require(path.join(web, "festival-panel-content.js"));
const manifest = JSON.parse(fs.readFileSync(path.join(web, "image-manifest.json"), "utf8"));
// 切图溯源报告与本机素材目录只在开发机存在；CI 上跳过报告相关断言。
const reportPath = path.join(root, "dist", "local-icons.json");
const report = fs.existsSync(reportPath) ? JSON.parse(fs.readFileSync(reportPath, "utf8")) : null;

const TERM_STEMS = C.TERMS.map((t) => t.key.replace(/^term-/, ""));
const GRID_ORDER = ["lichun", "yushui", "jingzhe", "chunfen", "qingming", "guyu",
  "lixia", "xiaoman", "mangzhong", "xiazhi", "xiaoshu", "dashu",
  "liqiu", "chushu", "bailu", "qiufen", "hanlu", "shuangjiang",
  "lidong", "xiaoxue", "daxue", "dongzhi", "xiaohan", "dahan"];

test("local guofeng icon sets cover exactly the 24 solar terms", () => {
  assert.equal(GRID_ORDER.length, 24);
  assert.deepEqual(GRID_ORDER.slice().sort(), TERM_STEMS.slice().sort());
  if (report) {
    assert.equal(report.count, 48);
    assert.equal(report.files.length, 48);
    assert.equal(report.sealSize[0], 800);
    assert.equal(report.lanternSize[0], 800);
  }
  for (const stem of TERM_STEMS) {
    assert.equal(P.localIconFor("term-" + stem), "assets/term-seal-" + stem + ".png");
    assert.equal(P.lanternFor("term-" + stem), "assets/term-lantern-" + stem + ".png");
  }
  for (const key of C.KEYS) {
    assert.equal(P.localIconFor(key), "", "festival entries keep the web icon");
    assert.equal(P.lanternFor(key), "");
  }
});

test("every localised icon is a 128x128 transparent PNG with a WebP mapping", () => {
  for (const stem of TERM_STEMS) {
    for (const prefix of ["term-seal-", "term-lantern-"]) {
      const rel = "assets/" + prefix + stem + ".png";
      const file = path.join(web, rel);
      assert.ok(fs.existsSync(file), "missing " + rel);
      const buf = fs.readFileSync(file);
      assert.equal(buf[0], 0x89);
      assert.equal(buf[1], 0x50);
      assert.equal(buf.readUInt32BE(16), 128);
      assert.equal(buf.readUInt32BE(20), 128);
      assert.ok(buf.length > 3000, "suspiciously small: " + rel);
      const entry = manifest.files[rel];
      assert.ok(entry, "missing manifest entry: " + rel);
      assert.equal(entry.width, 128);
      assert.equal(entry.height, 128);
      assert.equal(entry.webp, "assets/" + prefix + stem + ".webp");
      assert.ok(fs.existsSync(path.join(web, entry.webp)), "missing webp: " + entry.webp);
    }
  }
  assert.equal(Object.keys(manifest.files).filter((k) => /term-(seal|lantern)-/.test(k)).length, 48);
  if (report) {
    assert.equal(report.files.filter((f) => f.file.startsWith("term-seal-")).length, 24);
    assert.equal(report.files.filter((f) => f.file.startsWith("term-lantern-")).length, 24);
  }
});

test("import tool keeps the source directory read-only and records provenance", (t) => {
  const tool = fs.readFileSync(path.join(root, "tools", "import-local-icons.cjs"), "utf8");
  assert.match(tool, /D:\/RjDir\/UserData\/Downloads/);
  assert.match(tool, /5\.webp/);
  assert.match(tool, /6\.png/);
  assert.match(tool, /GRID_ORDER/);
  assert.match(tool, /inkRuns/, "seal grid is located by red ink projection, not uniform cells");
  if (!report) { t.skip("local icon provenance report is local-only"); return; }
  assert.match(report.source, /RjDir/);
  assert.ok(fs.existsSync(path.join(report.source, "5.webp")));
  assert.ok(fs.existsSync(path.join(report.source, "6.png")));
});
