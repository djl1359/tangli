"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const si = require("../silent-installer");
const { fetchVerifiedInstaller } = require("../incremental-download");

const REPO = "https://github.com/djl1359/tangli";
const VERSION = "1.5.3";
const digest = (data) => crypto.createHash("sha256").update(data).digest("hex");
const incrementalName = `Tangli-v${VERSION}-CustomUpgrade-Setup.exe`;
const fullName = `Tangli-v${VERSION}-Setup.exe`;

function sums(name, data) {
  return `${digest(data)}  ${name}\n`;
}

async function tempRoot(t) {
  const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), "tangli-incremental-test-"));
  t.after(async () => {
    for (const entry of await fs.promises.readdir(root, { withFileTypes: true })) {
      const item = path.join(root, entry.name);
      if (entry.isDirectory()) {
        for (const file of await fs.promises.readdir(item)) await fs.promises.unlink(path.join(item, file)).catch(() => {});
        await fs.promises.rmdir(item).catch(() => {});
      } else await fs.promises.unlink(item).catch(() => {});
    }
    await fs.promises.rmdir(root).catch(() => {});
  });
  return root;
}

function mockFetch(assets) {
  const calls = [];
  const fetch = async (url, options) => {
    calls.push(url);
    assert.equal(options.headers["User-Agent"], "Tangli-UpdateCenter");
    if (!Object.prototype.hasOwnProperty.call(assets, url)) return new Response("", { status: 404 });
    const value = assets[url];
    if (value instanceof Error) throw value;
    return new Response(value, { status: 200 });
  };
  return { fetch, calls };
}

function assetURLs(name, checksumName, data, checksumText = sums(name, data)) {
  const base = `${REPO}/releases/download/v${VERSION}`;
  return {
    [`${base}/${name}`]: data,
    [`${base}/${checksumName}`]: checksumText,
  };
}

test("installerPlans 定制版增量优先、完整包兜底，原版永不生成安装目标", () => {
  const plans = si.installerPlans(REPO, VERSION, { target: "custom" });
  assert.deepEqual(plans.map((p) => p.kind), ["custom-upgrade", "full-setup"]);
  assert.equal(plans[0].name, incrementalName);
  assert.equal(plans[0].url, `${REPO}/releases/download/v${VERSION}/${incrementalName}`);
  assert.equal(plans[0].checksumURL, `${REPO}/releases/download/v${VERSION}/SHA256SUMS-Upgrade-v${VERSION}.txt`);
  assert.equal(plans[1].name, fullName);
  assert.equal(plans[1].checksumURL, `${REPO}/releases/download/v${VERSION}/SHA256SUMS.txt`);
  assert.deepEqual(si.installerPlans(REPO, VERSION, { target: "custom", preferIncremental: false }).map((p) => p.kind), ["full-setup"]);
  assert.deepEqual(si.installerPlans(REPO, VERSION, { target: "original" }).map((p) => p.kind), ["full-setup"]);
  assert.deepEqual(si.installerPlans("https://evil.com/repo", VERSION), []);
  assert.deepEqual(si.installerPlans(REPO, "bad"), []);
});

test("增量包与完整包 URL 均受白名单约束，命名互不混淆", () => {
  const inc = `${REPO}/releases/download/v${VERSION}/${incrementalName}`;
  const full = `${REPO}/releases/download/v${VERSION}/${fullName}`;
  assert.equal(si.isTrustedUpgradeURL(inc), true);
  assert.equal(si.isTrustedSetupURL(inc), false);
  assert.equal(si.isTrustedInstallerURL(inc), true);
  assert.equal(si.isTrustedSetupURL(full), true);
  assert.equal(si.isTrustedUpgradeURL(full), false);
  assert.equal(si.isTrustedInstallerURL(full), true);
  assert.equal(si.isTrustedInstallerURL(`https://evil.com/releases/download/v${VERSION}/${incrementalName}`), false);
  assert.equal(si.isTrustedInstallerURL(`http://github.com/djl1359/tangli/releases/download/v${VERSION}/${incrementalName}`), false);
  assert.equal(si.isTrustedInstallerURL(`https://github.com/djl1359/tangli/releases/download/v${VERSION}/SHA256SUMS-Upgrade-v${VERSION}.txt`), false);
});

test("silentInstallerArgs 仅对增量包传入 /TANGLI_INSTALL_DIR", () => {
  assert.deepEqual(si.silentInstallerArgs(fullName, "C:\\Program Files\\Tangli"), ["/S"]);
  assert.deepEqual(si.silentInstallerArgs(incrementalName, "C:\\Program Files\\Tangli"),
    ["/S", '/TANGLI_INSTALL_DIR="C:\\Program Files\\Tangli"']);
  assert.throws(() => si.silentInstallerArgs(incrementalName, ""), /缺少安装目录/);
});

