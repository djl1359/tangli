"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const web = path.join(root, "web");
const C = require(path.join(web, "festival-calendar.js"));
const P = require(path.join(web, "festival-panel-content.js"));

test("content table covers every festival and solar term exactly once", () => {
  const calendarKeys = C.ENTRIES.map((e) => e.key).sort();
  const contentKeys = P.KEYS.slice().sort();
  assert.deepEqual(contentKeys, calendarKeys);
  assert.equal(contentKeys.length, 41);
  assert.equal(new Set(contentKeys).size, 41);
  assert.equal(C.KEYS.length, 17);
  assert.equal(C.TERM_KEYS.length, 24);
});

test("every entry supplies a summary, blessing, proverb and localised icon", () => {
  for (const key of P.KEYS) {
    const c = P.contentFor(key);
    assert.ok(c, "missing content: " + key);
    assert.ok(c.summary.length >= 20, "summary too short: " + key);
    assert.ok(c.blessing.length >= 6, "blessing too short: " + key);
    assert.ok(c.proverb.length >= 6, "proverb too short: " + key);
    assert.equal(c.icon, "assets/festival-icon-" + key + ".png");
    const file = path.join(web, c.icon);
    assert.ok(fs.existsSync(file), "missing icon: " + c.icon);
    const buf = fs.readFileSync(file);
    assert.ok(buf.length > 100, "icon too small: " + c.icon);
    assert.equal(buf[0], 0x89);
    assert.equal(buf[1], 0x50); // PNG 魔数
  }
  assert.equal(fs.readdirSync(path.join(web, "assets")).filter((n) => /^festival-icon-.*\.png$/.test(n)).length, 41);
  assert.ok(fs.readFileSync(path.join(web, "assets", "ICONS-LICENSE.txt"), "utf8").includes("CC BY 4.0"));
});

test("icon provenance report matches the localised files", (t) => {
  // 溯源报告由 tools/fetch-festival-icons.cjs 在本机生成（dist/ 不入库），CI 无此文件。
  const reportPath = path.join(root, "dist", "festival-icons.json");
  if (!fs.existsSync(reportPath)) { t.skip("icon provenance report is local-only"); return; }
  const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
  assert.equal(report.count, 41);
  assert.match(report.source, /twemoji/);
  assert.match(report.license, /CC-BY 4.0/);
  assert.equal(report.icons.length, 41);
  for (const item of report.icons) {
    assert.equal(item.file, "festival-icon-" + item.key + ".png");
    assert.ok(P.KEYS.includes(item.key));
    assert.equal(item.bytes, fs.statSync(path.join(web, "assets", item.file)).size);
  }
});

test("small icon PNGs are served directly, not added to the WebP manifest", () => {
  // webp-assets.cjs 只在 WebP 明显更小时才写入清单；72x72 图标走 PNG 直出。
  const manifest = JSON.parse(fs.readFileSync(path.join(web, "image-manifest.json"), "utf8"));
  const icons = Object.keys(manifest.files).filter((k) => k.includes("festival-icon-"));
  assert.deepEqual(icons, []);
});

test("page wiring loads the panel and its settings", () => {
  const html = fs.readFileSync(path.join(web, "index.html"), "utf8");
  assert.match(html, /id="festival-panel" class="festival-panel hidden"/);
  assert.match(html, /id="festival-panel-enabled" type="checkbox"/);
  assert.match(html, /id="festival-panel-opacity" type="range"/);
  assert.match(html, /id="festival-panel-edge" type="range" min="0" max="100"/);
  assert.match(html, /id="festival-panel-vertical" type="checkbox"/);
  const order = [html.indexOf('src="tip-palette.js'), html.indexOf('src="festival-calendar.js'),
    html.indexOf('src="festival-panel-content.js'), html.indexOf('src="festival-panel.js')];
  assert.ok(order.every((n) => n >= 0), "all four scripts must be loaded");
  assert.ok(order[0] < order[1] && order[1] < order[2] && order[2] < order[3], "script order matters");
});

