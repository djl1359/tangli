"use strict";

// 验证 silent-install.ps1 的 PowerShell 语法（不实际安装），
// 并验证 Node 侧指纹清单与 PowerShell 侧 markerMap 一致。
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const { CUSTOM_FEATURES } = require(path.join(root, "upgrade-verify"));

const ps = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
const script = fs.readFileSync(path.join(root, "silent-install.ps1"), "utf8");

// 1) PowerShell 解析器语法检查（[System.Management.Automation.Language.Parser]::ParseInput）
const errorsVar = "$errs = $null; [void][System.Management.Automation.Language.Parser]::ParseInput((Get-Content -LiteralPath '"
  + path.join(root, "silent-install.ps1").replace(/\\/g, "\\\\") + "' -Raw -Encoding UTF8), [ref]$null, [ref]$errs); "
  + "if ($errs.Count -gt 0) { $errs | ForEach-Object { Write-Output ('PSERR: ' + $_.Message) }; exit 1 } else { Write-Output 'PS-SYNTAX-OK' }";
const parsed = spawnSync(ps, ["-NoProfile", "-NonInteractive", "-Command", errorsVar], { encoding: "utf8", timeout: 30000, windowsHide: true });

// 2) 指纹一致性：每个 Node marker 都出现在 ps1 的 markerMap 中
const missingInPs = CUSTOM_FEATURES.filter((f) => !script.includes(f.marker)).map((f) => f.key);

const result = {
  ok: parsed.status === 0 && missingInPs.length === 0,
  powershellSyntax: (parsed.stdout || "").trim(),
  powershellErrors: (parsed.stdout || "").split("\n").filter((l) => l.startsWith("PSERR:")),
  markerMismatch: missingInPs,
  featureCount: CUSTOM_FEATURES.length,
};
fs.writeFileSync(path.join(root, "dist", "upgrade-verify-probe.json"), JSON.stringify(result, null, 2), "utf8");
console.log(JSON.stringify(result, null, 2));
