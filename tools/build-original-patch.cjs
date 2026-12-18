"use strict";

// build-original-patch.cjs — 从本地定制版构建「原版 v1.4.0 一键升级补丁」
//
// 原理：Electron 应用核心逻辑全部位于 resources/app.asar。原版与定制版使用
// 相同的 Electron 33.4.11 与安装目录（%LOCALAPPDATA%\Programs\Tangli），
// 因此只要替换 app.asar 与 unpacked 目录即可把原版转换为定制版，无需替换 exe。
//
// 产物：dist/Tangli-v<版本>-原版升级补丁.zip
//   ├── 一键升级到定制版.bat     用户双击入口（纯 ASCII 内容，避免编码问题）
//   ├── 回退到原版.bat           回退入口
//   ├── upgrade.ps1              升级逻辑（UTF-8 BOM）
//   ├── rollback.ps1             回退逻辑（UTF-8 BOM）
//   ├── 使用说明.md              完整说明
//   └── payload/
//       ├── app.asar
//       └── app.asar.unpacked/dock/{index-worker.js,native.js}
//
// 用法：node tools/build-original-patch.cjs [基线版本，默认 1.4.0]

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const archiver = require("archiver");

const root = path.resolve(__dirname, "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const version = pkg.version;
const baseVersion = process.argv[2] || "1.4.0";
const resources = path.join(root, "dist", "win-unpacked", "resources");
const asarFile = path.join(resources, "app.asar");
const unpackedSrc = path.join(resources, "app.asar.unpacked");

const stageDir = path.join(root, "dist", `patch-base-${baseVersion}-v${version}`);
const zipName = `Tangli-v${version}-原版升级补丁.zip`;
const zipPath = path.join(root, "dist", zipName);

function fatal(message) {
  console.error(`[错误] ${message}`);
  process.exit(1);
}

function writeUTF8BOM(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "\uFEFF" + content, "utf8");
}

function sha256(file) {
  const hash = crypto.createHash("sha256");
  hash.update(fs.readFileSync(file));
  return hash.digest("hex");
}

if (!fs.existsSync(asarFile)) fatal("未找到 dist/win-unpacked/resources/app.asar，请先运行 npm run dist 构建。");
if (!fs.existsSync(unpackedSrc)) fatal("未找到 app.asar.unpacked 目录。");

fs.rmSync(stageDir, { recursive: true, force: true });
fs.mkdirSync(stageDir, { recursive: true });

// ---------- payload ----------
const payload = path.join(stageDir, "payload");
fs.mkdirSync(path.join(payload, "app.asar.unpacked", "dock"), { recursive: true });
fs.copyFileSync(asarFile, path.join(payload, "app.asar"));
for (const name of ["index-worker.js", "native.js"]) {
  const src = path.join(unpackedSrc, "dock", name);
  if (!fs.existsSync(src)) fatal(`缺少 unpacked 文件：${src}`);
  fs.copyFileSync(src, path.join(payload, "app.asar.unpacked", "dock", name));
}

