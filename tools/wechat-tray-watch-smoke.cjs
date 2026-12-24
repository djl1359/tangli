"use strict";
// Electron 烟测：验证 wechat-tray-watch.ps1 的噪声过滤自检与 stdout 行协议。
const electron = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { parseTrayLine } = require("../wechat-tray");

const root = path.resolve(__dirname, "..");
const result = path.join(root, "dist", "wechat-tray-watch-smoke.json");
const script = path.join(root, "wechat-tray-watch.ps1");
let app;
try { app = electron.app || (electron.default && electron.default.app); } catch (_) {}

function finish(payload) {
  fs.mkdirSync(path.dirname(result), { recursive: true });
  fs.writeFileSync(result, JSON.stringify(payload, null, 2));
  try { app.quit(); } catch (_) { process.exit(0); }
}

function runPs(args, timeoutMs) {
  return new Promise((resolve) => {
    const proc = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-File", script].concat(args),
      { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    proc.stdout.setEncoding("utf8");
    proc.stderr.setEncoding("utf8");
    proc.stdout.on("data", (c) => { out += c; });
    proc.stderr.on("data", (c) => { err += c; });
    const timer = setTimeout(() => { try { proc.kill(); } catch (_) {} }, timeoutMs);
    proc.on("error", (e) => { clearTimeout(timer); resolve({ out, err: err + String(e), code: -1 }); });
    proc.on("close", (code) => { clearTimeout(timer); resolve({ out, err, code }); });
  });
}

if (!app) {
  finish({ ok: false, error: "electron app unavailable" });
} else {
  app.disableHardwareAcceleration();
  app.whenReady().then(async () => {
    try {
      // 1) Deterministic noise-filter self-test, independent of the real tray.
      const self = await runPs(["-SelfTest"], 20000);
      const selfLine = self.out.trim().split(/\r?\n/).find((l) => l.startsWith("selftest|")) || "";
      const m = /^selftest\|emits=(\d+)\|final=([0-9a-f]+)$/.exec(selfLine);
      const selfOk = !!m && Number(m[1]) === 2 && m[2] === "ba5ba11e0000d001";

      // 2) Live protocol check: every emitted line must be parseable. "unavailable"
      // is valid when the shell tray UIA tree is temporarily not readable.
      // Add-Type + the 6s UIA retry window mean the first line arrives late.
      const live = await runPs(["-IntervalMs", "250"], 10000);
      const lines = live.out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const unknown = lines.filter((l) => !parseTrayLine(l));
      const channels = [...new Set(lines.map((l) => (parseTrayLine(l) || {}).channel))];
      const trayLines = lines.filter((l) => l.startsWith("tray|"));
      const trayValid = trayLines.every((l) => {
        const e = parseTrayLine(l);
        return e && e.channel === "tray" && e.name.length > 0 && e.hash.length > 0;
      });
      // Majority-vote stabilization must suppress most frame noise: 10s at
      // 250ms is up to 40 samples, so a handful of state lines is expected
      // (an icon flashing between two glyphs legitimately emits more).
      const noSpam = trayLines.length <= 16;
      const badHashes = trayLines.filter((l) => !/^[0-9a-f]{16}$/.test((l.split("|")[2] || "")));
      const hashesValid = badHashes.length === 0;
      const emitted = lines.length >= 1;

      finish({
        ok: selfOk && emitted && unknown.length === 0 && trayValid && hashesValid && noSpam && self.err.trim() === "",
        self: { line: selfLine, err: self.err.trim().slice(0, 200), code: self.code },
        live: { lines: lines.length, emitted, channels, trayLines: trayLines.length, unknown, noSpam,
          hashesValid, badHashes, sample: lines.slice(0, 5), err: live.err.trim().slice(0, 200) },
      });
    } catch (error) {
      finish({ ok: false, error: String(error.stack || error) });
    }
  });
}
