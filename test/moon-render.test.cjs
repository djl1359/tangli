"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

test("moon stays a complete disc across the foliage mask",
  { skip: process.platform !== "win32", timeout: 240000 }, () => {
    const electron = require("electron");
    const runner = path.resolve(__dirname, "..", "tools", "moon-render-smoke.cjs");
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(electron, [runner], { windowsHide: true, timeout: 120000, encoding: "utf8", env });
    const line = String(result.stdout || "").split(/\r?\n/).find((item) => item.startsWith("{\"ok\":"));
    let report;
    try {
      if (line) report = JSON.parse(line);
      assert.equal(result.status, 0, [result.error?.message, result.stdout, result.stderr].filter(Boolean).join("\n"));
      assert.equal(report?.ok, true);
      assert.equal(report.results.length, 4);
      for (const item of report.results) {
        // 真实月相在该时刻不可见时，auto 案例无月盘可验，跳过而非判失败。
        if (item.mode === "auto" && item.error === "moon not visible") continue;
        assert.ok(item.coverRatio > 0.05, "Foliage mask must be active");
        assert.ok(item.fade > 0.1, "Moon must be visible");
        // 满月阶段四向都应完整；auto 模式跟随真实月相，非满月时月盘本身有明暗边界，
        // 只校验月盘中心仍未被荷叶遮罩硬切。
        if (item.illum > 0.95) {
          for (const [where, alpha] of Object.entries(item.alpha)) {
            assert.ok(alpha > 180, `${item.mode}@${item.hour} ${where} alpha=${alpha}`);
          }
        } else {
          assert.ok(item.alpha.center > 180, `${item.mode}@${item.hour} center alpha=${item.alpha.center}`);
        }
      }
    } finally {
      if (report?.temp && fs.existsSync(report.temp)) {
        const tempBase = fs.realpathSync(os.tmpdir()), target = fs.realpathSync(report.temp);
        if (target.startsWith(tempBase + path.sep) && path.basename(target).startsWith("tangli-moon-render-")) {
          fs.rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
        }
      }
    }
  });
