// Sync probe: run wechat-watch.ps1 briefly with -File and capture output/errors.
const { spawn } = require("child_process");
const path = require("path");
const ps = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
const scriptPath = path.join(__dirname, "..", "wechat-watch.ps1");
const wantSummary = process.argv.includes("--summary");
const args = ["-NoProfile", "-NonInteractive", "-File", scriptPath];
if (wantSummary) args.push("-EnableSummary");

const proc = spawn(ps, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
let out = "", err = "";
proc.stdout.on("data", (d) => { out += d.toString(); });
proc.stderr.on("data", (d) => { err += d.toString(); });
proc.on("error", (e) => { console.log("SPAWN_ERROR", e.message); });
proc.on("exit", (code, signal) => console.log("EXIT", code, signal));

const waitMs = 12000;
setTimeout(() => {
  try { proc.kill(); } catch (_) {}
  console.log("===STDOUT===");
  console.log(out.slice(0, 3000) || "(empty)");
  console.log("===STDERR===");
  console.log(err.slice(0, 3000) || "(empty)");
  const ready = /ready\|a/.test(out);
  console.log("===READY:", ready ? "OK" : "FAILED", "===");
  process.exit(ready ? 0 : 2);
}, waitMs);
