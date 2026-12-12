"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

test("butterflies render airborne above the water, with a shadow on the surface",
  { skip: process.platform !== "win32", timeout: 240000 }, () => {
    const electron = require("electron"), runner = path.resolve(__dirname, "..", "tools", "butterfly-render-smoke.cjs");
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    for (const software of [false, true]) {
      const args = [runner];
      if (software) args.push("--software");
      const result = spawnSync(electron, args, { windowsHide: true, timeout: 100000, encoding: "utf8", env });
      const line = String(result.stdout || "").split(/\r?\n/).find((item) => item.startsWith("{\"ok\":"));
      let report;
      try {
        if (line) report = JSON.parse(line);
        assert.equal(result.status, 0, [result.error?.message, result.stdout, result.stderr].filter(Boolean).join("\n"));
        assert.equal(report?.ok, true);
        assert.ok(report.bodyCount > 0, "the butterfly body must be drawn");
        assert.ok(report.shadowCount > 0, "a shadow must be cast on the water surface");
        assert.ok(report.bodyBottom < report.shadowTop, "the body must sit above the surface shadow");
        assert.ok(report.shadowTop <= report.waterY + 2 && report.shadowBottom >= report.waterY - 2,
          "the shadow must be centred on the water line");
        assert.ok(report.bodyMaxAlpha >= 250, "the butterfly body must be fully opaque (vivid)");
        assert.ok(report.winterMaxAlpha >= 250,
          "the butterfly must stay vivid in winter snow, with no seasonal/weather fading");
        assert.ok(Array.isArray(report.flight) && report.flight.length === 5,
          "flight direction must be checked in every cardinal and wind scenario");
        for (const flight of report.flight) {
          assert.ok(flight.dot >= Math.SQRT1_2 - 1e-6,
            `${flight.name}: the head must point along the direction of travel`);
          assert.ok(flight.cross <= Math.SQRT1_2 + 1e-6,
            `${flight.name}: the butterfly must not fly sideways`);
        }
        const windReversal = report.flight.find((item) => item.name === "wind-reversal");
        assert.ok(windReversal && windReversal.dx > 0,
          "the butterfly must face the wind-driven drift rather than the original course");
        assert.ok(Array.isArray(report.wildlife) && report.wildlife.length === 4,
          "wildlife targets must be checked across season, temperature and latitude");
        const wildlifeByName = (name) => report.wildlife.find((item) => item.name === name);
        for (const item of report.wildlife) {
          assert.equal(item.visibleButterflies, item.counts.butterflies, `${item.name}: butterfly count`);
          assert.equal(item.visibleDragonflies, item.counts.dragonflies, `${item.name}: dragonfly count`);
          assert.equal(item.visibleFrogs, item.counts.frogs, `${item.name}: frog count`);
          assert.equal(item.visibleTurtles, item.counts.turtles, `${item.name}: turtle count`);
        }
        assert.ok(Object.values(wildlifeByName("temperate-winter").counts).every((n) => n === 0),
          "a sub-zero temperate winter must have no insects, frogs or turtles");
        assert.ok(wildlifeByName("tropical-winter").counts.butterflies > 0 &&
          wildlifeByName("tropical-winter").counts.frogs > 0,
          "a warm tropical winter must still have butterflies and frogs");
        assert.equal(wildlifeByName("temperate-summer").counts.butterflies, 6);
        assert.equal(wildlifeByName("temperate-summer").counts.dragonflies, 3);
        assert.equal(wildlifeByName("temperate-summer").counts.frogs, 4);
        assert.equal(wildlifeByName("temperate-summer").counts.turtles, 5);
        assert.ok(Object.values(wildlifeByName("cold-snap").counts).every((n) => n === 0),
          "a cold snap must suppress wildlife even in summer");
      } finally {
        if (report?.temp && fs.existsSync(report.temp)) {
          const tempBase = fs.realpathSync(os.tmpdir()), target = fs.realpathSync(report.temp);
          if (target.startsWith(tempBase + path.sep) && path.basename(target).startsWith("tangli-butterfly-render-")) {
            fs.rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
          }
        }
      }
    }
  });
