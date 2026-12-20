"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

test("pond-bottom date, time and lunar rows follow their switches and formats",
  { skip: process.platform !== "win32", timeout: 180000 }, () => {
    const electron = require("electron");
    const runner = path.resolve(__dirname, "..", "tools", "clock-display-smoke.cjs");
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(electron, [runner], {
      windowsHide: true, timeout: 120000, encoding: "utf8", env,
    });
    const line = String(result.stdout || "").split(/\r?\n/).find((item) => item.startsWith("{\"ok\":"));
    let report;
    try {
      if (line) report = JSON.parse(line);
      assert.equal(result.status, 0, [result.error?.message, result.stdout, result.stderr].filter(Boolean).join("\n"));
      assert.equal(report?.ok, true, "clock display smoke must pass");
      for (const key of ["threeRows", "equalSpacing", "lunarToggle", "dateToggle", "timeToggle",
        "singleDate", "singleTime", "singleLunar", "allOff", "journalVisible", "formats", "formatsDrawn"]) {
        assert.equal(report.checks[key], true, key + " must hold");
      }
      assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(report.formats.rows.date));
    } finally {
      if (report?.temp && fs.existsSync(report.temp)) {
        const tempBase = fs.realpathSync(os.tmpdir()), target = fs.realpathSync(report.temp);
        if (target.startsWith(tempBase + path.sep) && path.basename(target).startsWith("tangli-clock-display-")) {
          fs.rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
        }
      }
    }
  });
