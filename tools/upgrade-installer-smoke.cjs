"use strict";
// 端到端烟测：在隔离目录模拟安装版，运行两类 NSIS 安装版升级包，
// 校验 app.asar / unpacked 替换、备份、标记文件、重复升级保护与卸载回退。
// 用法：node tools/upgrade-installer-smoke.cjs [基线版本，默认 1.4.0]
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const { planUpgradeInstallers } = require("./build-upgrade-installers.cjs");

const root = path.resolve(__dirname, "..");
const baseVersion = process.argv[2] || "1.4.0";
const pkgVersion = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version;
const plan = planUpgradeInstallers(pkgVersion, baseVersion);
const resultFile = path.join(root, "dist", "upgrade-installer-smoke.json");
const payload = path.join(plan.stage, "payload");
const hash = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const payloadAsar = hash(path.join(payload, "app.asar"));
const payloadDock = ["index-worker.js", "native.js"]
  .map((name) => hash(path.join(payload, "app.asar.unpacked", "dock", name)));

function assert(condition, message) { if (!condition) throw new Error(message); }

function makeInstall(install, oldTag) {
  const resources = path.join(install, "resources");
  fs.mkdirSync(path.join(resources, "app.asar.unpacked", "dock"), { recursive: true });
  fs.writeFileSync(path.join(resources, "app.asar"), Buffer.from(`OLD-ASAR-${oldTag}`));
  for (const name of ["index-worker.js", "native.js"]) {
    fs.writeFileSync(path.join(resources, "app.asar.unpacked", "dock", name), `OLD-DOCK-${oldTag}-${name}`);
  }
  fs.writeFileSync(path.join(install, "塘里.exe"), "stub launcher");
  return { oldAsar: hash(path.join(resources, "app.asar")), resources };
}

function run(exe, args) {
  return spawnSync(exe, args, { windowsHide: true, windowsVerbatimArguments: true, timeout: 180000, encoding: "utf8" });
}

function verifyUpgraded(resources, backupName, mode) {
  assert(hash(path.join(resources, "app.asar")) === payloadAsar, "app.asar 未替换为定制版");
  for (let i = 0; i < 2; i++) {
    const name = ["index-worker.js", "native.js"][i];
    assert(hash(path.join(resources, "app.asar.unpacked", "dock", name)) === payloadDock[i], `${name} 未替换`);
  }
  const backup = path.join(resources, backupName);
  assert(fs.existsSync(path.join(backup, "app.asar")), "未生成备份 app.asar");
  assert(hash(path.join(backup, "app.asar")) !== payloadAsar, "备份内容不是旧版");
  const info = fs.readFileSync(path.join(resources, "tangli-upgrade-info.json"), "utf8");
  assert(info.includes(`"mode": "${mode}"`), "升级信息缺少 mode");
  assert(info.includes(`"version": "${pkgVersion}"`), "升级信息缺少版本");
  assert(fs.existsSync(path.join(resources, `tangli-upgrade-v${pkgVersion}.marker`)), "缺少版本标记");
  return backup;
}

function verifyRolledBack(resources, backupName, oldAsar) {
  assert(hash(path.join(resources, "app.asar")) === oldAsar, "回退后 app.asar 未恢复旧版");
  assert(!fs.existsSync(path.join(resources, backupName)), "回退后备份目录未清理");
  assert(!fs.existsSync(path.join(resources, "tangli-upgrade-info.json")), "回退后升级信息未删除");
  assert(!fs.existsSync(path.join(resources, `tangli-upgrade-v${pkgVersion}.marker`)), "回退后版本标记未删除");
}

function scenario(out, tempBase) {
  const mode = out.mode;
  const backupName = mode === "custom" ? "backup-custom-upgrade" : "backup-original-upgrade";
  const work = fs.mkdtempSync(path.join(tempBase, "tangli upgrade smoke "));
  const testRoot = path.join(work, "安装 测试");
  const install = path.join(testRoot, "程序 目录");
  const id = crypto.randomBytes(8).toString("hex");
  const flags = ["/S", '/TANGLI_TEST_ROOT="' + testRoot + '"', `/TANGLI_TEST_ID=${id}`,
    '/TANGLI_INSTALL_DIR="' + install + '"'];
  try {
    const { oldAsar, resources } = makeInstall(install, mode);
    assert(fs.existsSync(out.file), `升级包不存在：${out.file}`);
    const first = run(out.file, flags);
    assert(first.status === 0, `升级包运行失败（${mode}）：${first.status} ${first.stderr || first.stdout}`);
    verifyUpgraded(resources, backupName, mode);
    assert(fs.existsSync(path.join(install, "卸载升级包.exe")), "未生成卸载升级包");

    let repeated = null;
    if (mode === "custom") {
      repeated = run(out.file, flags);
      assert(repeated.status === 0, "重复升级应当安全退出");
      verifyUpgraded(resources, backupName, mode);
    }
    const uninstaller = path.join(install, "卸载升级包.exe");
    // _?= 让 NSIS 卸载程序就地运行（不复制到临时目录），并把 $INSTDIR 设为隔离安装目录。
    const back = run(uninstaller, [...flags, "_?=" + install]);
    assert(back.status === 0, `卸载回退失败（${mode}）：${back.status} ${back.stderr || back.stdout}｜resources=${JSON.stringify(fs.readdirSync(resources))}`);
    try { verifyRolledBack(resources, backupName, oldAsar); }
    catch (e) {
      throw new Error(`${e.message}｜uninstaller stdout=${(back.stdout || "").slice(-600)}｜stderr=${(back.stderr || "").slice(-600)}｜files=${JSON.stringify(fs.readdirSync(resources))}`);
    }
    return { mode, name: out.name, size: fs.statSync(out.file).size, sha256: hash(out.file),
      upgradeOk: true, repeatSkipped: mode === "custom", rollbackOk: true };
  } finally {
    // 卸载程序刚退出时文件可能仍被占用；清理失败不应掩盖断言结果。
    try { fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 }); }
    catch (cleanupError) { console.error(`[清理警告] ${cleanupError.message}`); }
  }
}

try {
  const tempBase = fs.realpathSync(os.tmpdir());
  const results = plan.outputs.map((out) => scenario(out, tempBase));
  fs.writeFileSync(resultFile, JSON.stringify({ ok: true, version: pkgVersion, baseVersion, results }, null, 2));
  console.log(JSON.stringify({ ok: true, version: pkgVersion, results }, null, 2));
} catch (error) {
  fs.writeFileSync(resultFile, JSON.stringify({ ok: false, error: String(error.stack || error) }, null, 2));
  console.error(error.message);
  process.exitCode = 1;
}