// ---------- PowerShell 脚本 ----------
// 说明：内容避免反引号，改用 Join-Path；UTF-8 BOM 确保 Windows PowerShell 5.1 正确显示中文。
const upgradePS1 = String.raw`param(
  [string]$InstallDir = ""
)

$ErrorActionPreference = "Stop"
$patchRoot = $PSScriptRoot
$payload = Join-Path $patchRoot "payload"
$asarSource = Join-Path $payload "app.asar"
$customVersion = "VERSION_PLACEHOLDER"
$baseVersion = "BASE_PLACEHOLDER"

function Resolve-InstallDir {
  param([string]$Explicit)
  if ($Explicit) { return $Explicit }
  try {
    $key = Get-ItemProperty -Path "HKCU:\Software\TangliDesktopPond" -Name "InstallDir" -ErrorAction SilentlyContinue
    if ($key -and $key.InstallDir) {
      $candidate = $key.InstallDir
      if (Test-Path -LiteralPath (Join-Path $candidate "resources\app.asar")) { return $candidate }
    }
  } catch { }
  $default = Join-Path $env:LOCALAPPDATA "Programs\Tangli"
  if (Test-Path -LiteralPath (Join-Path $default "resources\app.asar")) { return $default }
  return ""
}

function Get-FileHash256 {
  param([string]$PathValue)
  return (Get-FileHash -Algorithm SHA256 -LiteralPath $PathValue).Hash.ToLowerInvariant()
}

Write-Host "=== 塘里原版一键升级到定制版 v$customVersion ===" -ForegroundColor Cyan

$install = Resolve-InstallDir -Explicit $InstallDir
if (-not $install) {
  Write-Host "无法自动定位安装目录。请以参数形式指定，例如：" -ForegroundColor Yellow
  Write-Host '  powershell -ExecutionPolicy Bypass -File upgrade.ps1 -InstallDir "D:\Programs\Tangli"'
  $install = Read-Host "或直接输入塘里安装目录后回车"
}
if (-not $install -or -not (Test-Path -LiteralPath $install)) {
  throw "安装目录不存在：$install"
}

$resources = Join-Path $install "resources"
$asar = Join-Path $resources "app.asar"
if (-not (Test-Path -LiteralPath $asar)) {
  throw "未找到 $asar。本补丁仅适用于安装版；单文件便携版请直接下载定制版便携 exe。"
}
if (-not (Test-Path -LiteralPath $asarSource)) {
  throw "补丁文件损坏：缺少 payload\app.asar"
}

$running = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -like "塘里*" -or $_.ProcessName -like "Tangli*" })
if ($running.Count -gt 0) {
  throw "检测到塘里仍在运行，请先在托盘区完全退出后再执行升级。"
}

$srcHash = Get-FileHash256 -PathValue $asarSource
$curHash = Get-FileHash256 -PathValue $asar
if ($curHash -eq $srcHash) {
  Write-Host "当前已经是定制版 v$customVersion，无需重复升级。" -ForegroundColor Green
  exit 0
}

$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$backup = Join-Path $resources "backup-original-$stamp"
New-Item -ItemType Directory -Path $backup -Force | Out-Null
Copy-Item -LiteralPath $asar -Destination (Join-Path $backup "app.asar") -Force
$unpackedSrc = Join-Path $resources "app.asar.unpacked"
if (Test-Path -LiteralPath $unpackedSrc) {
  Copy-Item -LiteralPath $unpackedSrc -Destination (Join-Path $backup "app.asar.unpacked") -Recurse -Force
}
Write-Host "[1/3] 原版文件已备份到：$backup" -ForegroundColor Green

Copy-Item -LiteralPath $asarSource -Destination $asar -Force
$unpackedDst = Join-Path $resources "app.asar.unpacked"
New-Item -ItemType Directory -Path (Join-Path $unpackedDst "dock") -Force | Out-Null
foreach ($name in @("index-worker.js", "native.js")) {
  $sourceFile = Join-Path $payload "app.asar.unpacked\dock\$name"
  $targetFile = Join-Path $unpackedDst "dock\$name"
  if (Test-Path -LiteralPath $sourceFile) {
    Copy-Item -LiteralPath $sourceFile -Destination $targetFile -Force
  }
}
Write-Host "[2/3] 定制版 app.asar 已就位。" -ForegroundColor Green

$info = [ordered]@{
  patchedAt    = (Get-Date).ToString("o")
  customVersion = $customVersion
  baseVersion  = $baseVersion
  backupDir    = $backup
  originalSha256 = $curHash
  patchedSha256  = $srcHash
}
$infoPath = Join-Path $resources "custom-patch-info.json"
[System.IO.File]::WriteAllText($infoPath, ($info | ConvertTo-Json -Depth 4), (New-Object System.Text.UTF8Encoding($false)))
Write-Host "[3/3] 升级标记已写入：$infoPath" -ForegroundColor Green

Write-Host ""
Write-Host "升级完成！现在可以从开始菜单或桌面启动塘里，享受定制版功能。" -ForegroundColor Cyan
Write-Host "如需恢复原版，请运行同目录下的「回退到原版.bat」。" -ForegroundColor Cyan
`
  .replace("VERSION_PLACEHOLDER", version)
  .replace("BASE_PLACEHOLDER", baseVersion);

const rollbackPS1 = String.raw`param(
  [string]$InstallDir = "",
  [string]$Backup = ""
)

$ErrorActionPreference = "Stop"
Write-Host "=== 回退到原版 vBASE_PLACEHOLDER ===" -ForegroundColor Cyan

if (-not $InstallDir) {
  try {
    $key = Get-ItemProperty -Path "HKCU:\Software\TangliDesktopPond" -Name "InstallDir" -ErrorAction SilentlyContinue
    if ($key -and $key.InstallDir) { $InstallDir = $key.InstallDir }
  } catch { }
}
if (-not $InstallDir) { $InstallDir = Join-Path $env:LOCALAPPDATA "Programs\Tangli" }
if (-not (Test-Path -LiteralPath $InstallDir)) { throw "安装目录不存在：$InstallDir" }

$resources = Join-Path $installDir "resources"
$asar = Join-Path $resources "app.asar"

$running = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -like "塘里*" -or $_.ProcessName -like "Tangli*" })
if ($running.Count -gt 0) { throw "检测到塘里仍在运行，请在托盘完全退出后再回退。" }

$backups = @()
if ($Backup -and (Test-Path -LiteralPath $Backup)) {
  $backups += Get-Item -LiteralPath $Backup
} elseif (Test-Path -LiteralPath $resources) {
  $backups += @(Get-ChildItem -LiteralPath $resources -Directory -Filter "backup-original-*" | Sort-Object Name -Descending)
}
if ($backups.Count -eq 0) { throw "未找到原版备份目录，无法自动回退。请手动指定 -Backup 路径。" }

$target = $backups[0].FullName
$backupAsar = Join-Path $target "app.asar"
if (-not (Test-Path -LiteralPath $backupAsar)) { throw "备份不完整：缺少 $backupAsar" }

Copy-Item -LiteralPath $backupAsar -Destination $asar -Force
$backupUnpacked = Join-Path $target "app.asar.unpacked"
if (Test-Path -LiteralPath $backupUnpacked) {
  Copy-Item -LiteralPath $backupUnpacked -Destination (Join-Path $resources "app.asar.unpacked") -Recurse -Force
}
$infoPath = Join-Path $resources "custom-patch-info.json"
if (Test-Path -LiteralPath $infoPath) { Remove-Item -LiteralPath $infoPath -Force }

Write-Host "已回退到原版，使用的备份：$target" -ForegroundColor Green
Write-Host "备份目录予以保留，可随时再次升级或手工恢复。" -ForegroundColor Cyan
`
  .replace("BASE_PLACEHOLDER", baseVersion);