test("优先下载并校验增量更新包，校验文件来自 SHA256SUMS-Upgrade-v<版本>.txt", async (t) => {
  const root = await tempRoot(t), progress = [];
  const incData = Buffer.from("MZ incremental package");
  const fullData = Buffer.from("MZ full package");
  const { fetch, calls } = mockFetch({
    ...assetURLs(incrementalName, `SHA256SUMS-Upgrade-v${VERSION}.txt`, incData),
    ...assetURLs(fullName, "SHA256SUMS.txt", fullData),
  });
  const result = await fetchVerifiedInstaller({ fetch, repository: REPO, version: VERSION, tempRoot: root,
    emit: (percent) => progress.push(percent) });
  assert.equal(result.plan.kind, "custom-upgrade");
  assert.equal(result.sha256, digest(incData));
  assert.deepEqual(await fs.promises.readFile(result.paths.installer), incData);
  assert.equal(progress.at(-1), 100);
  assert.equal(calls.some((url) => url.includes("SHA256SUMS-Upgrade-v")), true);
  assert.equal(calls.some((url) => url.includes(`/${fullName}`)), false);
});

test("增量包 404 时自动回退完整安装包", async (t) => {
  const root = await tempRoot(t), fullData = Buffer.from("MZ full package");
  const { fetch, calls } = mockFetch(assetURLs(fullName, "SHA256SUMS.txt", fullData));
  const result = await fetchVerifiedInstaller({ fetch, repository: REPO, version: VERSION, tempRoot: root });
  assert.equal(result.plan.kind, "full-setup");
  assert.equal(result.sha256, digest(fullData));
  assert.deepEqual(await fs.promises.readFile(result.paths.installer), fullData);
  assert.equal(calls.some((url) => url.includes(`/${incrementalName}`)), true);
  assert.equal(calls.some((url) => url.includes(`/${fullName}`)), true);
  assert.equal((await fs.promises.readdir(root)).length, 1, "失败增量包目录应已清理，仅保留成功下载目录");
});

test("增量包校验失败或不是有效程序时回退完整安装包", async (t) => {
  const root = await tempRoot(t), fullData = Buffer.from("MZ full package");
  const base = `${REPO}/releases/download/v${VERSION}`;
  const full = assetURLs(fullName, "SHA256SUMS.txt", fullData);
  const cases = [
    { data: Buffer.from("MZ tampered incremental"), checksum: sums(incrementalName, "0".repeat(64)) },
    { data: Buffer.from("<html>not an exe</html>"), checksum: sums(incrementalName, Buffer.from("<html>not an exe</html>")) },
  ];
  for (const [index, item] of cases.entries()) {
    const { fetch } = mockFetch({
      ...full,
      [`${base}/${incrementalName}`]: item.data,
      [`${base}/SHA256SUMS-Upgrade-v${VERSION}.txt`]: item.checksum,
    });
    const result = await fetchVerifiedInstaller({ fetch, repository: REPO, version: VERSION, tempRoot: root });
    assert.equal(result.plan.kind, "full-setup");
    assert.deepEqual(await fs.promises.readFile(result.paths.installer), fullData);
    assert.equal((await fs.promises.readdir(root)).length, index + 1, "失败增量包目录应已清理，仅保留成功下载目录");
  }
});

test("两类安装包都不可用时清理临时目录并报错", async (t) => {
  const root = await tempRoot(t);
  const { fetch } = mockFetch({});
  await assert.rejects(fetchVerifiedInstaller({ fetch, repository: REPO, version: VERSION, tempRoot: root }), /404/);
  assert.deepEqual(await fs.promises.readdir(root), []);
});

test("主流程与安装助手已接入增量优先与目录参数", () => {
  const root = path.resolve(__dirname, "..");
  const main = fs.readFileSync(path.join(root, "main.js"), "utf8");
  const ps = fs.readFileSync(path.join(root, "silent-install.ps1"), "utf8");
  const nsi = fs.readFileSync(path.join(root, "installer", "tangli-upgrade.nsi"), "utf8");
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.match(main, /fetchVerifiedInstaller\(/);
  assert.match(main, /IncrementalUpgrade:\s*incremental/);
  assert.match(main, /自动下载增量更新包/);
  assert.match(ps, /\[switch\]\$IncrementalUpgrade/);
  assert.match(ps, /\/TANGLI_INSTALL_DIR=/);
  assert.match(nsi, /Rename "\$BackupDir" "\$BackupDir-prev"/);
  assert.match(nsi, /!ifdef TANGLI_MODE_CUSTOM/);
  assert.equal(pkg.build.files.includes("incremental-download.js"), true);
});
