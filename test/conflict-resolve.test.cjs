"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const {
  unifiedDiff, parseUnifiedDiff, applyHunks, parseConflicts,
  resolveConflict, transplantUpstreamChanges,
} = require("../tools/conflict-resolve.cjs");

const root = path.resolve(__dirname, "..");

function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

test("unifiedDiff + applyHunks transplants upstream changes", () => {
  const base = "a\nkeep1\nold\nkeep2\n";
  const upstream = "a\nkeep1\nnew\nkeep2\n";
  const local = "a\nkeep1\nlocal-extra\nold\nkeep2\n";
  const hunks = parseUnifiedDiff(unifiedDiff(base, upstream, "x.js"));
  const out = applyHunks(local.split("\n").filter((x) => x !== ""), hunks);
  assert.ok(out.includes("new"));
  assert.ok(out.includes("local-extra"));
  assert.ok(!out.includes("old"));
});

test("parseConflicts reads diff3 markers", () => {
  const text = "head\n<<<<<<< local\nL\n||||||| base\nB\n=======\nU\n>>>>>>> upstream\ntail\n";
  const { blocks } = parseConflicts(text);
  assert.equal(blocks.length, 1);
  assert.deepEqual(blocks[0].localLines, ["L"]);
  assert.deepEqual(blocks[0].baseLines, ["B"]);
  assert.deepEqual(blocks[0].upstreamLines, ["U"]);
});

test("main.js conflict keeps local requires and adds upstream require", () => {
  const merged = [
    "const a = 1;",
    "<<<<<<< main.js（本机）",
    "const { localOnly } = require('./local-only');",
    "||||||| main.js（官方基线）",
    "=======",
    "const { previews: timePreviews } = require('./web/pond-light');",
    ">>>>>>> main.js（官方新版）",
    "",
  ].join("\n");
  const res = resolveConflict("main.js", merged);
  assert.ok(res);
  assert.match(res.text, /localOnly/);
  assert.match(res.text, /timePreviews/);
  assert.doesNotMatch(res.text, /^<{7}/m);
});

test("package.json conflict keeps local test script", () => {
  const merged = [
    '  "scripts": {',
    "<<<<<<< package.json（本机）",
    '    "test": "node --test --test-concurrency=1 test/*.test.cjs",',
    "||||||| package.json（官方基线）",
    '    "test": "node --test test/a.test.cjs",',
    "=======",
    '    "test": "node --test test/a.test.cjs test/b.test.cjs",',
    ">>>>>>> package.json（官方新版）",
    "  }",
  ].join("\n");
  const res = resolveConflict("package.json", merged);
  assert.ok(res);
  assert.match(res.text, /--test-concurrency=1 test\/\*\.test\.cjs/);
  assert.doesNotMatch(res.text, /^<{7}/m);
});

test("season-render conflict keeps local timeout and upstream assertions", () => {
  const merged = [
    "<<<<<<< local",
    'test("old name", { skip: false, timeout: 240000 }, () => {',
    "||||||| base",
    'test("old name", { skip: false, timeout: 90000 }, () => {',
    "=======",
    'test("new name", { skip: false, timeout: 90000 }, () => {',
    ">>>>>>> upstream",
  ].join("\n");
  const res = resolveConflict("test/season-render.test.cjs", merged);
  assert.ok(res);
  assert.match(res.text, /new name/);
  assert.match(res.text, /timeout: 240000/);
});

test("season-leaf-render script array union keeps both sides", () => {
  const merged = [
    "<<<<<<< local",
    'const scripts = ["seasons.js", "fish-species.js", "butterfly-flight.js"];',
    "||||||| base",
    'const scripts = ["seasons.js", "fish-species.js"];',
    "=======",
    'const scripts = ["seasons.js", "pond-light.js", "fish-species.js"];',
    ">>>>>>> upstream",
  ].join("\n");
  const res = resolveConflict("tools/season-leaf-render-smoke.cjs", merged);
  assert.ok(res);
  for (const name of ["seasons.js", "pond-light.js", "fish-species.js", "butterfly-flight.js"]) {
    assert.match(res.text, new RegExp(name));
  }
});

