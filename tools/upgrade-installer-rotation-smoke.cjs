"use strict";

// 连续增量升级烟测：用合成 payload 编译 CustomUpgrade-Setup.exe，
// 在隔离安装目录连续执行两次「不同版本」的增量升级，验证：
//   1. 第一次升级正常生成 backup-custom-upgrade；
//   2. 第二次升级自动轮转旧备份为 backup-custom-upgrade-prev，不被已有备份阻断；
//   3. 安装目录中的「卸载升级包.exe」仍能回退到最新备份。
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const { NsisTargetOptions, NSIS_PATH } = require("app-builder-lib/out/targets/nsis/nsisUtil");

const root = path.resolve(__dirname, "..");
const hash = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const assert = (ok, message) => { if (!ok) throw new Error(message); };

async function main() {
  NsisTargetOptions.resolve({});
  const nsis = await NSIS_PATH();
  const compiler = path.join(nsis, "Bin", "makensis.exe");
  const work = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "tangli-rotation-smoke "));
  const icon = path.join(root, "assets", "tangli-icon.ico");
  try {
    const stage = path.join(work, "stage", "payload");
    fs.mkdirSync(path.join(stage, "app.asar.unpacked", "dock"), { recursive: true });
    fs.writeFileSync(path.join(stage, "app.asar"), "MZ synthetic custom asar v2");
    fs.writeFileSync(path.join(stage, "app.asar.unpacked", "dock", "index-worker.js"), "worker v2");
    fs.writeFileSync(path.join(stage, "app.asar.unpacked", "dock", "native.js"), "native v2");
    const exe = path.join(work, "Tangli-v1.5.3-CustomUpgrade-Setup.exe");
    const compiled = spawnSync(compiler, ["/V2", "/WX", "/INPUTCHARSET", "UTF8", "/OUTPUTCHARSET", "UTF8",
      "/DTANGLI_SETUP=" + exe, "/DTANGLI_VERSION=1.5.3", "/DTANGLI_BASE_VERSION=1.5.1",
      "/DTANGLI_PAYLOAD=" + path.join(work, "stage"), "/DTANGLI_ICON=" + icon, "/DTANGLI_MODE_CUSTOM",
      path.join(root, "installer", "tangli-upgrade.nsi")],
    { cwd: root, env: { ...process.env, NSISDIR: nsis }, encoding: "utf8", windowsHide: true, timeout: 600000 });
    assert(!compiled.error && compiled.status === 0, `NSIS 编译失败：${compiled.stdout || ""} ${compiled.stderr || ""}`);
    assert(fs.existsSync(exe), "升级包未生成");

    const install = path.join(work, "安装目录");
    const resources = path.join(install, "resources");
    fs.mkdirSync(path.join(resources, "app.asar.unpacked", "dock"), { recursive: true });
    fs.writeFileSync(path.join(resources, "app.asar"), "OLD-ASAR-v1");
    fs.writeFileSync(path.join(install, "塘里.exe"), "stub launcher");
    const flags = ["/S", `/TANGLI_INSTALL_DIR="${install}"`];
    const run = (file, args) => spawnSync(file, args, { windowsHide: true, windowsVerbatimArguments: true, timeout: 60000, encoding: "utf8" });

    const first = run(exe, flags);
    assert(first.status === 0, `首次增量升级失败：${first.status} ${first.stdout || ""}`);
    const backup = path.join(resources, "backup-custom-upgrade");
    assert(fs.existsSync(path.join(backup, "app.asar")), "首次备份缺失");
    assert(fs.readFileSync(path.join(backup, "app.asar"), "utf8") === "OLD-ASAR-v1", "首次备份内容不是旧版");
    assert(hash(path.join(resources, "app.asar")) === hash(path.join(stage, "app.asar")), "首次升级未替换 app.asar");

    // 删除版本标记，模拟升级到下一个定制版（不同版本号的增量包）。
    fs.unlinkSync(path.join(resources, "tangli-upgrade-v1.5.3.marker"));
    fs.writeFileSync(path.join(resources, "app.asar"), "OLD-ASAR-v2");
    const second = run(exe, flags);
    assert(second.status === 0, `连续增量升级被旧备份阻断：${second.status} ${second.stdout || ""}`);
    assert(fs.readFileSync(path.join(backup, "app.asar"), "utf8") === "OLD-ASAR-v2", "第二次升级的备份未更新");
    assert(fs.readFileSync(path.join(backup + "-prev", "app.asar"), "utf8") === "OLD-ASAR-v1", "上一份备份未保留为 *-prev");
    assert(hash(path.join(resources, "app.asar")) === hash(path.join(stage, "app.asar")), "第二次升级未替换 app.asar");

    const back = run(path.join(install, "卸载升级包.exe"), ["/S", `/TANGLI_INSTALL_DIR="${install}"`, "_?=" + install]);
    assert(back.status === 0, `卸载回退失败：${back.status} ${back.stdout || ""}`);
    assert(fs.readFileSync(path.join(resources, "app.asar"), "utf8") === "OLD-ASAR-v2", "回退未恢复最新备份");
    assert(!fs.existsSync(backup), "回退后备份目录未清理");
    console.log(JSON.stringify({ ok: true, firstUpgrade: true, consecutiveUpgrade: true, backupRotation: true, rollback: true }));
  } finally {
    try { fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); }
    catch (error) { console.error(`[清理警告] ${error.message}`); }
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