test("stylesheet keeps the name on top and the small copy in distinct fonts", () => {
  const css = fs.readFileSync(path.join(web, "style.css"), "utf8");
  assert.match(css, /\.festival-panel\s*\{[^}]*width:\s*33\.333vw/s);
  assert.match(css, /\.fp-name\s*\{[^}]*z-index:\s*3/s);
  assert.match(css, /\.fp-name\s*\{[^}]*font-size:\s*clamp\(52px/s);
  assert.match(css, /\.fp-name\s*\{[^}]*"STSong"/s);
  assert.match(css, /\.fp-summary\s*\{[^}]*"Microsoft YaHei"/s);
  assert.match(css, /\.fp-blessing\s*\{[^}]*"KaiTi"/s);
  assert.match(css, /\.fp-proverb\s*\{[^}]*"KaiTi"/s);
  assert.match(css, /\.fp-wash\s*\{[^}]*opacity:\s*var\(--fp-opacity\)/s);
});

test("multi-day themes provide distinct blessing and proverb for every day, including the eve", () => {
  const multi = C.ENTRIES.filter((e) => e.days > 1);
  assert.equal(multi.length, 10);
  for (const entry of multi) {
    const list = P.variantsFor(entry.key);
    assert.ok(list, "missing daily copy: " + entry.key);
    assert.equal(list.length, entry.days + 1, "eve + every festival day required: " + entry.key);
    const labels = new Set(), blessings = new Set(), proverbs = new Set();
    for (const [label, blessing, proverb] of list) {
      assert.ok(label && label.length >= 2, "empty day label: " + entry.key);
      assert.ok(blessing.length >= 6, "short blessing: " + entry.key);
      assert.ok(proverb.length >= 6, "short proverb: " + entry.key);
      labels.add(label); blessings.add(blessing); proverbs.add(proverb);
    }
    assert.equal(labels.size, list.length, "day labels must differ: " + entry.key);
    assert.equal(blessings.size, list.length, "blessings must differ daily: " + entry.key);
    assert.equal(proverbs.size, list.length, "proverbs must differ daily: " + entry.key);
    for (let i = 0; i < list.length; i++) {
      const c = P.contentFor(entry.key, i - 1);
      assert.equal(c.dayLabel, list[i][0]);
      assert.equal(c.blessing, list[i][1]);
      assert.equal(c.proverb, list[i][2]);
      assert.equal(c.variantIndex, i);
      assert.equal(c.icon, "assets/festival-icon-" + entry.key + ".png");
      assert.ok(c.summary.length >= 20, "shared summary must stay intact");
    }
  }
});

test("contentFor clamps dayIndex and keeps base copy for single-day themes", () => {
  const mid = P.variantsFor("midautumn");
  assert.equal(P.contentFor("midautumn", -99).variantIndex, 0);
  assert.equal(P.contentFor("midautumn", 99).variantIndex, mid.length - 1);
  assert.equal(P.contentFor("midautumn", 0).blessing, mid[1][1]);
  assert.equal(P.contentFor("midautumn", 1).blessing, mid[2][1]);
  assert.notEqual(P.contentFor("midautumn", -1).blessing, P.contentFor("midautumn", 0).blessing);
  for (const entry of C.ENTRIES.filter((e) => e.days === 1)) {
    const c = P.contentFor(entry.key, 0);
    assert.equal(c.blessing, P.CONTENT[entry.key].blessing);
    assert.equal(c.dayLabel, "");
    assert.equal(P.variantsFor(entry.key), null);
  }
  assert.equal(P.contentFor("not-a-key", 0), null);
});

test("stylesheet keeps a continuous horizontal wash and the guofeng vertical layout", () => {
  const css = fs.readFileSync(path.join(web, "style.css"), "utf8");
  assert.match(css, /\.festival-panel\s*\{[^}]*--fp-edge:\s*0/s);
  assert.match(css, /\.fp-wash\s*\{[^}]*linear-gradient\(90deg/s);
  assert.match(css, /\.fp-wash\s*\{[^}]*rgba\(252, 251, 247, var\(--fp-edge\)\)/s);
  assert.match(css, /\.festival-panel\.fp-vertical \.fp-art\s*\{[^}]*display:\s*grid/s);
  assert.match(css, /\.festival-panel\.fp-vertical \.fp-art \.fp-name\s*\{[^}]*writing-mode:\s*vertical-rl/s);
  assert.match(css, /\.festival-panel\.fp-vertical \.fp-art \.fp-name\s*\{[^}]*background-clip:\s*text/s);
  assert.match(css, /\.festival-panel\.fp-vertical \.fp-art \.fp-seal\s*\{[^}]*grid-row:\s*2/s);
  assert.match(css, /\.fp-blessing-col\s*\{[^}]*"STKaiti"/s);
  assert.match(css, /\.fp-day-label\s*\{[^}]*"KaiTi"/s);
  assert.match(css, /\.fp-summary\s*\{[^}]*text-shadow:\s*0 0 6px/s);
});