test("unresolvable conflict returns null", () => {
  const merged = "<<<<<<< local\nA\n=======\nB\n>>>>>>> upstream\n";
  assert.equal(resolveConflict("main.js", merged), null);
});

test("pond.js transplant keeps local extra lines and prior function closing brace", () => {
  const base = [
    "(function () {",
    "  function previous() {",
    "    return 1;",
    "  }",
    "",
    "  let meshReady = false;",
    "  function drawScene(t, dt) {",
    "    ctx.clearRect(0, 0, W, H);",
    "    const moving = leafS > 0.01 && pondBase && leafPieces.length;",
    "    if (bg) {",
    "      if (!realistic) ctx.drawImage(moving ? pondBase : bg, 0, 0, W, H);",
    "      drawLivingWater(t);",
    "      drawSeasonWater();",
    "    }",
    "",
    "    if (!realistic) {",
    "      ctx.save();",
    "      ctx.globalCompositeOperation = 'screen';",
    "    }",
    "  }",
    "})();",
    "",
  ].join("\n");
  const local = base.replace("    }\n\n    if (!realistic)",
    "    }\n    drawFloorClock();\n\n    if (!realistic)");
  const upstream = base.replace(
    "    ctx.clearRect(0, 0, W, H);\n    const moving = leafS > 0.01 && pondBase && leafPieces.length;\n" +
    "    if (bg) {\n      if (!realistic) ctx.drawImage(moving ? pondBase : bg, 0, 0, W, H);\n" +
    "      drawLivingWater(t);\n      drawSeasonWater();\n    }\n\n    if (!realistic) {",
    "    const light = skyLight();\n    if (weatherTint) {\n      weatherTint.style.opacity = '1';\n    }\n" +
    "    ctx.clearRect(0, 0, W, H);\n    drawLivingWater(t, light);\n    drawSeasonWater(light);\n\n" +
    "    if (!realistic && light.sun > 0) {");
  const res = transplantUpstreamChanges("web/pond.js", { base, local, upstream });
  assert.ok(res);
  assert.equal(res.strategy, "官方增量移植");
  assert.match(res.text, /function previous\(\) \{\s*return 1;\s*\}/, "prior closing brace kept");
  assert.match(res.text, /drawSeasonWater\(light\);\s*drawFloorClock\(\);/);
  assert.match(res.text, /skyLight\(\)/);
  assert.doesNotMatch(res.text, /^<{7}/m);
  assert.doesNotThrow(() => new Function(res.text), "transplanted JS must parse");
});

test("pond.js transplant removes the jagged moon cover clip", () => {
  const base = [
    "(function () {",
    "  function drawMoonOnWater(t, light) {",
    "    const lg = moonFx.layer.getContext('2d');",
    "    if (cover) {",
    "      const sx = cover.w / W;",
    "      const sy = cover.h / H;",
    "      lg.globalCompositeOperation = 'destination-out';",
    "      lg.drawImage(cover.canvas, 0, 0, 10, 10);",
    "      lg.globalCompositeOperation = 'source-over';",
    "    }",
    "    ctx.drawImage(moonFx.layer, 0, 0);",
    "  }",
    "  function drawScene(t, dt) {",
    "    drawSeasonWater(light);",
    "  }",
    "})();",
    "",
  ].join("\n");
  const local = base.replace("    drawSeasonWater(light);", "    drawSeasonWater(light);\n    drawFloorClock();");
  const upstream = base.replace("    ctx.drawImage(moonFx.layer, 0, 0);", "    ctx.globalAlpha = light.moon.fade;\n    ctx.drawImage(moonFx.layer, 0, 0);");
  const res = transplantUpstreamChanges("web/pond.js", { base, local, upstream });
  assert.ok(res);
  assert.equal(res.strategy, "官方增量移植");
  assert.match(res.text, /ctx\.globalAlpha = light\.moon\.fade;/);
  assert.match(res.text, /drawSeasonWater\(light\);\s*drawFloorClock\(\);/);
  assert.doesNotMatch(res.text, /destination-out/);
  assert.match(res.text, /Do not clip the moon/);
  assert.doesNotThrow(() => new Function(res.text), "transplanted JS must parse");
});
