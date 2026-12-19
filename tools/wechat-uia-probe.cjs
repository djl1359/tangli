// One-shot probe for wechat-uia.ps1 (layer B): run it and print protocol output.
const { spawnSync } = require("child_process");
const path = require("path");
const ps = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
const scriptPath = path.join(__dirname, "..", "wechat-uia.ps1");
const r = spawnSync(ps, ["-NoProfile", "-NonInteractive", "-File", scriptPath, "-MaxRows", "20"], {
  encoding: "utf8", timeout: 30000, maxBuffer: 1024 * 1024,
});
console.log("status", r.status, "err", r.error ? r.error.message : "none");
console.log("STDOUT:\n" + (r.stdout || "").slice(0, 3000));
console.log("STDERR:\n" + (r.stderr || "").slice(0, 3000));