writeUTF8BOM(path.join(stageDir, "upgrade.ps1"), upgradePS1);
writeUTF8BOM(path.join(stageDir, "rollback.ps1"), rollbackPS1);

// ---------- BAT 入口（纯 ASCII，避免中文编码问题） ----------
const upgradeBat = [
  "@echo off",
  'chcp 65001 >nul 2>&1',
  'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0upgrade.ps1" %*',
  "echo.",
  "pause",
  "",
].join("\r\n");
const rollbackBat = [
  "@echo off",
  'chcp 65001 >nul 2>&1',
  'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0rollback.ps1" %*',
  "echo.",
  "pause",
  "",
].join("\r\n");
fs.writeFileSync(path.join(stageDir, "一键升级到定制版.bat"), upgradeBat, "ascii");
fs.writeFileSync(path.join(stageDir, "回退到原版.bat"), rollbackBat, "ascii");

// ---------- 使用说明 ----------
const usage = `# 塘里 · 原版一键升级补丁

把**原作者官方版 v${baseVersion}（安装版）**一键升级为**本地定制版 v${version}**。

## 适用与不适用

- ✅ **适用**：官方安装版（Setup.exe 安装，安装目录通常为 \`%LOCALAPPDATA%\\Programs\\Tangli\`）。
- ❌ **不适用**：单文件便携版（Windows-x64.exe）。便携版的程序主体在 exe 内，无法替换 asar，请直接下载定制版便携 exe。
- 已从原版 v1.4.1 升级过的用户也可以使用，但会**回退 v1.4.1 的 Dock 预览改进**到 v1.4.0 基线，再叠加定制功能。

## 使用步骤

1. 在托盘区完全退出塘里（含后台进程）。
2. 解压本压缩包到任意目录。
3. 双击 \`一键升级到定制版.bat\`。
4. 脚本会自动定位安装目录，先备份原版文件，再写入定制版。
5. 看到「升级完成」后，正常启动塘里即可。

若脚本无法自动定位安装目录，可用参数手动指定：

\`\`\`
powershell -ExecutionPolicy Bypass -File upgrade.ps1 -InstallDir "D:\\Programs\\Tangli"
\`\`\`

## 回退

双击 \`回退到原版.bat\` 即从备份恢复原版。备份保存在安装目录的 \`resources\\backup-original-<时间戳>\`，\n升级状态记录在 \`resources\\custom-patch-info.json\`。备份会保留，不会自动删除。

## 安全说明

- 补丁**只替换** \`resources\\app.asar\` 与 \`resources\\app.asar.unpacked\\dock\\\` 下的两个文件，不改动用户数据、设置、Dock 图标配置。
- 覆盖前必定备份；若检测不到原版 asar 或程序仍在运行，脚本会中止，不会破坏安装。
- 本补丁未做代码签名，首次运行可能被 SmartScreen 提示，请选择保留并运行。
- 定制版版本号 ${version} 高于官方 1.4.0/1.4.1，不会被原版自动更新覆盖。

## 校验

GitHub Release 页面随附 \`SHA256SUMS-OriginalPatch-v${version}.txt\`，其中给出本 zip 的 SHA-256，可用于核对下载完整性。
`;
fs.writeFileSync(path.join(stageDir, "使用说明.md"), usage, "utf8");

async function main() {
  // ---------- 打包 zip ----------
  if (fs.existsSync(zipPath)) fs.rmSync(zipPath, { force: true });
  const output = fs.createWriteStream(zipPath);
  const archive = archiver("zip", { zlib: { level: 6 } });
  const zipPromise = new Promise((resolve, reject) => {
    output.on("close", resolve);
    output.on("error", reject);
    archive.on("error", reject);
  });
  archive.pipe(output);
  archive.directory(stageDir, `Tangli-v${version}-原版升级补丁`);
  await archive.finalize();
  await zipPromise;

  // ---------- 校验文件 ----------
  const sums = `${sha256(zipPath)}  ${zipName}\n`;
  fs.writeFileSync(path.join(root, "dist", `SHA256SUMS-原版补丁-v${version}.txt`), sums, "utf8");

  console.log(JSON.stringify({
    ok: true,
    version,
    baseVersion,
    zip: path.relative(root, zipPath),
    zipSize: fs.statSync(zipPath).size,
    sha256: sha256(zipPath),
    stage: path.relative(root, stageDir),
  }, null, 2));
}

main().catch((error) => { fatal(error.message || String(error)); });
