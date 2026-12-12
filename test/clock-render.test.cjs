"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

test("underwater clock renders configurable size and fonts",
  { skip: process.platform !== "win32", timeout: 240000 }, () => {
    const electron = require("electron"), runner = path.resolve(__dirname, "..", "tools", "clock-render-smoke.cjs");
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
        assert.ok(report.green.lit > 200, "the LED time must be drawn");
        assert.ok(report.green.avgG > report.green.avgR, "default green must be green-dominant");
        assert.ok(report.amber.avgR > report.amber.avgG, "amber skin must be red-dominant");
        assert.ok(report.dim.lit < report.green.lit, "lower opacity must reduce lit pixels");
        assert.ok(report.large.lit > report.green.lit * 1.3, "larger digits must occupy more pixels");
        assert.ok(report.small.lit > 0 && report.small.lit < report.green.lit * 0.8,
          "shorter digits must occupy fewer pixels");
        assert.ok(report.mono.lit > 100 && report.mono.avgG > report.mono.avgR,
          "an alternate font must render in the chosen colour");
        assert.equal(report.allFacesLit, true, "all seven LCD faces must render");
        assert.equal(report.boldHeavierThanThin, true, "bold segments must outweigh thin ones");
        assert.equal(report.wideHeavierThanBold, true, "wide segments must outweigh bold ones");
      } finally {
        if (report?.temp && fs.existsSync(report.temp)) {
          const tempBase = fs.realpathSync(os.tmpdir()), target = fs.realpathSync(report.temp);
          if (target.startsWith(tempBase + path.sep) && path.basename(target).startsWith("tangli-clock-render-")) {
            fs.rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
          }
        }
      }
    }
  });
